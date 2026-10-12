# M1.5d Imagery and Close Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> Revised 2026-10-03 after the pre-flight and conflict scan (1 Blocking, 17 Important, 26 Minor; the Revision log at the
> end), the owner's OD41 (D1–D11) and the controller's rulings R1–R3. It was written on M1.5c as landed through Task 13 in
> the worktree (`3cae31b`), and restates in its own text every carry it inherits (SYNC C5). **Verified 2026-10-04 against
> M1.5c as finally landed** (all 16 tasks and 7a, branch `m1-5c-alerts` at `d1c2893`): each SYNC item's status and every
> change are in the section "Verification against M1.5c as landed (d1c2893)" at the end. The controller re-anchors it once
> M1.5c merges, and commits it then.

**Goal.** "Imagery under the same symbols; the frame audited and visited cold" (design §8), and M1.5 closed on its four
pass checks (design §1):
- a luminance-only NAIP drape under every symbol, switched with `B`, fetched on the first switch, with the engine and its
  digests untouched;
- an MGRS grid on the tactical map, off by default, labeled by the label solver; grid references typed into the search fly
  there;
- text figures at 1 Hz, with the queries and furniture reads that move geometry kept at 2 Hz (D4), and the Truth count at
  the figures' rate (D7);
- one crowding rule for the status strip (R2), and the carried fixes: the bell's level by shape, the footprint's lines over
  the ground they are drawn on (D11), the zoom pair at its limits, roads and outlines that never dip under a ridge, a hover
  that always shows, focus that never falls to the page;
- design §7's budgets measured in full (long animation frames, playback in Imagery, panel updates, the cold load with the
  worker's fetches), a MIL-STD-1472H conformance table, the readability re-audit, the extended five-second test with the
  cold visitor, and the design review against design Appendix A;
- M1.5d's release note, the M1.5 study note completed, and the roadmap at M1.5's close.

**Architecture.**
- **Imagery assets** (Task 1). `build_tile.py --imagery` fetches four 2048 px quadrants of NAIP 2022 at 2.5 m from the USGS
  NAIP image service, keeps Rec. 709 luma only, picks the highest JPEG quality whose four tiles total ≤ 1,500,000 B, and
  writes `imagery.json` and four gray JPEGs beside `tile.json`, which never names them. The engine never reads them.
- **Rates** (Task 2). `FIGURE_HZ` (1) paces text figures; a new `QUERY_HZ` (2) paces the drone and View-as queries and the
  furniture reads, so the footprint, the coverage wash, the NIS trace and the labels' clearance keep their pace. The Truth
  lens bar's count writes on the figures' tick.
- **Imagery on the map** (Task 3). `scene/imagery.ts` loads the drape on the first switch (the store's `setBasemap`, never a
  scene layer) into four R8 textures. The terrain's own shader maps each texel through the recorded tone (the mosaic's
  0.5–99.5 % luma, then a 1.5 gamma) into Relief's range `[terrainBase, terrainLit]`, so no ground is brighter than lit
  Relief and every symbol-contrast check holds by construction. The context ring stays Relief (F13).
- **The grid and Go to** (Tasks 4, 6). MGRS lines are straight lines in the map's frame, since ENU is the UTM grid less the
  tile's origin (notes §5): `scene/grid.ts` lays them at 1 km, or 100 m when zoomed close, draped and drawn in paint order
  on the map (`followView`), labeled through the label solver at the lowest priority. `ui/gridRef.ts` reads a typed
  reference, full or short, and the list's search offers a Go to row.
- **The strip and the carries** (Tasks 7–9). The strip's parts give way in one fixed order (R2); then small conformance
  fixes; then the hover kinds (a ghost, an area), a hover chevron for an entity out of sight, and a focus audit against R1:
  content that leaves hands the focus to its container's heading.
- **Measurement and close** (Tasks 5, 10–13). The readability suite in Imagery and with the grid, a report-only 1472H
  block, the two idle stage-chrome loops moved onto the canvas's frames, the probe at M1.5's full scope, then the
  controller-run checks (the re-audit, the cold visitor, the design review) and the notes.

**Tech stack.** Rust 1.93 (edition 2024; untouched), React 19, three 0.185, @react-three/fiber 9, zustand 5, Vite 8,
Vitest 4, Playwright 1.61, `@axe-core/playwright` 4.13.0; the terrain tool in Python 3 with `rasterio` and `numpy` (main
§10). **No new package.**

**Spec.**
- [Design](../specs/2026-09-29-m1-5-c2-frame-design.md) ("design §n"): §1 (the four pass checks), §3.2, §4.1, §4.3, §4.4,
  §4.11, §4.13, §7, §8, Appendix A, Appendix B; §10.1 and M1.5c's §10.2 as built.
- [Build notes](../specs/2026-09-29-m1-5-c2-frame-build-notes.md) ("notes §n"): §5, §6, §8, §9, §10 (M1.5d's exit
  criteria), §11, §12.
- [Main spec](../specs/2026-09-24-skein-design.md) ("main §n"): §5.6, §8.1, §8.2, §9, §10.
- Owner decisions: OD5, OD12, OD26, OD31, OD34, OD35, OD40, and **OD41** (D1–D11, below).
- The controller's rulings **R1–R3** (below).
- [M1.5c plan](2026-10-01-m1-5c-alerts-orders-and-legend.md) for the landed names (**SYNC Cn**), and M1.5b's plan for the
  close-out and study-note pattern. No carry is taken from M1.5c's plan text alone: each one M1.5d inherits is restated here.

**North-star check (OD6).** Moment 1, "held at a glance", is what M1.5 is judged by. M1.5d puts the first screen on real
ground (Imagery), keeps every symbol readable over it, audits the frame against the nine rules, and runs the extended
five-second test on two screenshots of Valley Watch seed 1, at T+01:00 and T+05:10, whose expected answers are read from
the seed-1 run before the visit (OD26: the honest "trouble" answer is whatever the queue holds, "nothing flagged" only when
it holds nothing). It adds no autonomy and changes no engine file.

## Owner decisions: settled (OD41, 2026-10-03)

Every decision the draft raised was approved as recommended, with two added (D10, D11).

| # | Decision | Outcome |
|---|---|---|
| D1 | The imagery data | **Commit** the NAIP 2022 drape: the six USDA scenes over the tile, all acquired 2022-06-12 at 0.6 m, exported at 2.5 m, about 1.47 MB of four gray JPEGs (the probe: 1,473,124 B at quality 73, est.), public domain, credited "Imagery USDA NAIP 2022" in the Layers foot (the USGS's requested credit line in M7's About panel). **The cost, plainly:** about +22 % of today's 6.7 MB git pack, permanent, public at M7, and another 1.5 MB with every regeneration; D2's shader tone lets M7 tune the drape without re-committing it. `*.jpg binary` joins `.gitattributes` (Task 1) |
| D2 | Where the tone lives (amends F14) | **In the shader.** The JPEGs hold plain Rec. 709 luma; the stretch to the mosaic's 0.5–99.5 % luma (measured 105.6–186.1 of 255) and the 1.5 gamma run in the terrain shader into `[terrainBase, terrainLit]`. Measured reason: notes §6's order leaves the drape almost flat, and a baked stretch costs 1,814,870 B even at quality 40, over the 1.6 MB budget |
| D3 | The grid | **MGRS**, zone 11's kilometer lines, 1 km, 100 m once 100 m spans 64 px, on the tactical map only, over the exercise area, off by default, a Layers toggle and no key; figures (`22`, `223`) placed by the solver at the lowest priority; label key **`KEY.grid` = 11** (M2a holds 9 and 10) |
| D4 | Figure rates | **Text figures only go to 1 Hz** (`FIGURE_HZ` 1, `FIGURE_MS` 1000), after the human-factors guidance that alphanumerics read reliably change at most once a second (MIL-HDBK-761A, through the FAA's HFDS §8.5.1.3). **The drone and View-as queries and the furniture reads keep 2 Hz** in a separate constant (`QUERY_HZ` 2, `QUERY_MS` 500), so the footprint, the coverage wash, the NIS trace and the labels' clearance do not slow. Task 2 lists every test and wait that moves. It lands before M2a's Task 8 (R3 makes all of M1.5d precede it; Task 2 puts it early in M1.5d too) |
| D5 | R5, the pan clamp | **Keep it:** the map never shows past the context ring (at 1366 × 630 no zoom-out; at the fit, panning limited to 219 px each way at 1600 × 900) |
| D6 | The 10 s countdown (1472H §5.1.2.1.6.8.2) | **Recorded as a gap, routed to M3** (a far seek measured 17.3 s at M1.5a and shows progress, not time left) |
| D7 | Dwell and flapping | **No display dwell in M1.5** for SHORT's `1 OF 2` flicker or the untracked ghost's bold-state flapping (the engine fix is M2d's). **But the Truth lens bar's count is rate-limited in M1.5d** (Task 2): M1.5c Task 11's review found it changing up to three times a second at 16×, against main §9 rule 7 |
| D8 | The laptop probe | **If convenient**, otherwise the release note says "not measured" (OD5, OD35) |
| D9 | A basemap brightness control (1472H §5.2.2.7 c) | **M7**, with imagery tuning (TR7); the 1472H table records the gap |
| D10 | OD34's scope for service addresses | **The image service's URLs and API parameter names are data**, as `DEM_URL` and `ROADS_URL` already are: the `/arcgis/rest/services` path and constants such as `esriGeometryEnvelope` and `RSP_BilinearInterpolation` in the terrain tool and in the committed `imagery.json` are exempt from the M7 sweep |
| D11 | The footprint's lines | **Premix both over lit terrain**, the ground they are drawn on: the outline at 60 % reads 4.87:1, the ring at 40 % 3.07:1, and they stand 1.58:1 apart, so the "ring fainter" rule (L15) holds. Task 8 changes the existing footprint test's three pins |

## The controller's rulings (R1–R3)

- **R1, the focus rule** (resolves B1). When content leaves under the focus, the focus goes to its container's heading: the
  card's `h2` (M1.5b), a slot panel's `h2` (as `AlertsPanel.tsx:197–202` and `OrdersPanel.tsx:138–146` do, and M1.5c Task
  13's `LayersPanel` does for its Truth group), a list's body (`focusAfter`, `ListPanel.tsx:191–196`); to the rail button
  only when the panel itself closes (`togglePanel`'s hand-off, M1.5c Task 9). The strip's roving stop stays on the mark
  pressed (M1.5c Task 10's ruling, F34; `EventStrip.tsx:147–157`). A control that only becomes unavailable is
  `aria-disabled` and keeps the focus.
- **R2, the strip's crowding rule.** One rule for both lanes, written into the Global Constraints below with its measured
  widths and test widths; the controller copies it into the M2a lane plan. Ruled before M1.5d Task 7 and M2a Task 8.
- **R3, the lanes.** After M1.5c merges, M1.5d holds the main checkout (where Serena is indexed) and merges first (OD14: the
  M2a UI follows M1.5). The M2a lane meanwhile runs its engine-side work (its Tasks 4–5) in a worktree with general-purpose
  implementers, then merges `main` in one step before its later tasks.

## Environment and lanes (R3)

- **Repository:** `C:\Users\kasel\source\repos\skein`, the main checkout, branch `m1-5d-imagery`, cut from `main` after
  M1.5c's PR merges. Git Bash, LF line endings. M1.5d's implementers work here (serena-coder, opus by default).
- **The M2a UI lane** works in its own worktree on engine-side tasks only (`crates/`, transport) while M1.5d runs; M1.5d
  never touches `crates/`. When M1.5d's PR merges, the M2a lane merges `main` in one dedicated step (OD25's form: every
  conflict resolved, never dropping either side, its fixtures and figures regenerated), then runs its Tasks 6–14 in the main
  checkout.
- **Pipelining inside M1.5d** (OD40) uses a worktree for the next task while the current one is in review; Serena serves
  only the main checkout, so a pipelined task's implementer is general-purpose.
- **Never** stop a process you did not start; check the machine's load before a timing or a capture.

## Global Constraints

- **Content boundary** (`CLAUDE.md`). Sensing, tracking, comms, coordination and supervision only.
  - No crosshair, reticle or target box (F7); no 2525 hostile frame and no diamond; no X or slash across a symbol. The hover
    chevron is the off-screen chevron's form; Go to drops **no marker** on the map.
  - The imagery is 2.5 m per pixel: roads, washes and structures, never an identifiable vehicle or person (design §4.4).
  - Vehicles stay of unknown affiliation.
- **The engine is untouched.** No file under `crates/` changes in M1.5d: every task ends with
  `git diff --quiet 5d7f969..HEAD -- crates` (exit 0; the controller fills in the commit when it commits this
  plan). `bash tools/metrics/summaries.sh --check` passes with nothing regenerated, `SNAPSHOT_FORMAT` stays 7, and parity is
  never loosened (`bash tools/parity/parity.sh`). The imagery and the grid are display only: neither reaches the worker or
  the engine, and `tile.json` never names imagery (`budgets.test.ts`).
- **The imagery values**, exact:
  - USDA NAIP 2022 over the tile, the request pinned (`naip_params`), the scenes named in `imagery.json`;
  - four tiles `sw`, `se`, `nw`, `ne`, each 2048 × 2048 px at 2.5 m over 5,120 m, from the tile's pixel corner
    (ENU −5, −5), one component (gray), north up as an image is;
  - Rec. 709 luma of the 8-bit RGB bands, rounded to a byte; the tone `{ lo, hi, gamma }`: the mosaic's 0.5th and 99.5th
    luma percentiles, gamma 1.5;
  - JPEG quality: the highest from 95 down whose four tiles total ≤ 1,500,000 B; never over 1,600,000 B (design §7);
  - in the browser: fetched only on the first switch to Imagery, four R8 mipmapped textures (about 22 MB of GPU memory;
    the decoded bitmaps stay referenced for a context restore, about 64 MB of main memory more), shaded as
    `mix(terrainBase, terrainLit, pow(clamp((luma − lo) / (hi − lo)), gamma))`; contours off by default in Imagery,
    remembered per basemap; the context ring stays Relief.
- **The grid values**, exact: MGRS lines at whole UTM kilometers inside the exercise area, 100 m once
  `mpp ≤ GRID_FINE_MPP` (100 / 64 = 1.5625); the tactical map only; drawn in paint order on the map (`followView`); ink
  `premixed('contour', GRID_ALPHA, 'terrainLit')` with `GRID_ALPHA` 0.45 (1.67:1 on lit terrain: above the contours' 1.44,
  below the roads' 1.77, the boundary's 4.01 and the P2 outline's 3.39), `LINE_PX.grid` 1.5; labels `22` (1 km) or `223`
  (100 m) in Plex Mono at `PRIORITY.grid` −3, never dimmed, keyed `KEY.grid` = `11 * KEY_SPAN` (9 and 10 are M2a's);
  off by default (`LAYER_DEFAULTS.grid` false).
- **The rates** (D4), exact: `FIGURE_HZ` 1 and `FIGURE_MS` 1000 for every text figure (label figures, the strip's counts and
  message rate, the cards' figures, the Alerts and Orders readings, the Truth count); `QUERY_HZ` 2 and `QUERY_MS` 500 for
  the drone and View-as queries, the label layer's furniture read, the off-screen chevron's furniture read and the
  timeline's simulated band; `CLOCK_HZ` 4 for the clock. All in `ui/rates.ts`, nowhere else (`readability.test.ts`'s
  cadence scan).
- **The status strip's crowding rule** (R2). When the strip lacks room, its parts give way in this order and no other:
  1. **The exercise name truncates** (an ellipsis; the whole name on its tooltip) down to a floor of **80 px** (the
     controller's ruling: kept at 80; with the icon-only Mesh, 1366 px leaves the exercise exactly its floor). Below
     1500 px, where the strip names the scenario alone, that name stands whole while room allows (the widest committed
     scenario name, `Valley Watch (radio)`, takes 116.5 px; `Valley Watch` 74.9 px).
  2. **Then the message rate folds** into the fleet bar's tooltip, as it already does below 1500 px, and leaves the row
     (no gap is left for it).
  3. **Then M2a's Mesh readout takes its compact form**: its full form only above the measured width where it fits.
  4. **Then, below its own measured width (re-measured by the M2a lane), M2a's Mesh readout takes an icon-only form,** about
     31 px: the mesh glyph, plus the count of groups out when any are, in the readout's existing level ink and shape. Its
     full text moves to its tooltip and its live-region text, as the message rate's folds into the fleet's tooltip.

  The bell keeps its icon, its level's shape and its count at every width. `T+` and the DTG never drop (the DTG takes its
  compact `301405Z` below 1500 px, ruling 5). No part but the exercise shrinks: every other part is `flex: none` (today the
  Keys button is squeezed from 28 to 20.9 px at 1500 px in replay).

  *Measured* (Chromium, M1.5c at `3cae31b`, on 2026-10-03), in the **reference state**: Valley Watch seed 1 at tick 2,600
  replayed from 2,900 (`10/12 held` with `1 unheld · 1 untracked`, the REPLAY chip, one entry counted), the bell carrying
  Task 7's level icon (+20 px) and a two-digit count (+7.2 px):
  - the parts that never yield, with their gaps and the padding: **1,285.3 px** at 1500 px and over (the mission-time group
    409.5 px), **1,230.7 px** below (its compact DTG: 354.9 px);
  - the exercise's full name, 183.7 px; the message rate, 87.5 px plus its 24 px gap;
  - M2a's Mesh text in the strip's 13 px Plex Sans: `Mesh 46/50 · 1 group out` 148.0 px, `Mesh 46/50` 70.7 px, and the
    icon-only form about 31 px, each plus a 24 px gap. **These three are M2a's to re-measure** with its built readout; the
    breakpoints below follow from them.

  *So, without the Mesh (M1.5d's strip):* the exercise truncates below **1,581 px** and is 103 px wide at 1500 px; the
  message rate never needs to fold at 1500 px or over; at 1366 px the scenario's name has 135 px. *With M2a's Mesh:* the
  exercise truncates below **1,753 px**, reaches its floor at **1,649 px** (the message rate folds below it), and the Mesh
  compacts below **1,538 px**; below 1500 px, in the compact layout, the Mesh takes its icon-only form below **1,406 px**
  (with the exercise at its floor). At 1366 px the exercise and the Mesh share 135 px: the icon-only Mesh and its gap leave
  the exercise its floor, 80 px; a longer scenario name truncates there, its whole name on its tooltip (ruling 5's first
  drop).

  **Test widths:** 1366, 1499, 1500, 1550, 1580 and 1582 (M1.5d's smoke, Task 7); with the Mesh reserved, 1366 (the icon
  form, the exercise at its floor), 1405, 1407, 1537, 1539, 1648, 1650, 1752 and 1754 (`stripLayout`'s unit test in Task 7;
  M2a's smoke). The M2a lane re-measures its own parts and restates these widths from its measured Mesh forms.
- **Colors** only in `scene/palette.ts` and `ui/app.css`'s `:root`, held equal by `readability.test.ts`; no new hue, and
  no new token: the grid's ink and the footprint's are premixes of existing ones. **Line widths** only in
  `scene/lineWidths.ts`; new: `grid: 1.5`.
- **US English** in every user-facing string. Map amplifiers upper case; panels and cards sentence case.
- **Render on demand** (`scene/pace.ts`, `demand.ts`). Paused and still, the canvas draws nothing beyond the labels' owed
  frames (`framesWhileStill` ≤ 2), Imagery and the grid on included:
  - every new store key is classed in the task that adds it, in `pace.ts`'s `QUIET_KEYS` or `pace.test.ts`'s `DRAWN`:
    **drawn** `basemap`, `imagery`; **quiet** `imageryState`, `contourMemory`; `pace.test.ts`'s tripwires stand (every
    declared key classed; no scene file and no `LabelLayer.tsx` names a quiet key);
  - no new interval or animation loop; Task 10 removes the two free-running stage-chrome loops M1.5a left;
  - no scene layer and no `useFrame` writes the store: the imagery load is the store's (`setBasemap`).
- **Lenses** (design §5, as M1.5c amended it). Imagery, the grid and Go to are lens-neutral: a grid reference is the
  operator's own coordinate, so its Go to keeps the lens. No station number (`T###`) on screen under View as (the page-wide
  check of M1.5c Task 13 stays green: grid figures are bare digits; the search's tooltip under View as names no `T###`).
- **Bundle** (OD31). JS + CSS gzipped, every file `dist/index.html` loads at start, stays ≤ 404,732 B (352,204 B at M1.5c's
  close, by this loop at `94882e6`, 52,528 B under: `docs/perf/m1-5/c-measurements.md`, "The build and the bundle"; M1.5d
  projects to about 360–364 KB, the +7–11 KB first projected, on the landed base). The loop, as a command (SYNC C5a: the
  one M1.5c's close-out used):
  `cd web && for f in $(grep -oE 'assets/[^"]+\.(js|css)' dist/index.html | sort -u); do printf '%s ' "$f"; gzip -c "dist/$f" | wc -c; done`
  (with M1.5c's one-start-chunk build check, `index.html`'s references are the whole start load). **The imagery is fetched
  data, not bundle JS**: it counts against design §7's imagery row (≤ 1.6 MB) and never against this one. Every task's
  report gives its bundle and its delta.
- **Readability** (main §9). The reference scenes keep `overlaps`, `closePairs`, `hiddenHigh`, `outside` and
  `underChrome` at 0 and `fewestFriendlyPx` ≥ 40; so do the Imagery scenes (Task 5). Contrast at a symbol's boundary
  follows the contrast-scope ruling M1.5c adopted: 3:1 between a symbol's stroke and the halo just outside it, read off the
  canvas along clear axes (`ghostSides`' method), never between a stroke and its own fill. Text only in Plex's covered
  characters (`fontCoverage.test.ts`, its per-file Mono counts kept); axe at 0 violations on every new surface.
- **Tests** (`CLAUDE.md`). Unit tests for every pure function; Python tests offline, the network mocked
  (`cd tools/terrain && python -m unittest test_build_tile`); smoke tests extend the suite's existing page loads, and
  only the focus audit is a new one (tagged `@heavy`); `test.setTimeout(onCi(ciTimeout(LOCAL_MS)))` on each smoke test
  added or lengthened, `(est.)` until timed (the slowest of three local runs); `expect.poll` with `{ timeout: 20_000 }`
  for anything frame-bound, never a sleep; a smoke test that seeks and then waits for still frames pauses first; byte-exact
  comparisons only for parity and replay. Browser tests type their page casts as `as unknown as {…}`, never `any`.
- **Timeouts under load.** M1.5c's sweeps ran 39–42 min under pipelining load against about 13 min quiet. Every opt-in suite
  timeout M1.5d sets comes from a loaded run (the slowest of three) × 1.6, never from a quiet estimate.
- **CI.** Each web shard stays under about 15 min. M1.5d's added time is placed by measured times in Task 11; a fifth web
  runner is allowed if a shard still passes about 15 min, and is flagged for the owner at the PR (runner minutes).
  **Where M1.5c left it:** its release note says this criterion is not met. Its four shards project to 16.5, 18.3, 17.4 and
  13.9 min (est., local × 5.5 on a loaded machine; `c-measurements.md`, "CI's shards"; `ci.yml:72–86`'s comment), the
  matrix unchanged, and the owner chose (2026-10-04) to measure the shard times on M1.5c's PR before deciding on a fifth
  runner. M1.5d adds tests to shards already projected past about 15 min, so Task 11 works from the PR's measured times
  and the owner's decision there, never from projections alone.
- **Captures:** `cd web && npm run build && CAPTURE=1 npx playwright test e2e/capture-m1-5.spec.ts --workers=1`, into
  `web/captures/m1-5/`, under design §8's names (`d-imagery-1600`, `d-imagery-1366`, `d-imagery-selected`, `d-grid`) and
  the five-second shots, each with `?epoch=2026-09-30T13:59:50Z` (landed: `openAt` passes the spec's `EPOCH`,
  `capture-m1-5.spec.ts:84–89`, M1.5c `94882e6`).
- **Code.** Anchors are exact and occur once; if a review has moved one, apply the stated intent. Before each commit:
  `cd web && npm run lint && npm run typecheck`. No file name may differ only in case from a sibling.
- **Disk.** Reviewers and probes share one scratch Cargo target directory and delete their scratch build outputs when done.
  Two traps M1.5c met: `bash tools/metrics/summaries.sh --check` runs `./target/release/skein`, which a shared target never
  fills (copy the binary in, or build it in the main checkout, as M1.5c Task 14 did); and binaries cached in the shared
  target can carry another checkout's deleted `CARGO_MANIFEST_DIR`, failing seven `skein-cli` tests until rebuilt
  (`c-measurements.md`, Step 2).
- **Vendor names.** None in code, comments, tests, docs or commit messages (OD34), except the service addresses and API
  parameter names D10 classes as data.
- **Commits.** Conventional, staged by file name, **no trailers**.

## Review and pace (OD40)

- **Each review runs about ten mutants**, aimed at the task's riskiest promised rules; each logic task's **Key mutants**
  line names them, and the implementer runs those same mutants before handing over. Survivors are findings.
- **Full suites once per task**, at its last step (the fix round, or the implementer when the review needs none): the full
  smoke suite and the readability sweep. **The Imagery scenes run only in tasks that touch the map** (Tasks 2, 3, 4, 7, 8,
  9 and 10), and the whole sweep, Imagery included, in Tasks 5 and 11. Otherwise implementers and reviewers run the targeted
  tests their change touches, plus `tsc`, `eslint`, `vitest`, the build and a11y.
- **Reviewers:** a fresh one per task; sonnet for Tasks 1, 5, 6 and 8, opus for Tasks 2, 3, 4, 7, 9 and 10 (OD15). No
  re-review after a fix round whose findings are all Minor: a controller diff check instead (OD15).
- **Pipelining:** the next task may be implemented in a worktree while the current one is in review, then rebased onto the
  current task's final commit by its implementer before its own review; conflicts in shared files (`smoke.spec.ts`,
  `store.ts`, `layers.ts`, `pace.ts`, `pace.test.ts`, `app.css`, `readability.spec.ts`) are resolved in that rebase, never by
  dropping either side. Tasks 1 and 6 share no web file but `smoke.spec.ts` (Task 6) and are the natural partners; Task 2
  edits many test files and is not.
- **Docs and controller-run tasks** (11, 12, 13): a controller diff check plus the gates, not a code review.

## Review Focus

Each item is pinned by a test in its owning task.
1. **The imagery fails, or comes late.** Offline, a 404, a corrupt JPEG, a header that does not fit the tile, a terrain with
   no imagery, `B` pressed twice before the drape arrives, or a new session while it loads: the map stays on Relief and
   says why once, a later `B` tries again, a drape never shows half drawn or black, and the old tile's drape never lands on
   a new session. Task 3: `store.test.ts`'s failure, retry, double-press and mid-load-session cases, `imagery.test.ts`'s
   refusals, and the context-ring smoke test's first-request-404 pass.
2. **Focus when content changes under it** (R1). A lens switch that removes Layers' Truth group, a branch that discards the
   focused order card, a seek that voids a focused alert row, the priority button while its order pends, a zoom button at
   its limit, a lane jump that lands elsewhere: the focus lands on the container's heading, or stays on the control,
   never on `<body>`. Task 9's focus audit.
3. **The grid at the edges of its range.** The tier switch at exactly 1.5625 m per px, a turned or tilted map (labels at
   each line's entry into the visible stage), the 1366 × 630 stage, a crowded scene: lines never dip under a ridge, labels
   never overlap and never displace an alert. Task 4's `grid.test.ts` and `LabelLayer.test.ts`; Task 5's scenes.
4. **What an operator types as a grid reference.** Lower case, no spaces, short forms, a zone without its band, an odd digit
   count, another zone or square, a point off the map, a string that is also a track number (`1230`): it is read, or
   refused with why, never a silent miss; a coordinate's Go to under View as keeps the lens. Task 6.
5. **Idle cost and pace with the new layers and rates.** Paused and still with Imagery and the grid on, the canvas draws
   nothing beyond the labels' owed frames and no free-running animation-frame loop runs; text figures change at most once a
   second while the footprint and the clearance of labels keep 2 Hz; at 16× in Imagery, with a card open, the frame p95
   stays ≤ 16.7 ms and no long animation frame passes 50 ms. Tasks 2, 3, 4 and 10.
6. **The laptop and the crowded strip.** At 1366 × 630 and 1366 × 768 the Layers Basemap control and the grid row fit the
   272 px slot and the search's Go to row fits; at R2's test widths in the reference state, `T+`, the DTG, the bell's icon and
   count and the Keys button stay whole and the exercise never falls below 80 px. Tasks 3, 4, 6 and 7.

## How this plan resolves the spec's open points

- **E1. The tone curve runs in the shader** (D2). The asset holds luma; `imagery.json` records `{ lo, hi, gamma }`; the
  shader's `imageryTone` and its TypeScript mirror apply them, and Relief's own `mix(uBase, uLit, shade)` follows, so the
  drape inherits Relief's range and its contrast evidence.
- **E2. `imagery.json` beside `tile.json`, not inside it.** Notes §6 says the tool records the quality "in tile.json", but
  the engine parses `tile.json` (`TerrainHeader`), main §5.6 says the tile never names imagery, and the context ring set
  the pattern (`context.json`). So the header is its own file and the engine's inputs stay byte-identical.
- **E3. The quality rule:** the highest quality from 95 down whose four tiles total ≤ 1,500,000 B ("about 1.5 MB"), never
  over 1,600,000 B. The probe gave quality 73 at 1,473,124 B (est.: GDAL 3.12.4; another GDAL may move it a few KB).
- **E4. The request is pinned and the scenes named.** The export asks for program year 2022's source rasters
  (`Year = 2022 AND Category = 1`); a catalog query over the tile records the scenes' names, agency and acquisition date
  (six USDA scenes of 2022-06-12), which the Layers caption reads once the drape has loaded.
- **E5. The store loads the drape.** `setBasemap('imagery')` starts the load; a scene layer only reads `basemap` and
  `imagery` (drawn keys). A failure returns to Relief with a neutral toast and leaves `imageryState` `failed`, so the next
  switch tries again; a session that changes while the load runs discards its result.
- **E6. Contours are remembered per basemap** (`contourMemory`): on in Relief and off in Imagery by default (design §4.11),
  each keeping the operator's last choice. While the first load runs, the map and its contours stay Relief's; the contours
  switch in the same update that lands the drape.
- **E7. The grid** (D3). Straight lines in ENU (notes §5); the exercise area only; on the tactical map only (in 3D it is
  hidden, and the Layers row says "on the map"); draped at 50 m steps and drawn in paint order in the map (`followView`), so
  a tilt up to 30° keeps it on the ground; labels at each line's entry into the visible stage, from the top for eastings and
  from the left for northings. A terrain without a UTM frame (a synthetic test world) has no grid, and its Layers checkbox is
  `aria-disabled` and says why (`toggleOff`'s third argument).
- **E8. Go to lives in the search.** A typed reference adds a Go to row above the list's groups (matching rows still show
  below it); a 2- or 4-digit reference (10 km or 1 km) frames its square, a finer one centers its square's middle and keeps
  the zoom; no marker is dropped (F7's spirit).
- **E9. Hover gains kinds; selection does not.** `Hover = Selection | { kind: 'vehicle'; v } | { kind: 'area'; i }`, so a
  "Not in the picture" row rings its ghost and an area row brightens its outline, while the selection stays two-kind (M1.5c
  C7). An entity hovered out of sight gets a quiet, unfocusable hover chevron at the stage's edge.
- **E10. The five-second answers and the screenshots.** The capture suite reads, at ticks 600 and 3100 of seed 1, the
  custody figure, the first Needs-attention row (or "nothing flagged") and the areas with three or more drones inside, and
  writes them with the two screenshots; a second reader confirms them and the controller commits them before the visit. The
  cold visitor, whose rule is one URL, gets a page per screenshot, each at full size, the first linking to the second and
  the second to the app.
- **E11. The design review's prompt is committed** as `.claude/agents/design-reviewer.md`, and the readability auditor's
  is brought to M1.5's scenes (notes §9: "the review agents' prompts, pointed at `web/captures/m1-5/`").
- **E12. One focus rule** (R1): content that leaves hands the focus to its container's heading; the rail button takes it
  only when the panel closes; a control that becomes unavailable is `aria-disabled`; the strip's roving stop stays on the
  mark pressed. Task 9 pins every path and changes one control: the track card's priority button (`disabled` today).
- **E13. Two rates** (D4). Text at `FIGURE_HZ` (1 Hz), geometry and clearance at `QUERY_HZ` (2 Hz). The label layer reads
  its furniture with every figure refresh, as M1.5c's Task 8b ruling requires, and also every `QUERY_MS`; a paused canvas
  then owes at most two frames after a change (one furniture read, one figure refresh), then none: within
  `framesWhileStill` ≤ 2 (the controller accepted the bound).
- **E14. The strip folds by measurement** (R2): a pure `stripLayout` decides each part's form from the strip's width and the
  parts' natural widths, read by a `ResizeObserver` on the strip; the parts carry `data-form` attributes, so the decision is
  testable without the DOM and visible in it.
- **E15. The cold load is measured on both sides.** The page's resource timing misses the worker's fetches (the WASM, the
  scenario, the tile and the roads load in `sim.worker.ts`), so the probe asks the worker for its own entries (a `resources`
  query beside `memory`) and sums both, up to the network's rest after the context ring lands.

## Sync points with M1.5c (SYNC C1–C6) and the M2a UI lane (L1)

M1.5c's Tasks 1–12, 7a and Task 13 (in the worktree at `3cae31b`) had landed when this revision was written; Tasks 14–16
had not. Every carry M1.5d inherits is restated here: where M1.5c's close-out does it, M1.5d checks it; where it does not,
M1.5d does it ("If missing"). **Status at `d1c2893`** (M1.5c as landed, all 16 tasks and 7a): every row below is marked
landed, changed or moot; every "If missing" fallback is moot, since M1.5c's close-out did each carry.

| Id | M1.5c work | What this plan builds on | Where M1.5d touches it |
|---|---|---|---|
| C1 | Task 12: the dead-reckoning tail | **Landed at `dd279a5`, fix round `00d75f9`** (held at `d1c2893`): `DR_STYLE` (`scene/Trails.tsx:42`), `LINE_PX.deadReckoned` 1.5, the `deadReckoned` legend row (no checkbox: the trail's hides it), `sceneStats.drSegments`; `segmentDistancesInto` measures each joined run from its older end, so the dots never crawl | Task 5's `d-imagery-selected`; Task 12's Q4 (the dots inherit the stale ink's 1.19:1 floor on lit terrain, faint at default zoom: re-confirmed in `c-measurements.md` and the M1.5c release note's limits) |
| C2 | Task 13: Layers as the legend | **Landed at `82b46e1`, fix round `8d2417e`** (not the worktree's `3cae31b`), **changed in three points** this plan now follows. Held: `LayerToggle` and `LAYER_DEFAULTS` in `ui/layerToggles.ts` (import-free; re-exported by `layers.ts:23`); `layers.ts`' `Swatch`, `LayerRow { id, label, caption?, swatch, toggle: LayerToggle \| 'footprint' \| null }`, `LayerGroup { id, title, rows, foot? }`, `LayersContext { lens, viewDrone }`, `layerGroups(ctx)`, `toggleOff(toggle: LayerToggle \| 'footprint', lens: Lens): boolean` (`:87`), `SOURCES` (`:65`), `SIMULATED`, `GLOSSARY`, `FOOTPRINT_OFF`; `LayersPanel.tsx`'s `showName`, `SwatchView`, `RowToggle` (`:47–66`), rows `li.layer-row[data-row]`, the heading rescue (`:99–105`); `Terrain.tsx` reads `layers.contours` in its frame loop (`:91`). Changed: (1) the ground swatch is `{ kind: 'ground'; color: string }` (review m-2; it was `luminance`); (2) a toggle that does nothing shows why on screen, as its row's caption and the checkbox's `aria-describedby`, beside its `title` (review m-5; `RowToggle`'s title is `FOOTPRINT_OFF` alone); (3) the legend's tests pin every row's swatch of every lens with `toEqual` (`layers.test.ts:47–91`), reject a literal swatch field in `layers.ts` (`:129–131`), reject a decision number on screen (`:202`), require every `LAYER_DEFAULTS` value on (`:164`), and the three-lenses smoke test proves each toggle by what its layer drew (`sceneStats`, `smoke.spec.ts:1282–1299`). Also landed: `placeholderOf(panel, lens)` (`ListPanel.tsx:31`, the search's placeholder by lens), `drawsStationAlerts(lens)` (`Symbols.tsx:156`), and the `sceneStats` counters `linkSegments`, `roadSegments`, `contextShown`, `contourAlpha`, `errorLineSegments` | Task 3 (the basemap row, `SOURCES`, `sceneStats.imageryOn`), Task 4 (the grid toggle, `toggleOff`'s third argument, `sceneStats.gridSegments`), Task 6 (`placeholderOf`), Task 9 (the audit's Layers path) |
| C3 | Task 14: the alert count | `docs/perf/m1-5/c-alerts.json`'s `queueAt0510`. **Landed at `0fc3197`** (Task 14's fix round, staleness on custody's 10 s on-delay, `e8da7be`; byte-identical again at `2a7fbbd`): `{"world":"valley-watch","seed":1,"tick":3100,"clock":"T+05:10","counted":0,"worst":null,"nothingFlagged":true,"active":[]}` | Task 11 cross-checks the T+05:10 trouble answer against it (expected: "nothing flagged"). The fallback (Task 11 reading the queue itself) is **moot**. Note for the cross-check: the Tracks list's Needs attention takes a track stale by its age, at 10 s, before its queue entry opens (`lists.ts:124–128`; the 10 s on-delay), so a stale row inside its on-delay is the one landed way the list and the queue can differ |
| C4 | Task 15: the amendments M1.5c owns | Design §10.2 exists. **Landed at `a171864`** (design §10.2, `:639`, quoting the queue at `a869e23`): main §8.2's reference-hardware sentence reads "a mid-to-high-end 2026 laptop … (owner decision OD35, 2026-10-02)" (`:692`) | The fallback (Task 13 applying it) is **moot**; Task 13 checks it is there |
| C5 | Task 16: M1.5c's close-out | Its release note, `c-measurements.md`, `c-desktop.json`, the study note's M1.5c sections, the roadmap at "M1.5d next". **Landed at `d1c2893`**: `docs/releases/m1-5c.md`, `docs/perf/m1-5/{c-measurements.md,c-desktop.json,c-desktop-uncapped.json}`, `docs/study/m1-5-c2-frame.md` §1–§11 (M1.5c's sections; its head says M1.5d adds its own and closes the note), the roadmap's status and M1.5 row at "M1.5d next" | Each carry below; every fallback **moot** |
| C5a | — the bundle loop over every start chunk | The Bundle constraint's command. **Landed** (`c-measurements.md`, "The build and the bundle": this loop, 352,204 B at `94882e6`) | M1.5d uses the same command |
| C5b | — the readability spec's fixed `?epoch=` (comparable sweeps) | **Landed at `94882e6`**: `readability.spec.ts:172`, `open` loads `/?seed=1&lookahead=0&epoch=2026-09-30T13:59:50Z` | The fallback (Task 5 adding it) is **moot**; the Imagery scenes inherit it through `open` |
| C5c | — the readability budgets re-timed for a loaded machine | **Landed at `16dd10c`**: the hidden-alerts sweep 1,350 → 1,900 s, the reference scenes kept at 2,000 s, each a measured run × 2.74 (the heaviest load seen, 41.6 against 15.2 min) × 1.6 | Task 5 times only the tests it adds, by the Timeouts constraint |
| C5d | — the scene canvas's start-up figures (first frame on screen 182–209 ms on the GPU, was 298–315 ms, commit `9641622`) and the context ring's later build | **Landed** (`c-measurements.md`, "Start-up after Task 7a": first frame on screen 182, 189 and 209 ms; the first canvas frame 298, 298 and 334 ms, about 120 ms sooner; the ring's build at 334, 333 and 368 ms). M1.5c's own probe ran on a loaded machine (first frame 242.5 ms, LCP 380 ms, TTI 651.09 ms), and its release note leaves the quiet start-up re-measure to M1.5d's close | The fallback is **moot**; Task 11 Step 4's quiet run is the re-measure M1.5c's release note promises, set beside both |
| C5e | — `tools/fixtures/alert-logs.mjs --check` in `ci.yml` (after the parity job's Node WASM build) | **Landed at `5d295b2`** (`ci.yml:39–42`, after `parity.sh`) | The fallback is **moot**; Task 11 Step 3 runs it among the standing gates |
| C5f | — `capture-m1d.spec.ts`'s strip hover (lines 227–232) at a mark's `laneBox`, not the strip's middle (now the Custody lane) | **Landed at `94882e6`**: the hover walks the Tracks lane at `laneBox('detection', lanes, stripHeightPx(lanes))` (`capture-m1d.spec.ts:227–236`) | The fallback is **moot** |
| C5g | — OD27–OD40 in the roadmap (it records owner decisions to OD26) | **Landed at `d1c2893`**: the roadmap's "Owner decisions" (`:77–122`) records OD27–OD41, **OD41 included** (D1–D11 in neutral words), none left out | The fallback is **moot**, and so is Task 13's OD41 line: Task 13 records no decision, it checks them |
| C6 | M1.5c's final review and its fix round | Line numbers move. Re-anchored at `d1c2893` by this verification | The controller re-checks the anchors at the merge (the final review's fix round may move them again) |
| L1 | The M2a UI part (R3: after M1.5d's merge, in the main checkout) | Shares: `ui/labelKeys.ts` (M1.5d takes 11; M2a's `KEY.group` 9 and `droneGhost` 10); `fontCoverage.test.ts`'s Mono counts (the second to merge re-counts); `ui/layerToggles.ts`, `layers.ts`, `layers.test.ts`, `LayersPanel.tsx` (S8: M2a appends Picture and Truth rows and `'comms'`; M1.5d Basemap rows, `'grid'` and the basemap control); `store.ts`, `pace.ts`, `pace.test.ts`; `keys.ts` (M2a takes `c`, M1.5d `b`; `KEY_PLAN` keeps `x`, `a`, `d`); `Hud.tsx` and `app.css` (R2; the Mesh's compact form against R2's widths); `ui/rates.ts` (M2a's Mesh and cut count are text figures at `FIGURE_HZ`, its station-card poller a query at `QUERY_HZ`; its "2 Hz" texts change); `Symbols.tsx` (M2a may extend `Hover`); `Panel.tsx` (the card's rescue covers M2a's Silent↔Heard card swap); `StageChrome.tsx` (M2a adds no animation-frame loop: Task 10's source check); `Footprint.tsx` (D11's premix beside M2a's `footprintAnswer`); `probe.ts` (M2a's Task 14 cites lines that move); `smoke.spec.ts`, `readability.spec.ts`, `ci.yml`, the M1.5 design, the roadmap, `CLAUDE.md` | M2a merges `main` once, after M1.5d (R3), resolving each in that step |

## File structure

| File | Responsibility | Task |
|---|---|---|
| `tools/terrain/{build_tile.py,test_build_tile.py}`, `.gitattributes` | `--imagery`: fetch, luma, tone, quality search, header; `*.jpg binary` | 1 |
| `scenarios/tiles/valley-of-fire/{imagery.json,imagery-sw.jpg,imagery-se.jpg,imagery-nw.jpg,imagery-ne.jpg}` (new, generated) | The drape and its header | 1 |
| `web/src/budgets.test.ts` | The imagery's size, its gray frames, `tile.json` never naming it | 1 |
| `web/src/ui/rates.ts` and the readers and tests Task 2 lists | Two rates (D4); the Truth count's rate (D7) | 2 |
| `web/src/scene/{imagery.ts,imagery.test.ts}` (new), `terrainMaterial.ts`, `Terrain.tsx`, `sceneStats.ts` | Loading, the tone, the shader path; what the terrain drew (`imageryOn`) | 3 |
| `web/src/state/{store.ts,store.test.ts,selection.ts}`, `web/src/scene/{pace.ts,pace.test.ts}` | `basemap`, `imagery`, `imageryState`, `contourMemory`, `setBasemap`; `Hover` | 3, 9 |
| `web/src/ui/{keys.ts,keys.test.ts,layerToggles.ts,layers.ts,layers.test.ts,LayersPanel.tsx,app.css}` | `B`, the basemap control, the grid row, the sources | 3, 4 |
| `web/src/scene/{grid.ts,grid.test.ts,Grid.tsx}` (new), `Scene.tsx`, `lineWidths.ts`, `palette.ts`, `sceneStats.ts` | The MGRS grid; what it drew (`gridSegments`) | 4 |
| `web/src/ui/{labels.ts,labelKeys.ts,LabelLayer.tsx,LabelLayer.test.ts}`, `web/src/fontCoverage.test.ts` | The grid's labels; the Mono count | 4 |
| `web/e2e/{readability.spec.ts,capture-m1-5.spec.ts,a11y.spec.ts}`, `web/src/ui/{hfe.ts,hfe.test.ts}` (new) | Imagery and grid scenes, captures, axe; the 1472H block | 5, 11 |
| `web/src/ui/{gridRef.ts,gridRef.test.ts}` (new), `ListPanel.tsx`, `ListPanel.test.ts` | Grid references and Go to | 6 |
| `web/src/ui/{stripLayout.ts,stripLayout.test.ts}` (new), `Hud.tsx`, `app.css` | The strip's crowding rule (R2); the bell's level icon | 7 |
| `web/src/scene/{Footprint.tsx,Roads.tsx,Areas.tsx,wideLines.ts}`, `web/src/ui/{StageChrome.tsx,furniture.ts,furniture.test.ts,mgrs.ts,mgrs.test.ts,app.css}`, `web/src/readability.test.ts` | The small carries | 8 |
| `web/src/scene/{Symbols.tsx,Symbols.test.ts,Areas.tsx}`, `web/src/ui/{lists.ts,lists.test.ts,ListPanel.tsx,HoverChevron.tsx (new),StageChrome.tsx,TrackPanel.tsx,furniture.ts,furniture.test.ts,app.css}` | Hover kinds, the hover chevron, the priority button | 9 |
| `web/src/ui/{StageChrome.tsx,CursorReadout.tsx,useSampled.ts}`, `web/src/scene/Scene.tsx`, `web/src/probe/{probe.ts,measure.ts,observe.ts,*.test.ts}`, `web/src/worker/{protocol.ts,sim.worker.ts}`, `web/src/transport/types.ts`, `web/e2e/perf.spec.ts`, `web/e2e/probe.spec.ts`, `tools/perf/probe-table.mjs` | Frame hygiene; the probe at M1.5's scope | 10 |
| `web/e2e/smoke.spec.ts` | Extensions in Tasks 2–10; the focus audit (new, `@heavy`) in Task 9 | 2–10 |
| `.claude/agents/{readability-auditor.md,design-reviewer.md (new)}`, `.github/workflows/ci.yml`, `docs/perf/m1-5/{d-measurements.md,d-desktop.json,d-desktop-uncapped.json,d-five-seconds.json}` | The close's checks and figures | 11, 12 |
| `docs/specs/*.md`, `docs/releases/m1-5d.md`, `docs/study/m1-5-c2-frame.md`, `docs/roadmap.md`, `CLAUDE.md` | Amendments and notes | 13 |

---

### Task 1: The imagery assets: `build_tile.py --imagery`, four gray JPEGs and their header

Design §4.4 (F14), notes §6, OD12, OD41's D1, D2 and D10, E2–E4. The terrain tool gains one command that fetches NAIP 2022 over the tile
in four 2048 px quadrants (with retry: the service has answered a large request with a 502), keeps Rec. 709 luma, records
the tone the shader will apply, searches the JPEG quality, and writes `imagery.json` and four JPEGs beside `tile.json`.
Nothing the engine reads changes. The generated files are committed, as the context ring's are: about +22 % of today's
6.7 MB git pack, permanent and public at M7 (D1), so they are regenerated only when the request or the rule changes;
tuning the drape's look is the shader's (D2), never a new commit.

**Files:**
- Modify: `tools/terrain/build_tile.py`, `tools/terrain/test_build_tile.py`, `web/src/budgets.test.ts`, `.gitattributes`
  (`*.jpg binary`, beside its `*.u16`, `*.png` and `*.woff2`).
- Create (generated by Step 4, committed): `scenarios/tiles/valley-of-fire/{imagery.json,imagery-sw.jpg,imagery-se.jpg,
  imagery-nw.jpg,imagery-ne.jpg}`.

**Interfaces:**
- Consumes: `fetch`, the tile header's `provenance` (`epsg`, `origin_easting`, `origin_northing`), `cols`, `cell_m`;
  rasterio's `MemoryFile` and its JPEG driver (GDAL); `VALLEY` in `test_build_tile.py`.
- Produces (Task 3 reads the header): `imagery.json` (format `skein-imagery-v1`):
  `{ format, px, m_per_px, origin_e, origin_n, size_m, tone: { lo, hi, gamma }, quality,
  tiles: [{ quad, file, qx, qy, bytes, sha256 }] (in the order sw, se, nw, ne),
  provenance: { imagery, epsg, scenes: string[], acquired: string[], source: { url, params: object[], fetched } } }`;
  constants `NAIP_URL`, `NAIP_WHERE`, `IMAGERY_PX` 2048, `IMAGERY_M_PER_PX` 2.5, `IMAGERY_TARGET_B` 1,500,000,
  `IMAGERY_LIMIT_B` 1,600,000, `IMAGERY_GAMMA` 1.5, `TONE_PERCENTILES` (0.5, 99.5), `QUADS`; functions
  `imagery_frames(tile)`, `naip_params(frame)`, `scene_params(tile)`, `scene_query(tile)`, `fetch_retry(url, params, tries,
  wait_s)`, `fetch_rgb(frame)`, `luma(rgb)`, `tone_of(grays)`, `encode_jpeg(gray, quality)`, `pick_quality(grays, target,
  encode)`, `jpeg_frame(blob)`, `build_imagery(tile_json)`; the CLI's `--imagery TILE_JSON`.

**Key mutants (OD40):** the luma weights reordered; the percentiles (0.5, 99.5) → (1, 99); the search returning the lowest
quality under the target, or accepting a total over it; a quadrant's box offset by one tile; the gamma left out of the
tone; a tile's `sha256` taken from another tile; `tile.json` rewritten; the retry giving up after the first 502, or
retrying a 404; a three-component JPEG passing the frame check.

- [ ] **Step 1: Write the failing tests**

`tools/terrain/test_build_tile.py`, append (it already imports `math`, `unittest`, `numpy as np`, `build_tile as bt`, and
defines `VALLEY` and `HAS_RASTERIO`):
```python
SCENES = [{"name": f"m_361143{k}_{q}_11_060_20220612", "acquired": "2022-06-12", "agency": "USDA", "resolution_m": 0.6}
          for k, q in (("6", "ne"), ("6", "nw"), ("6", "se"), ("6", "sw"), ("7", "nw"), ("7", "sw"))]


class ImageryFrameTest(unittest.TestCase):
    def test_four_quadrants_tile_the_pixel_frame_at_2_5_m(self):
        frames = bt.imagery_frames(VALLEY)
        self.assertEqual([(f["quad"], f["qx"], f["qy"]) for f in frames], [("sw", 0, 0), ("se", 1, 0), ("nw", 0, 1), ("ne", 1, 1)])
        # The tile's pixel frame: 5 m before sample (0, 0), 10,240 m a side, as the context ring's frame starts.
        self.assertEqual((frames[0]["x0"], frames[0]["y0"], frames[3]["x1"], frames[3]["y1"]), (717190.0, 4029380.0, 727430.0, 4039620.0))
        for f in frames:
            self.assertEqual((f["x1"] - f["x0"], f["y1"] - f["y0"]), (5120.0, 5120.0))
        self.assertEqual(5120.0 / bt.IMAGERY_PX, bt.IMAGERY_M_PER_PX)

    def test_the_export_request_is_pinned(self):
        self.assertEqual(bt.naip_params(bt.imagery_frames(VALLEY)[0]), {
            "bbox": "717190.0,4029380.0,722310.0,4034500.0", "bboxSR": 32611, "imageSR": 32611, "size": "2048,2048",
            "format": "tiff", "pixelType": "U8", "bandIds": "0,1,2", "interpolation": "RSP_BilinearInterpolation",
            "mosaicRule": '{"where":"Year = 2022 AND Category = 1"}', "f": "image",
        })

    def test_the_scene_query_is_pinned_over_the_whole_tile(self):
        p = bt.scene_params(VALLEY)
        self.assertEqual((p["where"], p["geometry"], p["inSR"], p["outFields"], p["orderByFields"], p["f"]),
                         ("Year = 2022 AND Category = 1", "717190.0,4029380.0,727430.0,4039620.0", 32611, "Name,acquisition_date,agency,resolution_value", "Name", "json"))


class LumaToneTest(unittest.TestCase):
    def test_rec_709_luma_of_the_three_bands_rounded_to_a_byte(self):
        rgb = np.zeros((3, 1, 4), dtype=np.uint8)
        rgb[0, 0, 0], rgb[1, 0, 1], rgb[2, 0, 2] = 255, 255, 255
        rgb[:, 0, 3] = 200
        y = bt.luma(rgb)
        self.assertEqual((y.dtype, y.tolist()), (np.dtype(np.uint8), [[54, 182, 18, 200]]))

    def test_the_tone_spans_the_mosaics_middle_99_percent_with_the_gamma(self):
        # 0..199 and 200 bytes of 255 across two tiles: the 0.5th percentile falls between the 2nd and 3rd smallest values.
        a = np.arange(200, dtype=np.uint8).reshape(10, 20)
        b = np.full((10, 20), 255, dtype=np.uint8)
        t = bt.tone_of([a, b])
        self.assertEqual(t["gamma"], 1.5)
        self.assertAlmostEqual(t["lo"], 1.995, places=9)
        self.assertAlmostEqual(t["hi"], 255.0, places=9)


class QualityTest(unittest.TestCase):
    def test_the_highest_quality_whose_four_tiles_fit_the_target(self):
        grays = [np.zeros((2, 2), np.uint8)] * 4
        quality, blobs = bt.pick_quality(grays, 1_500_000, lambda g, q: b"x" * (q * 5000))
        self.assertEqual((quality, sum(len(b) for b in blobs)), (75, 1_500_000))

    def test_no_quality_that_fits_is_an_error(self):
        with self.assertRaises(RuntimeError):
            bt.pick_quality([np.zeros((2, 2), np.uint8)] * 4, 10, lambda g, q: b"x" * 100)

    @unittest.skipUnless(HAS_RASTERIO, "needs rasterio (GDAL)")
    def test_a_written_jpeg_is_one_gray_component_at_its_size(self):
        self.assertEqual(bt.jpeg_frame(bt.encode_jpeg(np.full((64, 32), 128, np.uint8), 73)), {"components": 1, "width": 32, "height": 64})


class FetchRetryTest(unittest.TestCase):
    def test_a_5xx_is_tried_again_and_the_last_failure_raises_but_a_404_does_not_wait(self):
        import urllib.error
        from unittest import mock

        bad = urllib.error.HTTPError("u", 502, "Bad Gateway", {}, None)
        gone = urllib.error.HTTPError("u", 404, "Not Found", {}, None)
        with mock.patch.object(bt, "fetch", side_effect=[bad, bad, b"ok"]) as f, mock.patch.object(bt.time, "sleep") as s:
            self.assertEqual(bt.fetch_retry("u", {}, tries=4, wait_s=5.0), b"ok")
        self.assertEqual((f.call_count, [c.args[0] for c in s.call_args_list]), (3, [5.0, 10.0]))
        with mock.patch.object(bt, "fetch", side_effect=[bad] * 4), mock.patch.object(bt.time, "sleep"):
            with self.assertRaises(urllib.error.HTTPError):
                bt.fetch_retry("u", {}, tries=4, wait_s=5.0)
        with mock.patch.object(bt, "fetch", side_effect=[gone]) as f, mock.patch.object(bt.time, "sleep") as s:
            with self.assertRaises(urllib.error.HTTPError):
                bt.fetch_retry("u", {}, tries=4, wait_s=5.0)
        self.assertEqual((f.call_count, s.call_count), (1, 0))


class BuildImageryTest(unittest.TestCase):
    @unittest.skipUnless(HAS_RASTERIO, "needs rasterio (GDAL)")
    def test_writes_four_gray_tiles_and_a_header_beside_tile_json_and_leaves_it_alone(self):
        import hashlib
        import json
        import tempfile
        from pathlib import Path
        from unittest import mock

        def rgb(frame):
            # A different gradient per quadrant, so a swapped tile shows in its checksum.
            base = (frame["qx"] * 40 + frame["qy"] * 80) % 256
            # A broadcast sum, not np.indices: a few MB per quadrant, not hundreds.
            px = np.arange(bt.IMAGERY_PX)
            return ((np.arange(3)[:, None, None] + px[None, :, None] + px[None, None, :] + base) % 256).astype(np.uint8)

        with tempfile.TemporaryDirectory() as tmp:
            tile_json = Path(tmp) / "tile.json"
            tile_json.write_text(json.dumps(VALLEY), encoding="utf-8")
            before = tile_json.read_bytes()
            with mock.patch.object(bt, "fetch_rgb", side_effect=rgb), mock.patch.object(bt, "scene_query", return_value=SCENES):
                result = bt.build_imagery(tile_json)
            header = json.loads((Path(tmp) / "imagery.json").read_text(encoding="utf-8"))
            blobs = {t["file"]: (Path(tmp) / t["file"]).read_bytes() for t in header["tiles"]}
            self.assertEqual(tile_json.read_bytes(), before)
        self.assertEqual([t["file"] for t in header["tiles"]], ["imagery-sw.jpg", "imagery-se.jpg", "imagery-nw.jpg", "imagery-ne.jpg"])
        self.assertEqual((header["format"], header["px"], header["m_per_px"], header["origin_e"], header["origin_n"], header["size_m"]),
                         ("skein-imagery-v1", 2048, 2.5, -5.0, -5.0, 10240.0))
        for t in header["tiles"]:
            blob = blobs[t["file"]]
            self.assertEqual((t["bytes"], t["sha256"], bt.jpeg_frame(blob)), (len(blob), hashlib.sha256(blob).hexdigest(), {"components": 1, "width": 2048, "height": 2048}))
        self.assertLessEqual(sum(t["bytes"] for t in header["tiles"]), bt.IMAGERY_TARGET_B)
        self.assertEqual(header["tone"]["gamma"], 1.5)
        self.assertLess(header["tone"]["lo"], header["tone"]["hi"])
        self.assertEqual((header["provenance"]["scenes"], header["provenance"]["acquired"]), ([s["name"] for s in SCENES], ["2022-06-12"]))
        self.assertEqual(header["provenance"]["source"]["params"], [bt.naip_params(f) for f in bt.imagery_frames(VALLEY)])
        self.assertEqual(result["quality"], header["quality"])


class CommittedImageryTest(unittest.TestCase):
    def test_the_committed_tiles_are_the_ones_the_header_records(self):
        import hashlib
        import json
        from pathlib import Path

        tile = Path(__file__).resolve().parents[2] / "scenarios" / "tiles" / "valley-of-fire"
        header = json.loads((tile / "imagery.json").read_text(encoding="utf-8"))
        total = 0
        for t in header["tiles"]:
            blob = (tile / t["file"]).read_bytes()
            total += len(blob)
            self.assertEqual((hashlib.sha256(blob).hexdigest(), bt.jpeg_frame(blob)), (t["sha256"], {"components": 1, "width": 2048, "height": 2048}))
        self.assertLessEqual(total, bt.IMAGERY_LIMIT_B)
        self.assertNotIn("imagery", (tile / "tile.json").read_text(encoding="utf-8"))
        frames = bt.imagery_frames(json.loads((tile / "tile.json").read_text(encoding="utf-8")))
        self.assertEqual(header["provenance"]["source"]["params"], [bt.naip_params(f) for f in frames])
```
(`jpeg_frame` is pure Python, so the committed test runs without rasterio.)

`web/src/budgets.test.ts`, append inside the `describe`:
```ts
  test('the imagery takes at most 1.6 MB in four gray 2048 px JPEGs, and tile.json never names it (design §7; notes §6, the gray test)', () => {
    const tile = join(SRC, '../../scenarios/tiles/valley-of-fire');
    const header = JSON.parse(readFileSync(join(tile, 'imagery.json'), 'utf8')) as { px: number; tiles: { file: string; bytes: number }[] };
    let bytes = 0;
    for (const t of header.tiles) {
      const b = readFileSync(join(tile, t.file));
      bytes += b.length;
      expect([t.file, b.length, jpegFrame(b)]).toEqual([t.file, t.bytes, { components: 1, width: header.px, height: header.px }]);
    }
    console.log(`imagery: ${bytes} B`);
    expect([header.tiles.map((t) => t.file), bytes <= 1_600_000]).toEqual([['imagery-sw.jpg', 'imagery-se.jpg', 'imagery-nw.jpg', 'imagery-ne.jpg'], true]);
    expect(readFileSync(join(tile, 'tile.json'), 'utf8')).not.toMatch(/imagery/);
  });
```
and, after the imports:
```ts
/** A JPEG's frame header (SOF0 to SOF2): its component count and size; null when there is none. */
function jpegFrame(b: Buffer): { components: number; width: number; height: number } | null {
  // Segments start after the SOI marker (FF D8); each is FF, a marker byte and a big-endian length that counts itself.
  for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + b.readUInt16BE(i + 2)) {
    const marker = b[i + 1];
    if (marker >= 0xc0 && marker <= 0xc2) return { components: b[i + 9], height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
  }
  return null;
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd tools/terrain && python -m unittest test_build_tile -v` and `cd web && npx vitest run src/budgets.test.ts`
Expected: FAIL (`imagery_frames` missing; `imagery.json` missing).

- [ ] **Step 3: Implement**

`.gitattributes` gains `*.jpg binary`, so git never diffs or rewrites the JPEGs' line ends.
`build_tile.py`: the docstring gains the command and what it writes, after the context ring's paragraph:
```
Writes a tile's display-only imagery, imagery.json and four gray JPEGs beside tile.json (M1.5 design §4.4 F14, notes §6):
USDA NAIP 2022 at 2.5 m from the USGS NAIP image service, Rec. 709 luma only, the JPEG quality searched for about 1.5 MB:

    python tools/terrain/build_tile.py --imagery scenarios/tiles/valley-of-fire/tile.json
```
Imports gain `import time` and `import urllib.error`. After `CONTEXT_SIZE`:
```python
# The service's address and its API's parameter names are data, as DEM_URL's and ROADS_URL's are (OD41, D10).
NAIP_URL = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer"
# Program year 2022's source rasters (Category 1), never the service's overviews (Category 2).
NAIP_WHERE = "Year = 2022 AND Category = 1"
IMAGERY_PX = 2048
IMAGERY_M_PER_PX = 2.5  # 2048 px over a quadrant's 5,120 m (M1.5 design §4.4 F14)
IMAGERY_TARGET_B = 1_500_000  # "about 1.5 MB" for the four tiles (OD12)
IMAGERY_LIMIT_B = 1_600_000  # design §7's ceiling
IMAGERY_GAMMA = 1.5
TONE_PERCENTILES = (0.5, 99.5)  # the mosaic's middle 99 %, which the shader stretches over Relief's range (E1)
QUADS = (("sw", 0, 0), ("se", 1, 0), ("nw", 0, 1), ("ne", 1, 1))
```
and the functions, after `build_context`:
```python
def imagery_frames(tile: dict) -> list[dict]:
    """The drape's four quadrants over the tile's pixel frame (5 m before sample (0, 0)), south-west first, in its UTM zone."""
    prov, half = tile["provenance"], tile["cols"] * tile["cell_m"] / 2.0
    x0, y0 = prov["origin_easting"] - tile["cell_m"] / 2.0, prov["origin_northing"] - tile["cell_m"] / 2.0
    return [{"quad": q, "qx": qx, "qy": qy, "epsg": prov["epsg"],
             "x0": x0 + qx * half, "y0": y0 + qy * half, "x1": x0 + (qx + 1) * half, "y1": y0 + (qy + 1) * half}
            for q, qx, qy in QUADS]


def naip_params(frame: dict) -> dict:
    """The exportImage request for one quadrant: every parameter pinned, the three visible bands, 8 bits."""
    return {
        "bbox": f"{frame['x0']},{frame['y0']},{frame['x1']},{frame['y1']}",
        "bboxSR": frame["epsg"],
        "imageSR": frame["epsg"],
        "size": f"{IMAGERY_PX},{IMAGERY_PX}",
        "format": "tiff",
        "pixelType": "U8",
        "bandIds": "0,1,2",
        "interpolation": "RSP_BilinearInterpolation",
        "mosaicRule": json.dumps({"where": NAIP_WHERE}, separators=(",", ":")),
        "f": "image",
    }


def scene_params(tile: dict) -> dict:
    """The catalog query naming the scenes under the whole drape (E4)."""
    f = imagery_frames(tile)
    return {
        "where": NAIP_WHERE,
        "geometry": f"{f[0]['x0']},{f[0]['y0']},{f[3]['x1']},{f[3]['y1']}",
        "geometryType": "esriGeometryEnvelope",
        "inSR": f[0]["epsg"],
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": "Name,acquisition_date,agency,resolution_value",
        "returnGeometry": "false",
        "orderByFields": "Name",
        "f": "json",
    }


def fetch_retry(url: str, params: dict, tries: int = 4, wait_s: float = 5.0) -> bytes:
    """`fetch`, tried again after a server error (5xx) with a growing wait; a client error (4xx) raises at once."""
    for attempt in range(tries):
        try:
            return fetch(url, params)
        except urllib.error.HTTPError as e:
            if e.code < 500 or attempt == tries - 1:
                raise
            time.sleep(wait_s * (attempt + 1))
    raise AssertionError("unreachable")


def scene_query(tile: dict) -> list[dict]:
    """The NAIP scenes under the drape: name, acquisition day (UTC), agency and resolution."""
    import datetime

    doc = json.loads(fetch_retry(NAIP_URL + "/query", scene_params(tile)))
    if "error" in doc:
        raise RuntimeError(f"NAIP catalog: {doc['error']}")
    day = lambda ms: datetime.datetime.fromtimestamp(ms / 1000.0, datetime.timezone.utc).date().isoformat()
    return [{"name": a["Name"], "acquired": day(a["acquisition_date"]), "agency": a["agency"], "resolution_m": a["resolution_value"]}
            for a in (feature["attributes"] for feature in doc.get("features", []))]


def fetch_rgb(frame: dict) -> np.ndarray:
    """One quadrant's three bands, uint8, shape (3, IMAGERY_PX, IMAGERY_PX), row 0 at the north (an image's order)."""
    from rasterio.io import MemoryFile

    data = fetch_retry(NAIP_URL + "/exportImage", naip_params(frame))
    if data[:1] == b"{":
        raise RuntimeError(f"NAIP returned an error: {data[:300]!r}")
    with MemoryFile(data) as mem, mem.open() as ds:
        rgb = ds.read()
    if rgb.shape != (3, IMAGERY_PX, IMAGERY_PX) or rgb.dtype != np.uint8:
        raise RuntimeError(f"expected 3 × {IMAGERY_PX}² bytes, got {rgb.shape} {rgb.dtype}")
    return rgb


def luma(rgb: np.ndarray) -> np.ndarray:
    """Rec. 709 luma of 8-bit R, G, B, rounded to a byte: the imagery as luminance only (spec §9 rule 1)."""
    r, g, b = (rgb[i].astype(np.float64) for i in range(3))
    return np.clip(np.round(0.2126 * r + 0.7152 * g + 0.0722 * b), 0, 255).astype(np.uint8)


def tone_of(grays: list[np.ndarray]) -> dict:
    """The stretch the shader applies (E1): the mosaic's 0.5th and 99.5th luma percentiles, and the gamma."""
    lo, hi = np.percentile(np.concatenate([g.ravel() for g in grays]), TONE_PERCENTILES)
    return {"lo": float(lo), "hi": float(hi), "gamma": IMAGERY_GAMMA}


def encode_jpeg(gray: np.ndarray, quality: int) -> bytes:
    """One single-band JPEG at `quality`, through GDAL's JPEG driver (rasterio writes it by copy on close)."""
    from rasterio.errors import NotGeoreferencedWarning
    from rasterio.io import MemoryFile

    with warnings.catch_warnings():
        warnings.simplefilter("ignore", NotGeoreferencedWarning)
        with MemoryFile() as mem:
            with mem.open(driver="JPEG", width=gray.shape[1], height=gray.shape[0], count=1, dtype="uint8", QUALITY=str(quality)) as dst:
                dst.write(gray, 1)
            return mem.read()


def pick_quality(grays: list[np.ndarray], target: int, encode=encode_jpeg) -> tuple[int, list[bytes]]:
    """The highest JPEG quality from 95 down whose tiles total at most `target` bytes, and the tiles at it (E3)."""
    for quality in range(95, 29, -1):
        blobs = [encode(g, quality) for g in grays]
        if sum(len(b) for b in blobs) <= target:
            return quality, blobs
    raise RuntimeError(f"no JPEG quality from 95 to 30 fits {target} bytes")


def jpeg_frame(blob: bytes) -> dict | None:
    """A JPEG's frame header (SOF0 to SOF2): its component count and size; None when it has none."""
    i = 2
    while i + 9 < len(blob) and blob[i] == 0xFF:
        marker, length = blob[i + 1], int.from_bytes(blob[i + 2:i + 4], "big")
        if 0xC0 <= marker <= 0xC2:
            return {"components": blob[i + 9], "width": int.from_bytes(blob[i + 7:i + 9], "big"), "height": int.from_bytes(blob[i + 5:i + 7], "big")}
        i += 2 + length
    return None


def build_imagery(tile_json: Path) -> dict:
    """Write imagery.json and four gray JPEGs beside tile.json: display-only imagery the engine never reads (E2).

    imagery.json records the scenes, the request's every parameter, the day, the tone, the quality and each tile's
    SHA-256, so the committed files can be traced to their request and checked against it, as context.json is (CD3).
    """
    import datetime
    import hashlib

    tile = json.loads(tile_json.read_text(encoding="utf-8"))
    frames = imagery_frames(tile)
    scenes = scene_query(tile)
    grays = [luma(fetch_rgb(f)) for f in frames]
    tone = tone_of(grays)
    quality, blobs = pick_quality(grays, IMAGERY_TARGET_B)
    if sum(len(b) for b in blobs) > IMAGERY_LIMIT_B:
        raise RuntimeError("the imagery passes design §7's 1.6 MB")
    tiles = []
    for f, blob in zip(frames, blobs):
        name = f"imagery-{f['quad']}.jpg"
        (tile_json.parent / name).write_bytes(blob)
        tiles.append({"quad": f["quad"], "file": name, "qx": f["qx"], "qy": f["qy"], "bytes": len(blob), "sha256": hashlib.sha256(blob).hexdigest()})
    side = tile["cols"] * tile["cell_m"]
    header = {
        "format": "skein-imagery-v1", "px": IMAGERY_PX, "m_per_px": IMAGERY_M_PER_PX,
        "origin_e": -tile["cell_m"] / 2.0, "origin_n": -tile["cell_m"] / 2.0, "size_m": float(side),
        "tone": tone, "quality": quality, "tiles": tiles,
        "provenance": {
            "imagery": "USDA NAIP 2022 via the USGS NAIP image service, Rec. 709 luma at 2.5 m (public domain)",
            "epsg": tile["provenance"]["epsg"],
            "scenes": [s["name"] for s in scenes],
            "acquired": sorted({s["acquired"] for s in scenes}),
            "source": {"url": NAIP_URL + "/exportImage", "params": [naip_params(f) for f in frames],
                       "fetched": datetime.datetime.now(datetime.timezone.utc).date().isoformat()},
        },
    }
    # LF on any platform: committed as generated.
    (tile_json.parent / "imagery.json").write_text(json.dumps(header, indent=2) + "\n", encoding="utf-8", newline="\n")
    return {"quality": quality, "bytes": sum(t["bytes"] for t in tiles), "tone": tone, "scenes": len(scenes)}
```
`main` gains, beside `--context`:
`parser.add_argument("--imagery", type=Path, metavar="TILE_JSON", help="write the display-only imagery beside TILE_JSON")`,
and before the `--context` branch: `if args.imagery: print(json.dumps(build_imagery(args.imagery)), flush=True); return 0`.

- [ ] **Step 4: Build the committed assets**

Check the machine's load first. Run (network; four exports of about 12.6 MB each, about 9 s apiece on 2026-10-03):
`python tools/terrain/build_tile.py --imagery scenarios/tiles/valley-of-fire/tile.json`
Expected: one JSON line with `quality` 73 and `bytes` about 1,473,124 (the probe's figures, est.: GDAL 3.12.4; another
GDAL may move them a few KB), `tone` about `{ lo: 105.6, hi: 186.1, gamma: 1.5 }`, `scenes` 6. `git status` shows the five
new files and nothing else under `scenarios/`. Open one JPEG and look: gray, north up, roads and washes visible.

- [ ] **Step 5: Run the tests**

Run: `cd tools/terrain && python -m unittest test_build_tile -v`, `cd web && npx vitest run src/budgets.test.ts`,
`bash tools/metrics/summaries.sh --check`, and `git diff --quiet 5d7f969..HEAD -- crates; echo $?`.
Expected: PASS; summaries unchanged; `0`.

- [ ] **Step 6: Commit**

```bash
git add .gitattributes tools/terrain/build_tile.py tools/terrain/test_build_tile.py web/src/budgets.test.ts scenarios/tiles/valley-of-fire/imagery.json scenarios/tiles/valley-of-fire/imagery-sw.jpg scenarios/tiles/valley-of-fire/imagery-se.jpg scenarios/tiles/valley-of-fire/imagery-nw.jpg scenarios/tiles/valley-of-fire/imagery-ne.jpg
git commit -m "feat(terrain): the Imagery drape: NAIP 2022 over Valley of Fire as four gray 2048 px JPEGs at 2.5 m, luma only, the quality searched to 1.5 MB, with a header naming its scenes, request, tone and checksums beside the tile, which never names it"
```

---

### Task 2: Two rates: text figures at 1 Hz, queries and furniture reads at 2 Hz (D4); the Truth count at the figures' rate (D7)

OD41's D4 and D7, E13. Main §9 rule 7 ("changing values update at a limited rate so they do not jitter"): text figures
move to the human-factors limit for alphanumerics read reliably, once a second (MIL-HDBK-761A, through the FAA's HFDS
§8.5.1.3); what moves geometry or keeps labels clear stays at 2 Hz. The Truth lens bar's count, which M1.5c Task 11's
review saw change up to three times a second at 16×, writes on the figures' tick. Early in M1.5d, so every later task's
smoke waits are timed at the final rates; before M2a's Task 8 by R3. Review Focus 5.

**Files:**
- Modify: `web/src/ui/rates.ts`; the readers that change rate: `web/src/ui/useSelectionQuery.ts` (`:117`, the queries'
  default), `web/src/ui/LabelLayer.tsx` (`readsFurniture` and `labelFrameDue`, `:716–737`; the count's write), 
  `web/src/ui/OffscreenChevron.tsx` (`:74`, its furniture read), `web/src/ui/EventStrip.tsx` (`:131`, the simulated band);
  the comments that say "2 Hz" or "500 ms" of a text figure (re-read at `d1c2893`): `web/src/ui/{DronePanel.tsx (:162,
  :177),TrackPanel.tsx (:113, :135),LabelLayer.tsx (:91, :275–276, :342, :1019),trackSnapshot.ts (:40),hudMath.ts (:218:
  "200 at 2 Hz is 100 s"; 200 at 1 Hz is 200 s),useSelectionQuery.ts (:106–107)}`, `web/src/state/store.ts` (`:36`, the
  NIS trace: it stays "at most two a second", now by `QUERY_HZ`), `web/src/probe/probe.ts` (`:82–85`: `STILL_MS` derives
  from `FIGURE_MS` and becomes 1,100 ms). The comments that say "2 Hz" of a query or the simulated band stay true and name
  `QUERY_HZ` where they name a constant (`EventStrip.tsx:127, :257`; `Footprint.tsx:66, :106`, `Terrain.tsx:58`,
  `viewLens.ts:22`, `LensSwitch.tsx:15`, `store.ts:145, :171`, `pace.ts:98, :108` need no change).
- Modify, the tests and waits that move: `web/src/readability.test.ts` (`:1023–1039`, the cadence pins, `FIGURE_HZ = 2`
  at `:1038`), `web/src/ui/orders.test.ts` (`:247`, `[…, FIGURE_MS, 500]`; its comments `:226`, `:246`),
  `web/src/ui/LabelLayer.test.ts` (`:343–441`, the 500 ms tick tests, the owed-frame tests and the cadence test; the titles
  and comments at `:360–361`, `:393`, `:409`, `:430`, `:577`, `:589` that name 500 ms or 2 Hz), `web/src/ui/intent.test.ts`
  and `web/src/ui/hudMath.test.ts` (comments only: `:202–203`, "any 2 Hz sample … the next sample at 500 ms"; `:205`, "2 Hz
  samples at 16× land about 80 ticks apart"; at 1 Hz about 160, and `messageRate`'s baseline rule still leaves one sample
  behind the window, so its test's own samples stand), `web/e2e/readability.spec.ts` (`SETTLE_MS` 900, `:68–69`, "the
  labels' next 500 ms text tick"), `web/e2e/capture-m1-5.spec.ts` (`still`'s literal 600 ms at `:62`, in `:55–68`, and its
  comment `:50–54`; `openAt`'s comment, `:96`, "outlasts the strip's 2 Hz figures"), `web/e2e/frame.ts` (its comment at `:116`;
  `framesSettled`'s window derives), `web/e2e/smoke.spec.ts` (the waits derived from `FIGURE_MS` at `:3008–3009` (the
  alerts test), `:4226–4237` (`framesWhileStill`, its comment "their next 500 ms read") and `:4375–4458` (the paused-seek
  figures test), and the tests that wait through them, re-timed: paused and still (`:4278`) and "play, click a drone …
  at most 2 frames a second" (`:4465`, its comment "within the figures' 500 ms tick"); the three lenses test's count check,
  `:1215–1240`).

**Interfaces:**
- Consumes: `useSampled`; `QueryPoller` and `usePolledQuery`; the label layer's `refreshedAt`, `chromeAt`, `writeCount`,
  `st.untrackedHidden`, `st.shownUntracked`, `notInPictureText`.
- Produces: `FIGURE_HZ` 1 and `FIGURE_MS` 1000 (text figures); `QUERY_HZ` 2 and `QUERY_MS` 500 (queries and furniture
  reads); `countToWrite(shown: number, hidden: number, refreshed: boolean): number | null` (`LabelLayer.tsx`, exported).

**Key mutants:** `QUERY_HZ` used for the strip's counts (text at 2 Hz); `FIGURE_HZ` left as the drone query's rate (the
footprint at 1 Hz); the furniture read left at `FIGURE_MS` (labels clear a new notice up to 1 s late); `labelFrameDue`'s
furniture term at `FIGURE_MS`; `readsFurniture` no longer reading with every figure refresh (M1.5c Task 8b's alternation
returns: a paused canvas drawing for ever); the count written on every frame, or on every change; a rate written as a
number outside `rates.ts`; `SETTLE_MS` or `still` left at their 500 ms-era values.

- [ ] **Step 1: Write the failing tests**

`readability.test.ts`, the cadence test becomes:
```ts
  test('every rate takes its value from the one cadence file: text figures at 1 Hz, queries and furniture reads at 2 Hz, the clock at 4 Hz; no rate or interval is written as a number elsewhere (spec §9 rule 7; D4)', () => {
    const found: string[] = [];
    for (const path of sources().filter(isScript)) {
      const text = read(path);
      for (const args of callArgs(text, 'useSampled')) if (/^[\d.]+$/.test(args[1] ?? '')) found.push(`${path}: useSampled(…, ${args[1]})`);
      if (path === CADENCE) continue;
      for (const m of text.matchAll(/\b\w*(?:_HZ\s*=\s*[124]|REFRESH_MS\s*=\s*(?:500|1000))\s*;/g)) found.push(`${path}: ${m[0]}`);
    }
    expect(found).toEqual([]);
    expect(read(CADENCE)).toMatch(/export const FIGURE_HZ = 1;/);
    expect(read(CADENCE)).toMatch(/export const QUERY_HZ = 2;/);
    expect(read(CADENCE)).toMatch(/export const CLOCK_HZ = 4;/);
  });

  test('text figures read at FIGURE_HZ; the queries, the furniture reads and the simulated band at QUERY_HZ (D4)', () => {
    const uses = (path: string, ...names: string[]) => names.some((n) => new RegExp(`\\b${n}\\b`).test(read(path)));
    for (const path of ['ui/Hud.tsx', 'ui/AlertsPanel.tsx', 'ui/OrdersPanel.tsx', 'ui/DronePanel.tsx', 'ui/TrackPanel.tsx'])
      expect([path, uses(path, 'FIGURE_HZ', 'FIGURE_MS'), uses(path, 'QUERY_HZ', 'QUERY_MS')]).toEqual([path, true, false]);
    for (const path of ['ui/useSelectionQuery.ts', 'ui/OffscreenChevron.tsx', 'ui/EventStrip.tsx'])
      expect([path, uses(path, 'QUERY_HZ', 'QUERY_MS'), uses(path, 'FIGURE_HZ', 'FIGURE_MS')]).toEqual([path, true, false]);
    expect(read('ui/useSelectionQuery.ts')).toMatch(/hz = QUERY_HZ/);
  });
```
(`sources`, `isScript`, `read` and `CADENCE` are the file's; the paths are written as its `CADENCE` is.)
`orders.test.ts:247`: `expect([interval.mock.calls.length, interval.mock.calls[0][1], FIGURE_MS]).toEqual([1, FIGURE_MS, 1000]);`
with its comment "Its period: the figures' rate, 1 Hz."
`LabelLayer.test.ts`, the badge-figure tests re-derived from the constants:
- **"change only on the figures' tick"** (was "the 500 ms tick"): the frames at 200, 499 and 500 become 200,
  `FIGURE_MS − 1` and `FIGURE_MS`; the badge holds until `FIGURE_MS`.
- **"while the timeline is dragged, no two refreshes are closer than `FIGURE_MS`"**: `≥ 500` reads `≥ FIGURE_MS`, and the
  three-second drag has at least 3 refreshes (was 6).
- **the owed-frame test** (two rates now):
  ```ts
    // A seek lands 200 ms later: its figures wait for their tick (FIGURE_MS); the furniture read falls due first.
    expect(labelFrameDue(st.refreshedAt, 1000, 1200)).toBe(1000 + QUERY_MS);
    // That frame reads the furniture alone; the figures' frame follows, and owes nothing.
    frame(st, scene([...six, drone(7, 110, 130, ACTIVITY_CODE.Search)]), 'mid', 1000 + FIGURE_MS);
    expect(labelsOf(st, 'badge')[0].text.line1).toBe('7 SEARCHING');
    expect(labelFrameDue(st.refreshedAt, 1000 + FIGURE_MS, 1000 + FIGURE_MS)).toBeNull();
    // The two reads fall due apart now: the frame is owed at the first.
    expect(labelFrameDue(1400, 1100, 1450)).toBe(1100 + QUERY_MS);
    expect(labelFrameDue(1450, 1100, 1450)).toBe(1100 + QUERY_MS);
    expect(labelFrameDue(1100, 1450, 1450)).toBe(1100 + FIGURE_MS);
  ```
- **the cadence test** (`owedAfter`, M1.5c Task 8b's C1): `owedAfter`'s figure refresh reads `FIGURE_MS`; its bound
  becomes two owed frames (one furniture read, one figure refresh), never more, and it gains the case that needs two: a
  refresh at 1,000 ms, a stage change at 1,200 ms, paused at 1,300 ms:
  ```ts
    expect(owedAfter([[1000, false], [1200, true], [1300, false]], 16)).toBe(2);
  ```
  and its existing loops assert `≤ 2` (they pass today at 1). After those two frames nothing is owed: the loop in
  `owedAfter` stops (its cap of 100 is never reached; assert `< 3` there too). The controller accepted the bound of two; it
  stays within the "paused and still" smoke test's `framesWhileStill` ≤ 2, which this task leaves as it is.

The count (D7), a new test in `LabelLayer.test.ts`:
```ts
test("the Truth lens bar's count changes at most once a second at any speed: written only on the figures' tick (D7; spec §9 rule 7; M1.5c Task 11 review m-3)", () => {
  expect([countToWrite(2, 3, false), countToWrite(2, 3, true), countToWrite(3, 3, true)]).toEqual([null, 3, null]);
  // The evaluator's custody rule flapping at 16×: the hidden count alternates every 300 ms; frames at 60 Hz for 5 s.
  let [shown, refreshedAt, writes] = [-1, -Infinity, 0];
  for (let t = 0; t <= 5000; t += 1000 / 60) {
    const hidden = Math.floor(t / 300) % 2 === 0 ? 2 : 3;
    const refreshed = t - refreshedAt >= FIGURE_MS;
    if (refreshed) refreshedAt = t;
    const w = countToWrite(shown, hidden, refreshed);
    if (w !== null) [shown, writes] = [w, writes + 1];
  }
  expect(writes).toBeLessThanOrEqual(6);
});
```
Run: `cd web && npm test -- readability orders LabelLayer`
Expected: FAIL (the constants and `countToWrite` missing; the old values).

- [ ] **Step 2: Implement**

`rates.ts`:
```ts
/**
 * How often a text figure refreshes, Hz: once a second, the human-factors limit for alphanumerics read reliably
 * (MIL-HDBK-761A, through the FAA's HFDS §8.5.1.3) and spec §9 rule 7's limited rate (D4). The labels' figures, the strip's
 * counts and message rate, the cards' figures, the Alerts and Orders readings, the Truth count.
 */
export const FIGURE_HZ = 1;
/** The same cadence as an interval, ms. */
export const FIGURE_MS = 1000 / FIGURE_HZ;
/**
 * How often the view asks the worker and reads the stage's furniture, Hz (D4): the drone and View-as queries (the footprint,
 * the View-as coverage wash, the NIS trace), the label layer's and the off-screen chevron's furniture reads (labels clear a
 * notice within half a second), and the timeline's simulated band. Geometry and clearance, not words.
 */
export const QUERY_HZ = 2;
export const QUERY_MS = 1000 / QUERY_HZ;
```
(`CLOCK_HZ` 4 and `PULSE_MS` unchanged.)
`useSelectionQuery.ts`: `hz = QUERY_HZ`, its comment "at `QUERY_HZ`, the queries' rate (D4)". `OffscreenChevron.tsx:74`:
`QUERY_MS`. `EventStrip.tsx:131`: `useSampled(() => useStore.getState().horizon, QUERY_HZ)`.
`LabelLayer.tsx`:
```ts
export function labelFrameDue(refreshedAt: number, chromeAt: number, now: number): number | null {
  const due = Math.min(refreshedAt < now ? refreshedAt + FIGURE_MS : Infinity, chromeAt < now ? chromeAt + QUERY_MS : Infinity);
  return due === Infinity ? null : due;
}

export function readsFurniture(refreshedAt: number, chromeAt: number, now: number, stageMoved: boolean): boolean {
  return now - refreshedAt >= FIGURE_MS || now - chromeAt >= QUERY_MS || stageMoved;
}

/** The Truth count to write this frame (D7): the hidden count, on a frame that refreshed the figures, when it differs from the one shown; else null. */
export function countToWrite(shown: number, hidden: number, refreshed: boolean): number | null {
  return refreshed && hidden !== shown ? hidden : null;
}
```
with the two doc comments rewritten for the two rates (the furniture is read with every figure refresh, Task 8b's rule,
and every `QUERY_MS` besides; a paused canvas owes at most two frames after a change, then none). `writeCount` reads
`countToWrite(st.shownUntracked, st.untrackedHidden, st.refreshedAt === now)` (the frame's own `now`), so the count
changes at most once a second and a change while paused shows at the figures' owed frame.
The comments named in Files say 1 Hz for text figures and name `QUERY_HZ` where it applies.
`readability.spec.ts`: `const SETTLE_MS = FIGURE_MS + 400;` ("the camera's transition, then the labels' next text tick"),
importing `FIGURE_MS`. `capture-m1-5.spec.ts`'s `still` (`:55–68`): its wait runs inside `page.evaluate`, where the spec's
imports are not in scope, so the period goes in as the evaluate's argument: `page.evaluate(async (ms) => { …
setTimeout(resolve, ms) … }, FIGURE_MS + 100)`, importing `FIGURE_MS`; its comment and `openAt`'s (`:96`) say the labels'
1 s read. `frame.ts:116`: "the labels' text read (`FIGURE_MS`)".

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: The smoke tests**

- **the three lenses: …**: its count check (`:1215–1240`, M1.5c Task 11's minor round: a `MutationObserver` on
  `[data-untracked-count]` counting `__countWrites.writes` and `.changes` while playing at `setRate(20)`) gains a 5 s window
  at 16× (`setRate(160)`) in Truth, read off the same observer, in which the lens bar's count text changes at most 6 times
  (it changed up to 15 before); its writes-against-changes check stands.
- The tests whose waits derive from `FIGURE_MS` (the alerts test's wait at `:3008–3009`, paused and still at `:4278`
  through `framesWhileStill` at `:4232`, the paused-seek figures test at `:4375`, and "play, click a drone …" at `:4465`)
  keep their logic; each is run three times and its timeout re-timed (each still window is about 0.5 s longer).
- Then, as this task's last step, the full smoke suite and the whole readability sweep, once: the rates test
  (`@readability changing figures …`) passes with text at 1 Hz and the clock at 4 Hz, and every reference scene still has
  `underChrome` 0 (labels clear the furniture at `QUERY_MS`).

Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add web/src/ui/rates.ts web/src/ui/useSelectionQuery.ts web/src/ui/LabelLayer.tsx web/src/ui/OffscreenChevron.tsx web/src/ui/EventStrip.tsx web/src/ui/DronePanel.tsx web/src/ui/TrackPanel.tsx web/src/ui/trackSnapshot.ts web/src/ui/hudMath.ts web/src/state/store.ts web/src/probe/probe.ts web/src/readability.test.ts web/src/ui/orders.test.ts web/src/ui/LabelLayer.test.ts web/src/ui/intent.test.ts web/src/ui/hudMath.test.ts web/e2e/readability.spec.ts web/e2e/capture-m1-5.spec.ts web/e2e/frame.ts web/e2e/smoke.spec.ts
git commit -m "feat(web): text figures change once a second, the human-factors limit, while the drone and View-as queries and the furniture reads keep 2 Hz; the Truth count writes on the figures' tick, so it no longer flickers at 16x"
```
The report gives the bundle delta and the re-timed tests.

---

### Task 3: Imagery on the map: `B`, the drape under every symbol, contours per basemap

Design §4.4 (F14), §4.11, §5's keys (`B`), §7; notes §6; OD41's D1 and D2; E1, E5, E6. The store loads the drape on the first switch;
the terrain's own shader draws it through the recorded tone into Relief's range; the Layers panel's Basemap group gets
its Relief or Imagery control and the full sources line. Review Focus 1, 5 and 6.

**Files:**
- Create: `web/src/scene/{imagery.ts,imagery.test.ts}`.
- Modify: `web/src/scene/{terrainMaterial.ts,Terrain.tsx,sceneStats.ts,pace.ts,pace.test.ts}`,
  `web/src/state/{store.ts,store.test.ts}`, `web/src/ui/{keys.ts,keys.test.ts,layers.ts,layers.test.ts,LayersPanel.tsx,app.css}`,
  `web/src/readability.test.ts`, `web/e2e/smoke.spec.ts`.

**Interfaces:**
- Consumes: Task 1's `imagery.json`; SYNC C2's landed `layerGroups`, `LayerRow`, `LayerToggle` and `LAYER_DEFAULTS` (in
  `ui/layerToggles.ts`, re-exported by `layers.ts`), `SOURCES`, `LayersPanel`'s `RowToggle` (one per non-null toggle), the
  store's `layers` and `toggleLayer`, `Terrain.tsx`'s `uContourAlpha` from `layers.contours`; `isAppPage`
  (`worker/load.ts`); `COLORS.terrainBase`, `COLORS.terrainLit`; `showToast`; `SessionInfo.terrain.{url,header}`;
  `TerrainHeader`.
- Produces: in `scene/imagery.ts`: `IMAGERY_FORMAT`, `QUADS`, `ImageryTone`, `ImageryHeader`, `Imagery`
  (`{ tileUrl, header, textures }`, textures in `QUADS` order), `imageryTone(v, tone)`, `imageryUv(e, n, header)`,
  `imageryProblem(header, tile)`, `loadImagery(tileUrl, tile, fetchFn?, decode?)`, `imageryLoader` (`{ load }`, replaced in
  tests), `IMAGERY_GLSL`, `IMAGERY_CAPTION`, `acquiredText(dates)`, `imageryCaption(imagery, state)`; in the store: `Basemap` (`'relief' | 'imagery'`),
  `basemap` (drawn), `imagery` (drawn), `imageryState` (`'idle' | 'loading' | 'failed'`, quiet), `contourMemory`
  (quiet), `setBasemap(b)`, `shownBasemap(s)`; `LayerRow.toggle` gains `'basemap'`; `SOURCES` reads design §4.11's line; `b` bound;
  `sceneStats.imageryOn` (1 while the terrain draws the drape, else 0: M1.5c Task 13 review I-1's rule that a Layers control
  is proved by what its layer drew).

**Key mutants:** the gamma dropped from `imageryTone` (GLSL or TS); the clamp removed, so a luma above `hi` draws brighter
than lit Relief; the quadrant's `v` running south; `uImageryOn` set before the textures arrive; a second switch fetching
again; a failed load leaving `basemap` at `imagery`; a load that finishes after a new session landing on it; contours
switched off before the drape lands (Relief without contours while it loads), or not restored per basemap; `basemap` classed quiet (no frame on a switch); the context ring's material reading the drape.

- [ ] **Step 1: Write the failing tests**

Create `web/src/scene/imagery.test.ts`:
```ts
import { expect, test, vi } from 'vitest';
import type { TerrainHeader } from '../transport/types';
import { IMAGERY_CAPTION, type ImageryHeader, acquiredText, imageryCaption, imageryProblem, imageryTone, imageryUv, loadImagery } from './imagery';

const TILE = { cols: 1024, rows: 1024, cell_m: 10 } as TerrainHeader;
const tone = { lo: 105.64, hi: 186.11, gamma: 1.5 };
const header = (): ImageryHeader => ({
  format: 'skein-imagery-v1', px: 2048, m_per_px: 2.5, origin_e: -5, origin_n: -5, size_m: 10240, tone, quality: 73,
  tiles: (['sw', 'se', 'nw', 'ne'] as const).map((quad, i) => ({ quad, file: `imagery-${quad}.jpg`, qx: i % 2, qy: Math.floor(i / 2), bytes: 1, sha256: '' })),
  provenance: { imagery: '', epsg: 32611, scenes: [], acquired: ['2022-06-12'], source: { url: '', params: [], fetched: '' } },
});

test("the tone stretches lo..hi onto 0..1 by its gamma and clamps outside, so no ground passes lit Relief (E1)", () => {
  expect([imageryTone(105.64, tone), imageryTone(186.11, tone), imageryTone(0, tone), imageryTone(255, tone)]).toEqual([0, 1, 0, 1]);
  expect(imageryTone((105.64 + 186.11) / 2, tone)).toBeCloseTo(0.5 ** 1.5, 12);
});

test('a ground point finds its quadrant and its place in it, v northward: sw holds the origin, ne the far corner', () => {
  const h = header();
  expect(imageryUv(-5, -5, h)).toEqual({ quad: 0, u: 0, v: 0 });
  expect(imageryUv(5115, 5115, h)).toEqual({ quad: 3, u: 0, v: 0 });
  expect(imageryUv(3835, 6395, h)).toEqual({ quad: 2, u: 0.75, v: 0.25 });
  expect(imageryUv(10235, 10235, h)).toEqual({ quad: 3, u: 1, v: 1 });
  expect(imageryUv(10236, 0, h)).toBeNull();
});

test('a header that does not fit the tile is refused with why (Review Focus 1)', () => {
  expect(imageryProblem(header(), TILE)).toBeNull();
  expect(imageryProblem({ ...header(), format: 'other' }, TILE)).toMatch(/unknown format/);
  expect(imageryProblem({ ...header(), px: 1024 }, TILE)).toMatch(/not the tile's 10240 m/);
  expect(imageryProblem({ ...header(), origin_e: 0 }, TILE)).toMatch(/pixel corner/);
  expect(imageryProblem({ ...header(), tiles: header().tiles.slice().reverse() }, TILE)).toMatch(/not sw, se, nw, ne/);
  expect(imageryProblem({ ...header(), tone: { lo: 190, hi: 100, gamma: 1.5 } }, TILE)).toMatch(/tone/);
});

const reply = (body: unknown, ok = true, html = false) => ({
  ok,
  headers: { get: (n: string) => (n.toLowerCase() === 'content-type' ? (html ? 'text/html' : 'application/json') : null) },
  json: async () => body,
  blob: async () => new Blob([JSON.stringify(body)]),
});

test('the loader reads the header beside the tile and its four tiles once each, in order; the app page or a failed tile is a problem, never a throw', async () => {
  const urls: string[] = [];
  const fetchOk = vi.fn(async (u: string) => (urls.push(u), reply(u.endsWith('imagery.json') ? header() : 'jpeg')));
  const decode = vi.fn(async () => ({ width: 2048, height: 2048 }) as unknown as ImageBitmap);
  const r = await loadImagery('http://h/tiles/valley-of-fire/tile.json', TILE, fetchOk, decode);
  expect('imagery' in r && r.imagery.textures.length).toBe(4);
  expect(urls).toEqual(['imagery.json', 'imagery-sw.jpg', 'imagery-se.jpg', 'imagery-nw.jpg', 'imagery-ne.jpg'].map((f) => `http://h/tiles/valley-of-fire/${f}`));
  // No imagery beside this tile: the server answers with the app's page.
  expect(await loadImagery('http://h/t/tile.json', TILE, async () => reply('<html>', true, true), decode)).toEqual({ problem: 'none', why: 'this terrain has no imagery' });
  const failing = async (u: string) => (u.endsWith('ne.jpg') ? reply(null, false) : reply(u.endsWith('imagery.json') ? header() : 'jpeg'));
  expect(await loadImagery('http://h/t/tile.json', TILE, failing, decode)).toEqual({ problem: 'failed', why: 'imagery-ne.jpg not loaded' });
  const corrupt = vi.fn(async () => Promise.reject(new Error('The source image could not be decoded.')));
  expect(await loadImagery('http://h/t/tile.json', TILE, fetchOk, corrupt)).toEqual({ problem: 'failed', why: 'The source image could not be decoded.' });
});

test("the caption's date reads as the Layers panel prints it", () => {
  expect([acquiredText(['2022-06-12']), acquiredText(['2022-06-12', '2022-07-02'])]).toEqual(['12 June 2022', '12 June to 2 July 2022']);
});

test('the Basemap row says what Imagery is before it loads, its date once loaded, and what its load is doing (E4)', () => {
  const loaded = { tileUrl: '', header: header(), textures: [] };
  expect([imageryCaption(null, 'idle'), imageryCaption(null, 'loading'), imageryCaption(null, 'failed'), imageryCaption(loaded, 'idle')]).toEqual([
    IMAGERY_CAPTION,
    `${IMAGERY_CAPTION} · loading…`,
    `${IMAGERY_CAPTION} · could not be loaded`,
    'Imagery: USDA NAIP, 12 June 2022, gray at 2.5 m',
  ]);
});
```
(`isAppPage`, in `worker/load.ts`, reads a `content-type` that starts `text/html`: the dev server's and a static host's
fallback page for a missing file.)

`web/src/state/store.test.ts`, a new `describe`:
```ts
describe('the basemap (design §4.4 F14, §4.11; E5, E6; Review Focus 1)', () => {
  const tile = { cols: 1024, rows: 1024, cell_m: 10 } as SessionInfo['terrain']['header'];
  const session = (url = 'http://h/tiles/v/tile.json') => ({ ...fakeSession(), terrain: { url, header: tile } }) as SessionInfo;
  const drape = (tileUrl: string) => ({ tileUrl, header: {} as ImageryHeader, textures: [] });
  let resolve: (r: Awaited<ReturnType<typeof imageryLoader.load>>) => void = () => {};
  const load = vi.fn(() => new Promise<Awaited<ReturnType<typeof imageryLoader.load>>>((r) => (resolve = r)));
  const real = imageryLoader.load;
  beforeEach(() => {
    load.mockClear();
    imageryLoader.load = load;
    useStore.setState({ session: session(), basemap: 'relief', imagery: null, imageryState: 'idle', contourMemory: { relief: true, imagery: false }, layers: LAYER_DEFAULTS, toast: null });
  });
  afterEach(() => void (imageryLoader.load = real));

  test('the first switch loads once, shows Imagery when the drape lands, and a second press while it loads fetches nothing more', async () => {
    useStore.getState().setBasemap('imagery');
    useStore.getState().setBasemap('relief');
    useStore.getState().setBasemap('imagery');
    expect([load.mock.calls.length, useStore.getState().imageryState]).toEqual([1, 'loading']);
    resolve({ imagery: drape('http://h/tiles/v/tile.json') });
    await vi.waitFor(() => expect(useStore.getState().imagery).not.toBeNull());
    expect([useStore.getState().basemap, useStore.getState().imageryState]).toEqual(['imagery', 'idle']);
    useStore.getState().setBasemap('relief');
    useStore.getState().setBasemap('imagery');
    expect(load.mock.calls.length).toBe(1);
  });

  test('a failure returns to Relief, says why once, and the next switch tries again', async () => {
    useStore.getState().setBasemap('imagery');
    resolve({ problem: 'failed', why: 'imagery-ne.jpg not loaded' });
    await vi.waitFor(() => expect(useStore.getState().imageryState).toBe('failed'));
    expect([useStore.getState().basemap, useStore.getState().toast]).toEqual(['relief', 'Imagery could not be loaded: the map stays on Relief']);
    useStore.getState().setBasemap('imagery');
    expect([load.mock.calls.length, useStore.getState().imageryState]).toEqual([2, 'loading']);
    resolve({ problem: 'none', why: 'this terrain has no imagery' });
    await vi.waitFor(() => expect(useStore.getState().toast).toBe('This terrain has no imagery: the map stays on Relief'));
  });

  test("a drape that lands after a new session is dropped: the old tile's imagery never shows on the new one", async () => {
    useStore.getState().setBasemap('imagery');
    useStore.setState({ session: session('http://h/tiles/other/tile.json'), basemap: 'relief', imageryState: 'idle' });
    resolve({ imagery: drape('http://h/tiles/v/tile.json') });
    await new Promise((r) => setTimeout(r, 0));
    expect([useStore.getState().imagery, useStore.getState().basemap]).toEqual([null, 'relief']);
  });

  test("contours follow the basemap shown: Relief's until the drape lands, then off; each basemap remembers the last choice (E6)", async () => {
    const s = () => useStore.getState();
    s().setBasemap('imagery');
    // Still Relief on the map while the drape loads: its contours stay.
    expect([s().basemap, s().layers.contours]).toEqual(['imagery', true]);
    resolve({ imagery: drape('http://h/tiles/v/tile.json') });
    await vi.waitFor(() => expect(s().imagery).not.toBeNull());
    expect(s().layers.contours).toBe(false);
    s().toggleLayer('contours');
    s().setBasemap('relief');
    expect(s().layers.contours).toBe(true);
    s().toggleLayer('contours');
    s().setBasemap('imagery');
    expect(s().layers.contours).toBe(true);
    s().setBasemap('relief');
    expect(s().layers.contours).toBe(false);
  });

  test('no switch without a session', () => {
    useStore.setState({ session: null });
    useStore.getState().setBasemap('imagery');
    expect([useStore.getState().basemap, load.mock.calls.length]).toEqual(['relief', 0]);
  });
});
```
It imports `imageryLoader` and `type ImageryHeader` from `../scene/imagery` and `LAYER_DEFAULTS` from `../ui/layers`.
`pace.test.ts`'s `DRAWN` gains `'basemap'` and `'imagery'` (the terrain draws a frame for each); `pace.ts`'s `QUIET_KEYS`
(`:46`) gains `imageryState` and `contourMemory`, each with its comment: the tripwire "every value `SkeinState` declares is
classed" (`pace.test.ts:129–136`) fails until both are. `keys.test.ts`: `b` is bound once; `KEY_PLAN` keeps `c`, `x`, `a`, `d`
only: M1.5c Task 13's L test (`:217–219`) expects `['a', 'b', 'c', 'd', 'x']` and becomes `['a', 'c', 'd', 'x']`, its title's
"b, c, x, a and d" with it.
`layers.test.ts` (SYNC C2's file, as landed at `8d2417e`): "an honest legend" (`:47–91`) pins every row's swatch with
`toEqual`, so its `want` gains `basemap: { kind: 'ground', color: COLORS.terrainLit }`; the C13 test's last two lines
(`:163–164`) leave the basemap out of `LAYER_DEFAULTS`'s rows (`toggled.filter((id) => id !== 'footprint' && id !==
'basemap')`: the basemap is the store's `basemap`, not a layer toggle). Then the basemap row and the sources:
```ts
test('the Basemap group opens on Relief or Imagery, and ends with every source (design §4.11; D1)', () => {
  const basemap = layerGroups({ lens: 'picture', viewDrone: null })[0];
  expect([basemap.rows[0].id, basemap.rows[0].toggle, basemap.foot]).toEqual(['basemap', 'basemap', 'Elevation USGS 3DEP · Imagery USDA NAIP 2022 · Roads US Census TIGER/Line']);
  expect(basemap.rows[0].caption).toBe(IMAGERY_CAPTION);
});
```
and the toggled-rows expectation of its C13 test gains `'basemap'`.
`readability.test.ts`:
```ts
test('the Imagery ground lies inside lit Relief\'s range, so no symbol loses contrast over it (design §4.4 F14; E1)', () => {
  const { tone } = JSON.parse(readFileSync(join(SRC, '../../scenarios/tiles/valley-of-fire/imagery.json'), 'utf8')) as { tone: ImageryTone };
  // three holds the uniforms in linear light and the shader mixes there: a linear mix's luminance lies between its ends.
  const linear = (hex: string) => {
    const { r, g, b } = parseHex(hex);
    return [r, g, b].map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  };
  const [base, lit] = [linear(COLORS.terrainBase), linear(COLORS.terrainLit)];
  const y = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  for (let v = 0; v <= 255; v++) {
    const t = imageryTone(v, tone);
    const ground = base.map((b, i) => b + (lit[i] - b) * t);
    expect(y(ground)).toBeLessThanOrEqual(y(lit) + 1e-12);
    expect(y(ground)).toBeGreaterThanOrEqual(y(base) - 1e-12);
  }
  // The shader takes the same path: the drape's shade, then Relief's own mix.
  const src = terrainMaterial().fragmentShader;
  expect(src).toContain(IMAGERY_GLSL);
  expect(src).toMatch(/uImageryOn > 0\.5 \? imageryShade\(vGround\) : clamp\(dot\(/);
  expect(src).toContain('mix(uBase, uLit, shade)');
  expect(contextMaterial.toString()).not.toMatch(/imagery/i);
});
```
(`SRC` and `parseHex` as the file has them, the path built as `budgets.test.ts:19` builds it; it imports `imageryTone`, `IMAGERY_GLSL`, `type ImageryTone` from
`./scene/imagery` and `terrainMaterial`, `contextMaterial` from `./scene/terrainMaterial`.)

Run: `cd web && npm test -- imagery store pace keys layers readability`
Expected: FAIL (the module and the store keys are missing).

- [ ] **Step 2: Implement `scene/imagery.ts`**

```ts
import * as THREE from 'three';
import type { TerrainHeader } from '../transport/types';
import { isAppPage } from '../worker/load';

/*
 * The Imagery basemap (design §4.4 F14; OD12; notes §6): USDA NAIP 2022 as luminance only, four 2048 px gray JPEGs at
 * 2.5 m over the exercise area, beside the tile (`imagery.json`, which tile.json never names; E2). The store fetches it on
 * the first switch (`setBasemap`, E5); the terrain's own shader draws it through `imageryTone` into Relief's range
 * [terrainBase, terrainLit] (E1), so no ground is brighter than lit Relief and every symbol-contrast check holds. Display
 * only: the worker and the engine never read it.
 */

export const IMAGERY_FORMAT = 'skein-imagery-v1';
/** The four tiles, in the header's order and the shader's sampler order: south-west, south-east, north-west, north-east. */
export const QUADS = ['sw', 'se', 'nw', 'ne'] as const;

/** The stretch the build tool measured (the mosaic's 0.5th and 99.5th luma percentiles, 0–255) and the gamma after it. */
export interface ImageryTone {
  lo: number;
  hi: number;
  gamma: number;
}

/** `imagery.json` (`tools/terrain/build_tile.py --imagery`). */
export interface ImageryHeader {
  format: string;
  px: number;
  m_per_px: number;
  /** The drape's south-west corner in the tile's ENU frame, m: the tile's pixel corner, half a cell before sample (0, 0). */
  origin_e: number;
  origin_n: number;
  size_m: number;
  tone: ImageryTone;
  quality: number;
  tiles: { quad: (typeof QUADS)[number]; file: string; qx: number; qy: number; bytes: number; sha256: string }[];
  provenance: { imagery: string; epsg: number; scenes: string[]; acquired: string[]; source: { url: string; params: object[]; fetched: string } };
}

/** A loaded drape: its header and the four tiles as R8 textures, in `QUADS` order. */
export interface Imagery {
  tileUrl: string;
  header: ImageryHeader;
  textures: THREE.Texture[];
}

/** Where luma `v` (0–255) stands between the tone's `lo` and `hi`, raised to its gamma: 0–1. The shader's `imageryTone`. */
export function imageryTone(v: number, t: ImageryTone): number {
  return Math.min(1, Math.max(0, (v - t.lo) / (t.hi - t.lo))) ** t.gamma;
}

/** The quadrant (`QUADS` index) holding ENU (e, n), and the point's texture coordinates in it, v northward; null off the drape. */
export function imageryUv(e: number, n: number, h: Pick<ImageryHeader, 'origin_e' | 'origin_n' | 'size_m'>): { quad: number; u: number; v: number } | null {
  const half = h.size_m / 2;
  const [x, y] = [(e - h.origin_e) / half, (n - h.origin_n) / half];
  if (!(x >= 0 && x <= 2 && y >= 0 && y <= 2)) return null;
  const [qx, qy] = [Math.min(1, Math.floor(x)), Math.min(1, Math.floor(y))];
  return { quad: qy * 2 + qx, u: x - qx, v: y - qy };
}

/** Why `h` is not the drape `tile` expects; null when it is. */
export function imageryProblem(h: ImageryHeader, tile: Pick<TerrainHeader, 'cols' | 'cell_m'>): string | null {
  const side = tile.cols * tile.cell_m;
  if (h.format !== IMAGERY_FORMAT) return `unknown format ${h.format}`;
  if (h.size_m !== side || h.px * h.m_per_px * 2 !== side) return `spans ${h.size_m} m in tiles of ${h.px} px at ${h.m_per_px} m, not the tile's ${side} m`;
  if (h.origin_e !== -tile.cell_m / 2 || h.origin_n !== -tile.cell_m / 2) return `starts at (${h.origin_e}, ${h.origin_n}) m, not the tile's pixel corner`;
  if (h.tiles.map((t) => t.quad).join() !== QUADS.join()) return `tiles ${h.tiles.map((t) => t.quad).join(', ')}, not ${QUADS.join(', ')}`;
  if (!(h.tone.lo < h.tone.hi && h.tone.gamma > 0)) return `a tone of ${JSON.stringify(h.tone)}`;
  return null;
}

type Reply = { ok: boolean; headers: { get(name: string): string | null }; json(): Promise<unknown>; blob(): Promise<Blob> };
type Decode = (b: Blob) => Promise<TexImageSource>;
/** A loaded drape, or why there is none: `none` for a terrain without imagery, `failed` for one that did not load. */
export type ImageryLoad = { imagery: Imagery } | { problem: 'none' | 'failed'; why: string };

/** A JPEG decoded off the main thread, flipped so row 0 is the south (`flipY` does not apply to an `ImageBitmap`). */
const decodeGray: Decode = (b) => createImageBitmap(b, { imageOrientation: 'flipY', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });

/**
 * One gray tile as the terrain samples it: one byte a texel (R8), mipmapped, filtered, never color-managed. The texture keeps
 * its decoded bitmap, so a WebGL context restore can upload it again: about 16 MB a tile as RGBA, 64 MB in all, beside the
 * 22 MB of R8 on the GPU (the release note's limits).
 */
function grayTexture(image: TexImageSource): THREE.Texture {
  const t = new THREE.Texture(image as THREE.Texture['image']);
  t.format = THREE.RedFormat;
  t.colorSpace = THREE.NoColorSpace;
  t.flipY = false;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

/** The drape beside `tileUrl`: its header and four tiles, each fetched once; never throws (Review Focus 1). */
export async function loadImagery(tileUrl: string, tile: Pick<TerrainHeader, 'cols' | 'cell_m'>, fetchFn: (u: string) => Promise<Reply> = (u) => fetch(u), decode: Decode = decodeGray): Promise<ImageryLoad> {
  try {
    const at = new URL('imagery.json', tileUrl).href;
    const r = await fetchFn(at);
    if (!r.ok || isAppPage(r.headers)) return { problem: 'none', why: 'this terrain has no imagery' };
    const header = (await r.json()) as ImageryHeader;
    const refused = imageryProblem(header, tile);
    if (refused) return { problem: 'failed', why: refused };
    const images: TexImageSource[] = [];
    for (const t of header.tiles) {
      const f = await fetchFn(new URL(t.file, at).href);
      if (!f.ok || isAppPage(f.headers)) return { problem: 'failed', why: `${t.file} not loaded` };
      images.push(await decode(await f.blob()));
    }
    return { imagery: { tileUrl, header, textures: images.map(grayTexture) } };
  } catch (e) {
    return { problem: 'failed', why: e instanceof Error ? e.message : String(e) };
  }
}

/** The loader the store calls; tests put a stand-in here. */
export const imageryLoader = { load: (tileUrl: string, tile: Pick<TerrainHeader, 'cols' | 'cell_m'>): Promise<ImageryLoad> => loadImagery(tileUrl, tile) };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** The acquisition days as the Layers caption prints them: `12 June 2022`, or a range within one year. */
export function acquiredText(days: readonly string[]): string {
  const d = days.map((s) => s.split('-').map(Number));
  const word = ([y, m, day]: number[], year: boolean) => `${day} ${MONTHS[m - 1]}${year ? ` ${y}` : ''}`;
  return d.length === 1 ? word(d[0], true) : `${word(d[0], false)} to ${word(d[d.length - 1], true)}`;
}

/** The Basemap row's caption (design §4.11): what Imagery is, before it is fetched. */
export const IMAGERY_CAPTION = 'Imagery: USDA NAIP, gray at 2.5 m; loads the first time it is shown';

/** The Basemap row's caption now: its date once loaded (the load clause gone), else what the load is doing (E4). */
export function imageryCaption(imagery: Imagery | null, state: 'idle' | 'loading' | 'failed'): string {
  if (imagery) return `Imagery: USDA NAIP, ${acquiredText(imagery.header.provenance.acquired)}, gray at 2.5 m`;
  if (state === 'loading') return `${IMAGERY_CAPTION} · loading…`;
  return state === 'failed' ? `${IMAGERY_CAPTION} · could not be loaded` : IMAGERY_CAPTION;
}

/**
 * The drape in the terrain's shader (E1): the four tiles sampled each at its own coordinates, so the mipmap chosen is the
 * ground's own on both sides of a seam, and the quadrant's weight picks one; then the tone. Rows run north, the tiles
 * having been flipped on decode.
 */
export const IMAGERY_GLSL = /* glsl */ `
  uniform sampler2D uImagery[4];
  uniform float uImageryOn;
  uniform vec3 uTone;
  uniform vec2 uImageryOrigin;
  uniform float uImageryHalf;
  float imageryTone(float v) {
    return pow(clamp((v * 255.0 - uTone.x) / (uTone.y - uTone.x), 0.0, 1.0), uTone.z);
  }
  float imageryShade(vec2 g) {
    vec2 q = (g - uImageryOrigin) / uImageryHalf;
    vec2 c = clamp(floor(q), 0.0, 1.0);
    float l = texture2D(uImagery[0], clamp(q, 0.0, 1.0)).r * (1.0 - c.x) * (1.0 - c.y)
      + texture2D(uImagery[1], clamp(q - vec2(1.0, 0.0), 0.0, 1.0)).r * c.x * (1.0 - c.y)
      + texture2D(uImagery[2], clamp(q - vec2(0.0, 1.0), 0.0, 1.0)).r * (1.0 - c.x) * c.y
      + texture2D(uImagery[3], clamp(q - vec2(1.0, 1.0), 0.0, 1.0)).r * c.x * c.y;
    return imageryTone(l);
  }
`;
```
`LayersPanel` shows the basemap row's caption as `imageryCaption(imagery, imageryState)`.

- [ ] **Step 3: The shader, the store, the layer and the panel**

`terrainMaterial.ts`: `terrainMaterial` imports `IMAGERY_GLSL`; its uniforms gain
`uImagery: { value: [null, null, null, null] as (THREE.Texture | null)[] }`, `uImageryOn: { value: 0 }`,
`uTone: { value: new THREE.Vector3(0, 255, 1) }`, `uImageryOrigin: { value: new THREE.Vector2(0, 0) }`,
`uImageryHalf: { value: 1 }`; the fragment shader includes `${IMAGERY_GLSL}` after `${CELL_UV_GLSL}`, and its first line
becomes
`float shade = uImageryOn > 0.5 ? imageryShade(vGround) : clamp(dot(normalize(vNormal), uLight), 0.0, 1.0);`
(the line after, `vec3 color = mix(uBase, uLit, shade);`, is unchanged). The function's comment gains: "With the Imagery
basemap the shade is the drape's luma through its tone (`IMAGERY_GLSL`), in the same range: relief through light, never
hue." `contextMaterial` is unchanged (F13).

`store.ts`: `export type Basemap = 'relief' | 'imagery';` and in `SkeinState`:
```ts
  /** The basemap (design §4.4, §4.11): Relief, or the Imagery drape (`B`). Drawn: the terrain draws a frame on a switch. */
  basemap: Basemap;
  /** The loaded drape, once the first switch fetched it (E5); kept for the session's tile. Drawn: its arrival draws. */
  imagery: Imagery | null;
  /** The drape's load (quiet): the Layers row's words. `failed` lets the next switch try again. */
  imageryState: 'idle' | 'loading' | 'failed';
  /** Each basemap's last contours choice (quiet): on in Relief, off in Imagery by default (E6). */
  contourMemory: Readonly<Record<Basemap, boolean>>;
  setBasemap(b: Basemap): void;
```
with
```ts
/** The basemap the map shows: Imagery only once its drape is loaded (E6). */
export const shownBasemap = (s: Pick<SkeinState, 'basemap' | 'imagery'>): Basemap => (s.basemap === 'imagery' && s.imagery !== null ? 'imagery' : 'relief');

/** `next`'s contours, for the basemap it shows, the last shown one's choice remembered (E6); unchanged when the map shows the same. */
function contoursFor(prev: SkeinState, next: Pick<SkeinState, 'basemap' | 'imagery'>): Pick<SkeinState, 'layers' | 'contourMemory'> {
  const [from, to] = [shownBasemap(prev), shownBasemap(next)];
  if (from === to) return { layers: prev.layers, contourMemory: prev.contourMemory };
  const contourMemory = { ...prev.contourMemory, [from]: prev.layers.contours };
  return { contourMemory, layers: { ...prev.layers, contours: contourMemory[to] } };
}
```
and the action:
```ts
  setBasemap: (to) => {
    const s = get();
    if (!s.session || to === s.basemap) return;
    set({ basemap: to, ...contoursFor(s, { basemap: to, imagery: s.imagery }) });
    if (to !== 'imagery' || s.imagery !== null || s.imageryState === 'loading') return;
    const session = s.session;
    set({ imageryState: 'loading' });
    void imageryLoader.load(session.terrain.url, session.terrain.header).then((r) => {
      // A new session came while it loaded: the drape is the old tile's, and the new session's own switch loads its own.
      if (get().session !== session) return;
      const now = get();
      if ('imagery' in r) {
        // The contours switch with the map, in the update that lands the drape (E6).
        set({ imagery: r.imagery, imageryState: 'idle', ...contoursFor(now, { basemap: now.basemap, imagery: r.imagery }) });
        return;
      }
      set({ imageryState: 'failed', basemap: 'relief', ...contoursFor(now, { basemap: 'relief', imagery: now.imagery }) });
      now.showToast(r.problem === 'none' ? 'This terrain has no imagery: the map stays on Relief' : 'Imagery could not be loaded: the map stays on Relief');
      console.warn(`imagery not loaded: ${r.why}`);
    });
  },
```
The initial state: `basemap: 'relief'`, `imagery: null`, `imageryState: 'idle'`, `contourMemory: { relief: true, imagery: false }`.
`setSession` resets `basemap`, `imageryState` and `contourMemory` to those values, keeps `imagery` only when its `tileUrl`
is the new session's `terrain.url` (disposing the old textures otherwise), and its `layers` reset (SYNC C2) gives
`contours: true`.

`Terrain.tsx`: reads `basemap` and `imagery` from the store and, in an effect on `[basemap, imagery, material]`, sets
`uImagery` to the drape's textures, `uTone` to `(lo, hi, gamma)`, `uImageryOrigin` to `(origin_e, origin_n)`,
`uImageryHalf` to `size_m / 2`, and `uImageryOn` to `basemap === 'imagery' && imagery !== null ? 1 : 0`, then
`invalidate()`. Its frame loop, beside `sceneStats.contourAlpha` (`:91–92`), sets `sceneStats.imageryOn` from
`uImageryOn` (`sceneStats.ts` gains it, its comment beside the other Layers counters). It writes nothing to the store. On
unmount, nothing is disposed here: the store owns the textures and `setSession` disposes a replaced drape.

`layers.ts` (SYNC C2): `LayerRow.toggle` becomes `LayerToggle | 'footprint' | 'basemap' | null`; `SOURCES` becomes
`'Elevation USGS 3DEP · Imagery USDA NAIP 2022 · Roads US Census TIGER/Line'` (its comment "M1.5d adds the imagery's"
reads "design §4.11's line"); the Basemap group's rows open with
`{ id: 'basemap', label: 'Relief or Imagery (B)', caption: IMAGERY_CAPTION, swatch: { kind: 'ground', color: COLORS.terrainLit }, toggle: 'basemap' }`
(the landed `Swatch`'s ground is `{ kind: 'ground'; color }`, M1.5c Task 13 review m-2; a literal field such as
`luminance: 1` fails `layers.test.ts:129–131`'s source scan);
the contours row's caption becomes `'every 50 m; on in Relief, off in Imagery'`.
`LayersPanel.tsx`: for `toggle === 'basemap'`, a two-button control in the `.segmented` style (`Relief`, `Imagery`, each
`aria-pressed`, the pair a `role="group"` labeled `Basemap`), whose presses call `setBasemap`, rendered where
`RowToggle` would be; the row's caption is `imageryCaption(imagery, imageryState)`. `app.css`: the control fits the 272 px slot (Review Focus 6).
`keys.ts`: `{ key: 'b', label: 'Relief or Imagery', run: () => s.setBasemap(s.basemap === 'relief' ? 'imagery' : 'relief') }`
after `L`'s; `KEY_PLAN` drops `b`.

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 4: The smoke tests**

Extend **the context ring loads once, after the first frame; …** (its title gains `; Imagery: nothing fetched at load,
B fetches the header and four tiles once and draws them, contours off; a failed tile keeps Relief and says so, and the next
B loads it (design §4.4 F14; Review Focus 1)`). Before its first `goto`, route the north-east tile to fail once:
```ts
  let failNe = true;
  await page.route('**/imagery-ne.jpg', (route) => (failNe ? ((failNe = false), route.fulfill({ status: 404, body: '' })) : route.continue()));
```
After its ring checks, pause, then:
```ts
  // Imagery (design §4.4 F14; notes §6): fetched on the first switch only.
  const drapeRequests = () => page.evaluate(() => performance.getEntriesByType('resource').filter((e) => /\/imagery(-(sw|se|nw|ne)\.jpg|\.json)$/.test(new URL(e.name).pathname)).length);
  expect(await drapeRequests()).toBe(0);
  await page.keyboard.press('b');
  await expect(page.getByText('Imagery could not be loaded: the map stays on Relief')).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => [window.__skeinStore.getState().basemap, window.__skeinSceneStats.imageryOn])).toEqual(['relief', 0]);
  const ground = await stageCrop(page);
  await page.keyboard.press('b');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().imagery !== null), { timeout: 20_000 }).toBe(true);
  await framesSettled(page);
  expect(await page.evaluate(() => { const s = window.__skeinStore.getState(); return [s.basemap, s.layers.contours, window.__skeinSceneStats.imageryOn]; })).toEqual(['imagery', false, 1]);
  expect(await stageCrop(page)).not.toEqual(ground);
  const fetched = await drapeRequests();
  await page.keyboard.press('b');
  await page.keyboard.press('b');
  expect(await drapeRequests()).toBe(fetched);
```
where `stageCrop(page)` is a helper beside the test: a 64 × 64 px screenshot clip at the visible stage's centre, decoded
with `decodePng` (`e2e/png.ts`), its mean luminance rounded to 0.1. `smoke.spec.ts` has no `Win` type: it types
`window.__skeinStore` through its global `TestStore` (`:34–134`, `declare global` at `:212`), which already holds `layers`
(M1.5c Task 13) and gains `basemap`, `imagery: object | null` and `setBasemap(b: 'relief' | 'imagery'): void`; its
`TestSceneStats` (`:197–210`) gains `imageryOn`. Run it three times; its timeout comment is re-timed.

Extend **paused and still, the canvas draws nothing, …**: after its existing windows, press `b`, wait for `imagery`, pause,
and run one more still window, which draws at most the labels' owed frame (its title gains `, Imagery on`).

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/scene/imagery.ts web/src/scene/imagery.test.ts web/src/scene/terrainMaterial.ts web/src/scene/Terrain.tsx web/src/scene/sceneStats.ts web/src/scene/pace.ts web/src/scene/pace.test.ts web/src/state/store.ts web/src/state/store.test.ts web/src/ui/keys.ts web/src/ui/keys.test.ts web/src/ui/layers.ts web/src/ui/layers.test.ts web/src/ui/LayersPanel.tsx web/src/ui/app.css web/src/readability.test.ts web/e2e/smoke.spec.ts
git commit -m "feat(web): the Imagery basemap: B fetches the gray NAIP drape once and the terrain draws it through its tone inside Relief's range, under every symbol; contours remembered per basemap; a failed or missing drape keeps Relief and says so; the Layers Basemap row and the full sources line"
```
The report gives the bundle delta.

---

### Task 4: The MGRS grid on the map, labeled by the solver

Design §4.4 (F16: "an optional MGRS 1 km grid, off by default"), §4.11 (the Layers row), 1472H §5.17.21.1.15–.17 (grids
unobtrusive and suppressible), OD41's D3, E7. Review Focus 3.

**Files:**
- Create: `web/src/scene/{grid.ts,grid.test.ts,Grid.tsx}`.
- Modify: `web/src/scene/{Scene.tsx,lineWidths.ts,palette.ts,sceneStats.ts}`, `web/src/ui/{labels.ts,labelKeys.ts,LabelLayer.tsx,
  LabelLayer.test.ts,layerToggles.ts,layers.ts,layers.test.ts,LayersPanel.tsx}`, `web/src/fontCoverage.test.ts` (the Mono
  count), `web/src/readability.test.ts`, `web/e2e/smoke.spec.ts`.

**Interfaces:**
- Consumes: `utmFrameOf`, `UtmFrame` (`ui/mgrs.ts`); `heightAt` (`scene/coords.ts`); `LIFT_M` (`scene/boundaryLines.ts`);
  `staticWideLines`, `followView`, `showWideLines`, `disposeWideLines`, `WideLineStyle` (`scene/wideLines.ts`), and the
  segment form `boundarySegments` hands `staticWideLines`; `premixed` (`scene/palette.ts`); `view.mpp`, `view.camera`;
  `stageBounds`, `StageRect` (`ui/layout.ts`); `add`, `LabelState` and `addBoundaryLabel`'s pattern (`ui/LabelLayer.tsx`);
  `PRIORITY`, `KEY`, `KEY_SPAN`; SYNC C2's landed `LayerToggle` and `LAYER_DEFAULTS` (`ui/layerToggles.ts`), `layers`,
  `toggleOff(toggle: LayerToggle | 'footprint', lens: Lens): boolean` (`layers.ts:87`), the legend's `line(style)` swatch
  helper (`layers.ts:81`), `FOOTPRINT_OFF`, `RowToggle` (`LayersPanel.tsx:47–66`) and `showName`; `sceneStats` and the
  three-lenses smoke test's toggle loop (`smoke.spec.ts:1282–1299`); `fontCoverage.test.ts`'s per-file Mono counts
  (`:260–295`, `'ui/labels.ts': 9` at `:290`).
- Produces: `GRID_FINE_MPP` (100 / 64), `GRID_SAMPLE_M` (50), `GridLine { utm, at }`, `gridStep(mpp)`,
  `gridLines(tile, frame, step)`, `gridFigure(utm, step)`, `gridLabelAnchor(ax, ay, bx, by, rect, inset, from, out)`,
  `gridSegments(tile, heights, lines)`, `GRID_STYLE`; `GRID_ALPHA` (0.45, `palette.ts`); `LINE_PX.grid` (1.5);
  `PRIORITY.grid` (−3); `KEY.grid` (`11 * KEY_SPAN`; 9 and 10 are M2a's `group` and `droneGhost`); `addGridLabels`;
  `LayerToggle` gains `'grid'` (`LAYER_DEFAULTS.grid` false); `toggleOff(toggle, lens, hasGrid = true)`; `GRID_OFF` (the
  reason, `layers.ts`); the Layers row `grid`; `sceneStats.gridSegments` (the grid segments drawn in the latest frame).

**Key mutants:** the tier test `<=` turned `<` (the 1.5625 boundary moves); the figures' modulus swapped (100 ↔ 1000); a
line on the tile's far edge dropped; a label anchored where its line leaves the stage, not where it enters; `PRIORITY.grid`
above the boundary's; the grid drawn in 3D; the grid on by default; `followView` left out (lines dip under ridges on a
tilted map); grid labels dimmed by the selection; `GRID_ALPHA` raised past the roads; `KEY.grid` at 9 (M2a's `group`:
`LabelLayer.test.ts`'s unique-starts test fails at the merge); the grid's checkbox live on a terrain with no UTM frame.

- [ ] **Step 1: Write the failing tests**

Create `web/src/scene/grid.test.ts`:
```ts
import { expect, test } from 'vitest';
import { GRID_FINE_MPP, gridFigure, gridLabelAnchor, gridLines, gridStep } from './grid';

const VALLEY = { cols: 1024, rows: 1024, cell_m: 10 };
const FRAME = { epsg: 32611, origin_easting: 717195, origin_northing: 4029385 };
const STAGE = { left: 272, top: 0, right: 1280, bottom: 744 };

test('the grid steps by 1 km, and by 100 m once 100 m spans 64 px (D3)', () => {
  expect(GRID_FINE_MPP).toBe(100 / 64);
  expect([13.8, 1.6, 1.5625, 1.5, 0.5].map(gridStep)).toEqual([1000, 1000, 100, 100, 100]);
});

test('lines stand on whole UTM kilometers inside the exercise area, as ENU offsets from the tile origin (notes §5)', () => {
  const km = gridLines(VALLEY, FRAME, 1000);
  expect(km.e.map((l) => l.utm)).toEqual([718000, 719000, 720000, 721000, 722000, 723000, 724000, 725000, 726000, 727000]);
  expect(km.n.map((l) => l.utm)).toEqual([4030000, 4031000, 4032000, 4033000, 4034000, 4035000, 4036000, 4037000, 4038000, 4039000]);
  expect([km.e[0].at, km.n[0].at]).toEqual([805, 615]);
  const fine = gridLines(VALLEY, FRAME, 100);
  expect([fine.e.length, fine.n.length, fine.e[0].utm, fine.e.at(-1)!.utm, fine.n.at(-1)!.utm]).toEqual([103, 103, 717200, 727400, 4039600]);
});

test("a line's label is its MGRS figure within the square: two digits at 1 km, three at 100 m", () => {
  expect([gridFigure(718000, 1000), gridFigure(4034000, 1000), gridFigure(4030000, 1000), gridFigure(722300, 100), gridFigure(4039600, 100), gridFigure(700000, 1000)]).toEqual(['18', '34', '30', '223', '396', '00']);
});

test("a label stands where its line enters the visible stage, from the top for an easting and from the left for a northing, inset along the line; none for a line that misses the stage (E7; Review Focus 3)", () => {
  const out = { x: 0, y: 0 };
  expect(gridLabelAnchor(600, 900, 600, -100, STAGE, 12, 'top', out)).toBe(true);
  expect(out).toEqual({ x: 600, y: 12 });
  expect(gridLabelAnchor(100, 400, 1500, 400, STAGE, 12, 'left', out)).toBe(true);
  expect(out).toEqual({ x: 284, y: 400 });
  // A turned map: the line runs diagonally; the end with the smaller y is where it enters from the top.
  expect(gridLabelAnchor(272 + 744, 744, 272, 0, STAGE, 0, 'top', out)).toBe(true);
  expect(out).toEqual({ x: 272, y: 0 });
  expect(gridLabelAnchor(100, -50, 100, 900, STAGE, 12, 'top', out)).toBe(false);
  // A line that only grazes a corner leaves no room for its label.
  expect(gridLabelAnchor(1270, -10, 1290, 10, STAGE, 12, 'top', out)).toBe(false);
});
```
`LabelLayer.test.ts`:
```ts
test("grid labels rank below everything, the boundary's label included, so they hide first; they read in Plex Mono and never dim (D3)", () => {
  expect(PRIORITY.grid).toBeLessThan(PRIORITY.boundary);
  expect(Math.min(...Object.values(PRIORITY))).toBe(PRIORITY.grid);
  expect(gridLabelText('22')).toEqual({ line1: '22', line2: '', tone: 'plain', priority: PRIORITY.grid, mono: true });
});
```
`LabelLayer.test.ts`'s unique-starts test (`:161–167`) covers `KEY.grid` at `11 * KEY_SPAN` with no change; its comment
names 9 and 10 as M2a's. `fontCoverage.test.ts`: `'ui/labels.ts': 9` becomes 10 (the grid's figures), its comment saying so,
and the grid figures' characters join the Mono texts it checks (digits only: covered).
`layers.test.ts`: the toggled rows gain `'grid'`, `LAYER_DEFAULTS.grid` is `false`, and the grid's toggle is off where the
terrain has no grid: `expect([toggleOff('grid', 'picture'), toggleOff('grid', 'picture', false), toggleOff('footprint', 'view')]).toEqual([false, true, true]);`.
`expect([LAYER_DEFAULTS.grid, rows('picture').get('grid')!.toggle, rows('picture').get('grid')!.caption]).toEqual([false, 'grid', 'on the map; 1 km, 100 m when close']);`.
And, by the landed tests (SYNC C2): "an honest legend"'s `want` (`:47–91`) gains `grid: line(GRID_STYLE)`; "each swatch
follows its constant"'s `styles` (`:95–105`) gains `['grid', GRID_STYLE]`; the C13 test's `every((on) => on)` (`:164`)
becomes every default on but the grid's (`Object.entries(LAYER_DEFAULTS).filter(([, on]) => !on).map(([k]) => k)` is
`['grid']`, D3: off by default); "each toggled layer reads its own toggle in its frame loop" (`:268–281`) gains
`['Grid.tsx', 'grid']`; and the glossary's formatter test (`:231–244`) checks the new entry against the view's own
formatter: `expect(`${gridFigure(722_000, 1000)} · ${gridFigure(722_300, 100)}`).toBe('22 · 223')`.
`readability.test.ts`, the test **the map layers climb in contrast against the lit terrain** gains the grid between the
contours and the roads (its title gains `contour < grid < road`):
```ts
    const grid = on(parseHex(GRID_STYLE.color));
    expect([contour < grid, grid < road, grid >= 1.5]).toEqual([true, true, true]);
```
Run: `cd web && npm test -- grid LabelLayer layers readability`
Expected: FAIL (the module is missing).

- [ ] **Step 2: Implement `scene/grid.ts`**

```ts
import type { TerrainHeader } from '../transport/types';
import type { StageRect } from '../ui/layout';
import type { UtmFrame } from '../ui/mgrs';
import { LIFT_M } from './boundaryLines';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { GRID_ALPHA, premixed } from './palette';
import type { WideLineStyle } from './wideLines';

/*
 * The MGRS grid (design §4.4 F16; D3; E7): zone 11's kilometer lines over the exercise area. ENU is the UTM grid less the
 * tile's origin (notes §5), so every line is a straight line in the map's frame and no projection is needed. 1 km, and
 * 100 m once 100 m spans 64 px; on the tactical map only; draped and drawn in paint order there (`followView`), so a tilt
 * keeps it on the ground; unobtrusive (1472H §5.17.21.1.15): between the contours and the roads in contrast. Off by
 * default; its labels are MGRS figures the label solver places at the lowest priority.
 */

/** Closer than this, m per px, the grid steps by 100 m: where 100 m spans 64 px. */
export const GRID_FINE_MPP = 100 / 64;
/** A line is draped at this spacing, m: fine enough for the map's 30° tilt over Valley of Fire's relief. */
export const GRID_SAMPLE_M = 50;

/** The grid's line: the contour ink premixed over lit terrain at `GRID_ALPHA`, above the contours and below the roads. */
export const GRID_STYLE: WideLineStyle = { color: premixed('contour', GRID_ALPHA, 'terrainLit'), widthPx: LINE_PX.grid, opacity: 1, renderOrder: 2, depthTest: true };

/** One grid line: its UTM easting or northing, m, and where that stands in the tile's ENU frame. */
export interface GridLine {
  utm: number;
  at: number;
}

/** The grid's step at `mpp` m per px. */
export function gridStep(mpp: number): 100 | 1000 {
  return mpp <= GRID_FINE_MPP ? 100 : 1000;
}

/** The lines every `step` m inside the tile's samples, eastings (`e`) and northings (`n`). */
export function gridLines(tile: Pick<TerrainHeader, 'cols' | 'rows' | 'cell_m'>, frame: UtmFrame, step: number): { e: GridLine[]; n: GridLine[] } {
  const along = (origin: number, extent: number): GridLine[] => {
    const out: GridLine[] = [];
    for (let utm = Math.ceil(origin / step) * step; utm <= origin + extent; utm += step) out.push({ utm, at: utm - origin });
    return out;
  };
  return { e: along(frame.origin_easting, (tile.cols - 1) * tile.cell_m), n: along(frame.origin_northing, (tile.rows - 1) * tile.cell_m) };
}

/** A line's label: its figure within the 100 km square, two digits at 1 km (`22`), three at 100 m (`223`), as a map's margin prints them. */
export function gridFigure(utm: number, step: number): string {
  return step >= 1000 ? String(Math.floor(utm / 1000) % 100).padStart(2, '0') : String(Math.floor(utm / 100) % 1000).padStart(3, '0');
}

/**
 * Where a line's label stands: the line from (ax, ay) to (bx, by), px, clipped to the visible stage `r`, at its end nearer
 * the top (`from` `top`, an easting) or the left (a northing), moved `inset` px along it into the stage. Writes `out` and
 * returns true; false when the line misses the stage or crosses less than two insets of it. Allocates nothing.
 */
export function gridLabelAnchor(ax: number, ay: number, bx: number, by: number, r: StageRect, inset: number, from: 'top' | 'left', out: { x: number; y: number }): boolean {
  const [dx, dy] = [bx - ax, by - ay];
  let [t0, t1] = [0, 1];
  // Liang–Barsky, as the terrain tool's `clip_segment`: the four edges in turn, as numbers, not arrays.
  const edge = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    return t0 <= t1;
  };
  if (!edge(-dx, ax - r.left) || !edge(dx, r.right - ax) || !edge(-dy, ay - r.top) || !edge(dy, r.bottom - ay)) return false;
  const [x0, y0, x1, y1] = [ax + t0 * dx, ay + t0 * dy, ax + t1 * dx, ay + t1 * dy];
  const firstIs0 = from === 'top' ? y0 <= y1 : x0 <= x1;
  const [fx, fy, ox, oy] = firstIs0 ? [x0, y0, x1, y1] : [x1, y1, x0, y0];
  const len = Math.hypot(ox - fx, oy - fy);
  if (len < 2 * inset || len === 0) return false;
  out.x = fx + ((ox - fx) / len) * inset;
  out.y = fy + ((oy - fy) / len) * inset;
  return true;
}
```
(The `[t0, t1]` destructuring and the closure run per call; `addGridLabels` calls it once per visible line each frame,
about twenty, so the closure is hoisted to module scope with `t0`/`t1` in a module-level scratch if the review's
allocation probe flags it. The anchor's tests stand either way.)

`gridSegments(tile, heights, lines)`: each line from the tile's one edge to the other, sampled every `GRID_SAMPLE_M` m
(and at both ends), at `heightAt(tile, heights, e, n) + LIFT_M`, three.js axes, in the segment form `boundarySegments`
hands `staticWideLines`. `palette.ts`: `export const GRID_ALPHA = 0.45;` with "The MGRS grid's ink over lit terrain:
1.67:1, above the contours and below the roads (D3; `readability.test.ts`)." `lineWidths.ts`: `/** The MGRS grid (design
§4.4 F16): a road's weight, quieter in ink. */ grid: 1.5,`.

- [ ] **Step 3: The layer, the labels and the toggle**

Create `web/src/scene/Grid.tsx`:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type * as THREE from 'three';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { utmFrameOf } from '../ui/mgrs';
import { view } from './CameraRig';
import { GRID_STYLE, gridLines, gridSegments, gridStep } from './grid';
import { type WideLines, disposeWideLines, followView, showWideLines, staticWideLines } from './wideLines';

/**
 * The MGRS grid (design §4.4 F16; E7), when the Layers panel turns it on: the step `gridStep` gives for the view's scale,
 * on the tactical map only, drawn in paint order there (`followView`). Each step's lines are built the first time they are
 * shown and kept for the session; a hidden step draws nothing. Reads the store; writes nothing.
 */
export function Grid({ session }: { session: SessionInfo }) {
  const on = useStore((s) => s.layers.grid);
  const frame = useMemo(() => utmFrameOf(session.terrain.header), [session]);
  const group = useRef<THREE.Group>(null);
  const built = useRef<Map<number, WideLines>>(new Map());
  useEffect(() => {
    const steps = built.current;
    return () => {
      for (const w of steps.values()) {
        w.line.removeFromParent();
        disposeWideLines(w);
      }
      steps.clear();
    };
  }, [session]);
  useFrame((state) => {
    const map = (state.camera as THREE.OrthographicCamera).isOrthographicCamera === true;
    const step = gridStep(view.mpp);
    if (on && map && frame && group.current && !built.current.has(step)) {
      const { header, heights } = session.terrain;
      const w = staticWideLines(gridSegments(header, heights, gridLines(header, frame, step)), GRID_STYLE);
      built.current.set(step, w);
      group.current.add(w.line);
    }
    let drawn = 0;
    for (const [s, w] of built.current) {
      w.line.visible = on && map && s === step;
      if (!w.line.visible) continue;
      followView(w, state.camera);
      showWideLines(w, w.capacity, state.size.width, state.size.height);
      drawn = w.geometry.instanceCount;
    }
    // What the grid handed the GPU this frame (M1.5c Task 13 review I-1): 0 while hidden, in 3D or toggled off.
    sceneStats.gridSegments = drawn;
  });
  return <group ref={group} />;
}
```
(It imports `sceneStats` from `./sceneStats`, which gains `gridSegments: 0` and its line in the Layers counters' comment.)
`Scene.tsx` mounts `<Grid session={session} />` beside `<Roads />` (the grid draws with the roads, `renderOrder` 2, after
the terrain and before the areas). A tile with no UTM frame (a synthetic test world) draws no grid: `layers.ts`'s
`toggleOff(toggle, lens, hasGrid = true)` returns true for `'grid'` when `!hasGrid`, and `LayersPanel`'s `RowToggle` passes
`utmFrameOf(session.terrain.header) !== null`, so the checkbox is `aria-disabled`, keeps the focus, and a press changes
nothing (its `onChange` checks `toggleOff` for every toggle, not the footprint's alone, `LayersPanel.tsx:59–63`). The
footprint's pattern as M1.5c Task 13's fix round left it (review m-5): the reason is on screen, as the row's caption, and
is the checkbox's `aria-describedby` and its `title`. So `layers.ts` exports `GRID_OFF` ("No grid on this terrain: it has
no UTM frame"); `RowToggle` takes its reason by toggle (`FOOTPRINT_OFF` or `GRID_OFF`; today its `title` is
`FOOTPRINT_OFF` alone, `:58`); and since `LayersContext` is unchanged (S8), `LayersPanel` shows `GRID_OFF` as the grid
row's caption where the terrain has no UTM frame.

`labels.ts`: `PRIORITY` gains, after `boundary`, `/** The MGRS grid's figures (D3): below the boundary's label, so they hide first, never dimmed. */ grid: -3,`
and `export const gridLabelText = (figure: string): LabelText => ({ line1: figure, line2: '', tone: 'plain', priority: PRIORITY.grid, mono: true });`
(the object form the boundary's label uses, with the `mono` flag the labels carry). `labelKeys.ts`: `KEY.grid` =
`11 * KEY_SPAN`, its comment "9 and 10 are M2a's (`group`, `droneGhost`)". `LabelLayer.tsx`: `addGridLabels(st, grid, camera, width, height)` after `addBoundaryLabel`, called only
when `layers.grid` is on and the camera is the map's: for each line of the current step, the two ends (precomputed per step
in three.js axes at their ground heights) projected with `st.v`, then `gridLabelAnchor(…, stageBounds, 12, 'top' | 'left',
scratch)`, then `add(st, KEY.grid + k, text, PRIORITY.grid, x, y, x, y, x, y, -1)` as the boundary's label is added; texts
from `gridLabelText`, made once per step. The grid's labels never dim (the boundary's rule: map structure).
`layerToggles.ts` (import-free, as M1.5c Task 13 left it): `LayerToggle` gains `'grid'`, `LAYER_DEFAULTS.grid` `false`, and
its comment's "what each shows at a session's start: all of it" becomes "all of it but the MGRS grid, off by default
(D3)". `layers.ts`: the Basemap group gains, after the context row,
`{ id: 'grid', label: 'MGRS grid', caption: 'on the map; 1 km, 100 m when close', swatch: line(GRID_STYLE), toggle: 'grid' }`
(the legend's own helper, `:81`: a swatch written as `opacity: 1` fails the source scan, `layers.test.ts:129–131`).
`GLOSSARY` (SYNC C2) gains `['22 · 223', 'MGRS grid figures: kilometers (two digits) or hundreds of meters (three) east or north within the 100 km square QA']`,
and its test's list gains the term.

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 4: The smoke tests**

Extend **the cursor readout: MGRS to 10 m …** (its title gains `; the MGRS grid: off by default, on from Layers, its
figures the readout's own kilometers, 100 m lines when close (D3)`): with the run paused at its tick, check
`layers.grid` is false and no `.label` reads a grid figure; open Layers (`l`), check `Show MGRS grid` (`showName`'s form); wait for still frames
(`framesSettled`); read the visible grid labels (the label layer's `data-key` in `KEY.grid`'s span) and expect between 6
and 30 at the fit, each two digits; hover the cursor onto the stage centre and expect the readout's easting digits
(`11S QA 22…`) to begin with one of the visible easting figures or the next lower one; `labelsOutside(page)` is empty and the
label overlap count 0; zoom in with the wheel until `view.mpp` ≤ 1.5625 and expect three-digit figures. Run it three times;
its timeout comment is re-timed.
Extend **paused and still, …**: with the grid on, one more still window draws at most the labels' owed frame.
Extend **the three lenses: …** (`:1171`): its toggle loop (`:1282–1299`) proves the grid's checkbox as it proves the six
(M1.5c Task 13 review I-1), in reverse since the grid starts off: `Show MGRS grid` checked → `sceneStats.gridSegments`
> 0 and `layers.grid` true → unchecked → 0. `TestStore.layers` (`:110`) gains `'grid'`, and `TestSceneStats` gains
`gridSegments`. Its timeout is re-timed.

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/scene/grid.ts web/src/scene/grid.test.ts web/src/scene/Grid.tsx web/src/scene/Scene.tsx web/src/scene/lineWidths.ts web/src/scene/palette.ts web/src/scene/sceneStats.ts web/src/ui/labels.ts web/src/ui/labelKeys.ts web/src/ui/LabelLayer.tsx web/src/ui/LabelLayer.test.ts web/src/ui/layerToggles.ts web/src/ui/layers.ts web/src/ui/layers.test.ts web/src/ui/LayersPanel.tsx web/src/fontCoverage.test.ts web/src/readability.test.ts web/e2e/smoke.spec.ts
git commit -m "feat(web): the MGRS grid: zone 11's kilometer lines on the map, 100 m when close, draped and drawn in paint order, between the contours and the roads in contrast; MGRS figures the label solver places last; off by default, a Layers row"
```
The report gives the bundle delta.

---

### Task 5: Imagery and the grid under the readability suite, their captures and axe; the MIL-STD-1472H block

Notes §9 items 5–7 ("reference scenes … in Imagery"; axe in Imagery), design §4.4 ("every symbol-contrast check holds"),
design §8's captures; and M1.5c's carry, a measured MIL-STD-1472H conformance table, reported in the readability suite and
the study note, saying where Skein falls short. Test-only but for `ui/hfe.ts`, a pure module only the tests import.
Review Focus 3 and 6.

**Files:**
- Create: `web/src/ui/{hfe.ts,hfe.test.ts}`.
- Modify: `web/e2e/readability.spec.ts`, `web/e2e/capture-m1-5.spec.ts`, `web/e2e/a11y.spec.ts`,
  `web/src/fontCoverage.test.ts` (the OS/2 pin).

**Interfaces:**
- Consumes: `readability.spec.ts`'s `open`, `seek`, `mpp`, `labelFacts`, `friendlyPixels`, `record`, `SETTLE_MS` (Task 2),
  `ZOOM_3X_WHEEL`, `MIN_FRIENDLY_PX`, `MODES`, `sceneName`, `decodePng`, and `ghostSides`' reading method (`GHOST_READ`
  and `ghostSides`, `:495–572` at `d1c2893`); `symbolGeometry`'s arch (`archPoints`) and `LINE_PX.symbolStroke`,
  `LINE_PX.symbolHalo`; `capture-m1-5.spec.ts`'s `openAt(page, width, height, tick, query = 'seed=1')` (`:87`, its
  `EPOCH` at `:84`) and `still`; `a11y.spec.ts`'s eighteen scenes (M1.5c Task 16, `9bf0592`), its `Scene` form
  (`name`, `floor`, `within?`, `reads?`, `show`, `done?`) and floors; the store's `setBasemap`,
  `toggleLayer`, `imagery`; `contrast`, `luminance`, `parseHex`; `fontCoverage.test.ts`'s WOFF2 reader.
- Produces: `symbolSides(page, spec, limit)` (the drone arch's and the ghost's sides, one reader); the Imagery scenes in
  `results.json` (`imagery: { [viewport]: { summary, scenes } }`); the four `d-*` captures; an axe scene; `hfe.ts`'s
  `charHeightPx`, `visualAngleArcmin`, `pitchMm`, `yuvDifference`, `luvDifference`, `REFERENCE_DISPLAYS`; the
  `results.json` block `mil1472h`.

**Key mutants** (on the shipped code, each must fail a check here): the clamp removed from `imageryTone` (the sides' 3:1
falls where the ground passes lit Relief); `PRIORITY.grid` above the alerts' (`hiddenHigh` > 0); grid labels placed with
no obstacle check (`underChrome` > 0); the halo's alpha lowered; the drape never loaded (the scenes' basemap check);
`hfe.ts`'s descender dropped; Ymax not 1; u′ and v′ swapped; the D65 white replaced.

- [ ] **Step 1: One reader for a symbol's sides, and the Imagery scenes**

`readability.spec.ts`: `ghostSides` generalizes to `symbolSides(page, spec, limit)`, where `spec` names the mark kind, an
optional state bit, the axes to read, and per axis the stroke's, the halo's and the ground's distance from the anchor, px.
The ghost keeps its four axes at 9, 11.25 and 16 (`GHOST_READ`). The drone (friend air, its arch open at the base, so no
downward axis) reads up, left and right: from the arch's semicircle of radius 7 about (C, C − 1.5) and its legs at C ∓ 7
(`archPoints`), the stroke at 8.5 px up and 7 px to each side, the halo one stroke-half and one halo-half further (10.5 and
9), the ground beyond the halo (14 and 12); written from `symbolGeometry`'s constants and `LINE_PX.symbolStroke` and
`symbolHalo`, never as bare numbers, with a comment giving the arithmetic. Everything else stays as `ghostSides` does it:
an isolated mark inside the visible stage, an axis left out where its readings meet a label, the furniture or the stage's
edge, and the page coordinates taken explicitly as `stage.x + mark.x` (the marks are in stage coordinates). The Truth pass's
ghost readings are unchanged (a refactor: its figures equal before and after).

Then the Imagery scenes, one test per viewport, each over three ticks and three camera setups:
```ts
/** The Imagery scenes (notes §9 item 7): the ticks and viewports that bound the reference set, the grid on in each. */
const IMAGERY_TICKS = [600, 3100, 6000];
const IMAGERY_VIEWPORTS = [
  { width: 1366, height: 630 },
  { width: 1366, height: 768 },
  { width: 1600, height: 900 },
];

async function imageryScenes(page: Page, vp: { width: number; height: number }) {
  const scenes: (Scene & { sides: number[] })[] = [];
  for (const tick of IMAGERY_TICKS) {
    await open(page, vp.width, vp.height);
    await page.evaluate(() => {
      const s = (window as unknown as Win).__skeinStore.getState();
      s.setBasemap('imagery');
      if (!s.layers.grid) s.toggleLayer('grid');
    });
    await expect.poll(() => page.evaluate(() => (window as unknown as Win).__skeinStore.getState().imagery !== null), { timeout: 20_000 }).toBe(true);
    await seek(page, tick);
    const framed = await mpp(page);
    for (const mode of MODES) {
      if (mode === 'map-3x') {
        const stage = (await page.getByTestId('stage').boundingBox())!;
        await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
        await page.mouse.wheel(0, ZOOM_3X_WHEEL);
      } else if (mode === '3d') {
        await page.keyboard.press('p');
      }
      await page.waitForTimeout(SETTLE_MS);
      await page.screenshot({ path: join(OUT, `imagery-${tick}-${vp.width}x${vp.height}-${mode}.png`) });
      const facts = await labelFacts(page);
      const scale = await mpp(page);
      const friendly = mode === '3d' ? null : await friendlyPixels(page);
      const sides = mode === '3d' ? [] : (await symbolSides(page, DRONE_SIDES, 8)).readings.map((r) => r.outer);
      scenes.push({ tick, viewport: `${vp.width}x${vp.height}`, mode, mpp: scale, zoom: mode === 'map-3x' ? framed / scale : null, ...facts, friendlyPx: friendly?.pick?.px ?? null, friendlyDrone: friendly?.pick?.drone ?? null, friendlyCovered: friendly?.covered ?? [], sides });
    }
  }
  return scenes;
}

for (const vp of IMAGERY_VIEWPORTS) {
  test(`@readability Imagery and the grid at ${vp.width} × ${vp.height}: labels clear, symbols visible, every drone's edge read off the canvas (notes §9 item 7; design §4.4 F14; D3)`, async ({ page }) => {
    // Nine scenes. Its timeout: the slowest of three loaded runs × 1.6 (the Timeouts constraint), written here when timed.
    test.setTimeout(IMAGERY_TIMEOUT_MS);
    const scenes = await imageryScenes(page, vp);
    const map = scenes.filter((s) => s.mode !== '3d');
    const allSides = map.flatMap((s) => s.sides);
    const summary = {
      scenes: scenes.length,
      overlaps: scenes.reduce((a, s) => a + s.overlaps, 0),
      closePairs: scenes.reduce((a, s) => a + s.closePairs, 0),
      hiddenHigh: scenes.reduce((a, s) => a + s.hiddenHigh, 0),
      outsideOrUnder: scenes.reduce((a, s) => a + s.outside + s.underChrome, 0),
      smallestFontPx: Math.min(...scenes.map((s) => s.minFontPx)),
      fewestFriendlyPx: Math.min(...map.map((s) => s.friendlyPx ?? Infinity)),
      sidesRead: allSides.length,
      leastSide: Math.min(...allSides),
    };
    record({ [`imagery-${vp.width}x${vp.height}`]: { summary, scenes, measuredAt: new Date().toISOString() } });
    console.log(JSON.stringify({ imagery: vp, summary }));
    expect(scenes).toHaveLength(IMAGERY_TICKS.length * MODES.length);
    expect(scenes.filter((s) => s.overlaps + s.closePairs + s.hiddenHigh > 0).map(sceneName)).toEqual([]);
    expect(scenes.filter((s) => s.outside + s.underChrome > 0).map((s) => `${sceneName(s)}: ${s.offStage.join('; ')}`)).toEqual([]);
    expect(summary.smallestFontPx).toBeGreaterThanOrEqual(12);
    expect(map.filter((s) => s.friendlyPx === null || s.friendlyPx < MIN_FRIENDLY_PX).map(sceneName)).toEqual([]);
    expect(summary.sidesRead).toBeGreaterThan(0);
    expect(summary.leastSide).toBeGreaterThanOrEqual(3);
  });
}
```
(`DRONE_SIDES` is the drone's `symbolSides` spec above; `IMAGERY_TIMEOUT_MS` is a named constant beside it, `(est.)` 600,000
until timed. The spec's `Win` type gains `setBasemap`, `toggleLayer`, `imagery` and `layers`.)

**The edge gate's first run is a report:** run the three tests once with the `leastSide` expectation commented out, record
every reading in the report, then restore it. M1.5c measured a ghost's outer side at 5.38–6.00:1 on Relief; a drone's
stroke against its halo is brighter, and the drape's ground is never brighter than lit Relief, so expect 5:1 or more. A
reading under 3:1 is a finding before the gate goes in, never a gate lowered.

SYNC C5b landed (`94882e6`): `open` (`readability.spec.ts:169–175`) already loads `&epoch=2026-09-30T13:59:50Z`, so the
Imagery scenes compare screenshot for screenshot with no change here. SYNC C5c landed too (`16dd10c`): M1.5c's own
`@readability` budgets are re-timed (the reference scenes 2,000 s, the hidden-alerts sweep 1,900 s), so this task times only
the tests it adds.

Run, on a loaded machine and on a quiet one (Task 11's checkpoint reads both):
`cd web && npm run build && READABILITY=1 npx playwright test --grep "@readability Imagery" --workers=1`
Expected: PASS: 27 scenes over three tests; `overlaps`, `closePairs`, `hiddenHigh` and `outsideOrUnder` 0;
`fewestFriendlyPx` ≥ 40 (the Relief scenes read 56 at M1.5c's Task 11); `leastSide` ≥ 3. Each test's timeout is set from
the slowest of three loaded runs × 1.6, and its comment gives both figures.

- [ ] **Step 2: The captures**

`capture-m1-5.spec.ts` gains four tests, each opening with `openAt(page, width, height, tick)` (its `?epoch=`), each
`still` before its shot:
- `@capture d-imagery-1600`: Valley Watch seed 1 at T+05:10 (tick 3100), 1600 × 900, Imagery on (wait for `imagery`);
- `@capture d-imagery-1366`: the same at 1366 × 768;
- `@capture d-imagery-selected`: the same at 1600 × 900, zoomed 3× about the first held track's position, that track
  selected (its card open, its trail and, if stale, its dotted tail showing; focus and context dims the rest);
- `@capture d-grid`: the same tick at 1600 × 900, Relief, the grid on, zoomed 2× about the stage centre (1 km lines and
  their figures).
The spec's `Store` type (`capture-m1-5.spec.ts:20–39`) gains `setBasemap`, `imagery`, `layers` and `toggleLayer`, as
the readability spec's does.
Run: `cd web && CAPTURE=1 npx playwright test --grep "@capture d-" --workers=1`. Open each PNG and check: the drape gray,
under every symbol; labels clear; the figures at the stage's top and left edges.

- [ ] **Step 3: Axe in Imagery**

`a11y.spec.ts` gains a scene after the last, its nineteenth (M1.5c left eighteen): **Imagery, Layers open, the grid on**
(1600 × 900, Valley Watch at tick 3100, `setBasemap('imagery')` and the drape loaded, `toggleLayer('grid')`, `l` pressed),
its floor set on the first run to the logged `checked − 10` (the file's "ten under, as a new scene's is"). The last landed
scene, "laptop, card in the slot the Alerts panel held", leaves the page at 1366 × 768 with the Alerts panel open, so this
scene's `show` sets 1600 × 900 and opens Layers itself. A count under its floor is a finding to trace, never a floor to
lower. Its timeout is re-derived from the measured slowest of three loaded runs × 5.5 × 1.6 (M1.5c's: 28.3 s × 5.5 × 1.6
= 249 s, inside the 300 s kept, `:120–127`).
Run: `cd web && npx playwright test e2e/a11y.spec.ts --no-deps`
Expected: 0 violations in every scene.

- [ ] **Step 4: The 1472H measures, red first**

Create `web/src/ui/hfe.test.ts`:
```ts
import { expect, test } from 'vitest';
import { REFERENCE_DISPLAYS, charHeightPx, luvDifference, pitchMm, visualAngleArcmin, yuvDifference } from './hfe';

test("12 px Plex measured as 1472H §3.2.28 measures a character (capitals' top to descenders' foot) at 70 cm on the three reference displays", () => {
  expect(charHeightPx(12)).toBeCloseTo(11.016, 3);
  expect(REFERENCE_DISPLAYS.map((d) => Number(pitchMm(d).toFixed(4)))).toEqual([0.2767, 0.2335, 0.2018]);
  expect(REFERENCE_DISPLAYS.map((d) => d.name)).toEqual(['24-inch 1080p', '27-inch 1440p', '14-inch 1080p at 125 %']);
  expect(REFERENCE_DISPLAYS.map((d) => Number(visualAngleArcmin(charHeightPx(12), pitchMm(d), 700).toFixed(2)))).toEqual([14.97, 12.63, 10.92]);
});

test("1472H §5.17.25.16.1's color difference from a symbol to its ground, ΔE(Yu′v′), on the committed inks", () => {
  const d = (a: string, b: string) => Number(yuvDifference(a, b).toFixed(1));
  expect([d('#4da3ff', '#38424d'), d('#4da3ff', '#0b0f14'), d('#e8c547', '#38424d'), d('#f0902a', '#38424d'), d('#ff5d3a', '#38424d'), d('#8a939e', '#38424d'), d('#a78d31', '#38424d'), d('#80e0ff', '#38424d')]).toEqual([48.5, 55.3, 84.1, 66.0, 76.3, 36.6, 41.3, 93.2]);
});

test('CIE 1976 ΔE L*u*v* between inks (1472H §5.17.25.16.2): the coded hues stand 20 or more apart; the neutrals are not codes', () => {
  const d = (a: string, b: string) => Number(luvDifference(a, b).toFixed(1));
  expect([d('#8a939e', '#aab3bd'), d('#8a939e', '#95a4b3'), d('#aab3bd', '#95a4b3')]).toEqual([12.0, 8.0, 8.3]);
  expect(d('#a8c4e0', '#8a939e')).toBe(25.9);
});
```
(Computed for this plan from the committed tokens with the public formulas: ΔE(Yu′v′) = √((155 ΔY / Ymax)² +
(367 Δu′)² + (167 Δv′)²) with Ymax = 1; CIE 1976 L*u*v* with the D65 white. `#80e0ff` is 2525D's light friend.)
`fontCoverage.test.ts`, beside its `tnum` check, reading the same decompressed tables:
```ts
test("Plex Sans's OS/2 cap height and typo descender are hfe.ts's: 698 and −220 per 1000 em", () => {
  const os2 = tableOf(sans400, 'OS/2');
  expect([os2.getInt16(88), os2.getInt16(70), CAP_HEIGHT, -DESCENDER]).toEqual([698, -220, 698, -220]);
});
```
(`tableOf` and `sans400` are the file's WOFF2 reader and the Sans 400 face, named as it names them; OS/2's
`sTypoDescender` sits at byte 70 and `sCapHeight` at 88, version 2 and later. `CAP_HEIGHT` and `DESCENDER` are exported
by `hfe.ts`.)
Run: `cd web && npm test -- hfe fontCoverage`
Expected: FAIL (the module is missing).

- [ ] **Step 5: Implement `ui/hfe.ts`**

```ts
import { parseHex } from './contrast';

/*
 * Human-factors measures for the MIL-STD-1472H conformance table (M1.5c's carry; reported, never gated): a character's
 * visual angle, and the standard's two color differences. Public formulas; the inputs are the committed tokens and Plex's
 * own metrics. Only the tests import this file.
 */

/** Plex Sans's OS/2 cap height and typo descender, per 1000 em (`fontCoverage.test.ts` pins both to the committed file). */
export const CAP_HEIGHT = 698;
export const DESCENDER = 220;

/** 1472H §3.2.28 measures a character from the top of the capitals to the bottom of the descenders: px at `fontPx`. */
export function charHeightPx(fontPx: number): number {
  return (fontPx * (CAP_HEIGHT + DESCENDER)) / 1000;
}

/** The angle `px` subtends at `distanceMm` on a display of `pitchMm` per px, minutes of arc. */
export function visualAngleArcmin(px: number, pitchMm: number, distanceMm: number): number {
  return (2 * Math.atan((px * pitchMm) / (2 * distanceMm)) * 180 * 60) / Math.PI;
}

/** A display the table reads at 70 cm (1472H §5.2.2.11.2's individual-display distance): its diagonal, resolution and scale. */
export interface Display {
  name: string;
  diagonalIn: number;
  widthPx: number;
  heightPx: number;
  scale: number;
}
export const REFERENCE_DISPLAYS: readonly Display[] = [
  { name: '24-inch 1080p', diagonalIn: 24, widthPx: 1920, heightPx: 1080, scale: 1 },
  { name: '27-inch 1440p', diagonalIn: 27, widthPx: 2560, heightPx: 1440, scale: 1 },
  { name: '14-inch 1080p at 125 %', diagonalIn: 14, widthPx: 1920, heightPx: 1080, scale: 1.25 },
];
/** One CSS pixel's size on `d`, mm. */
export function pitchMm(d: Display): number {
  return ((d.diagonalIn * 25.4) / Math.hypot(d.widthPx, d.heightPx)) * d.scale;
}

/** An sRGB channel (0–1) in linear light. */
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** sRGB to CIE XYZ (D65), Y relative to white. */
function xyz(hex: string): [number, number, number] {
  const { r, g, b } = parseHex(hex);
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  return [0.4124 * R + 0.3576 * G + 0.1805 * B, 0.2126 * R + 0.7152 * G + 0.0722 * B, 0.0193 * R + 0.1192 * G + 0.9505 * B];
}
function uv(hex: string): [number, number, number] {
  const [X, Y, Z] = xyz(hex);
  const d = X + 15 * Y + 3 * Z;
  return [Y, (4 * X) / d, (9 * Y) / d];
}

/** 1472H §5.17.25.16.1's ΔE(Yu′v′) between two inks: √((155 ΔY / Ymax)² + (367 Δu′)² + (167 Δv′)²), Ymax 1. */
export function yuvDifference(a: string, b: string): number {
  const [[Ya, ua, va], [Yb, ub, vb]] = [uv(a), uv(b)];
  return Math.hypot(155 * (Ya - Yb), 367 * (ua - ub), 167 * (va - vb));
}

/** CIE 1976 ΔE L*u*v* between two inks, D65 (1472H §5.17.25.16.2). */
export function luvDifference(a: string, b: string): number {
  const [Xn, Yn, Zn] = [0.95047, 1, 1.08883];
  const dn = Xn + 15 * Yn + 3 * Zn;
  const [un, vn] = [(4 * Xn) / dn, (9 * Yn) / dn];
  const luv = (hex: string) => {
    const [Y, u, v] = uv(hex);
    const t = Y / Yn;
    const L = 116 * (t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29) - 16;
    return [L, 13 * L * (u - un), 13 * L * (v - vn)];
  };
  const [p, q] = [luv(a), luv(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}
```
Run: `cd web && npm test -- hfe fontCoverage`
Expected: PASS.

- [ ] **Step 6: The report-only 1472H block**

`readability.spec.ts` appends `@readability MIL-STD-1472H, measured (report only; M1.5c carry)`, which fills `mil1472h`
in `results.json` and gates nothing (about 20 s here, est.; its timeout from a loaded run × 1.6). The limits it reads,
quoted from the standard:
- **visual angle:** §5.17.18.2, a character "shall subtend not less than 2.9 milliradians (10 minutes) … and should subtend
  not less than 4.5 milliradians (15 minutes)", measured as §3.2.28 measures a character; 12, 13 and 15 px on the three
  reference displays at 70 cm;
- **6:1 text contrast:** §5.2.2.7, character-to-background contrast "shall be 6:1 or greater (10:1 or greater is
  preferred)", over every text and ground pair `contrast.test.ts` inventories, each marked pass or short; expected short:
  `--truth` words on their pill (about 5.8:1, kept: raising `--truth` would brighten every ghost) and the banner's white on
  its green (5.5:1, a marking convention); `--muted` now clears it (6.94:1 and 6.29:1, M1.5c);
- **ΔE(Yu′v′) ≥ 100** for each coded symbol ink against lit terrain and the halo (§5.17.25.16.1): every ink falls short
  (friendly 48.5; 2525D's light friend would score 93.2); M7's lighter-friendly decision is named;
- **ΔE L*u*v* ≥ 20** between every pair of coded inks (§5.17.25.16.2): conforms (least, intent against truth, 25.9);
- **held against hollow** (the measurement M1.5c's contrast-scope ruling asked for): on the Relief and Imagery scenes at
  1600 × 900, tick 3100, the luminance contrast between a held drone's interior and a searching drone's, and a held track's
  and an unheld one's, read at each symbol's centre off the screenshot (`symbolSides`' coordinates), with the redundant cues
  listed (the custody link, the label's line 2, the list group);
- **Table V** (§5.1.2.1.6.4: "command and control systems"): key response 0.1 s, pointing 0.2 s, local update 0.5 s, host
  update 2.0 s, error feedback 0.2 s, each against the probe's figures in `c-desktop.json` (Task 11's `d-desktop.json`
  replaces them); "for delays exceeding 10 seconds, a countdown display" (§5.1.2.1.6.8.2) recorded as a gap routed to M3
  (D6); a contrast control (§5.2.2.7 c) recorded as a gap routed to M7 (D9);
- **figure rates** against the once-a-second guidance (HFDS §8.5.1.3), from `rates.json`: conforms after Task 2.

Run: `cd web && npm run build && READABILITY=1 npx playwright test --grep "@readability MIL-STD-1472H" --workers=1`
Expected: PASS (nothing gated); `results.json` holds `mil1472h`.

- [ ] **Step 7: Commit**

```bash
git add web/src/ui/hfe.ts web/src/ui/hfe.test.ts web/src/fontCoverage.test.ts web/e2e/readability.spec.ts web/e2e/capture-m1-5.spec.ts web/e2e/a11y.spec.ts
git commit -m "test(web): Imagery and the grid under the readability suite, 27 scenes in three tests with every drone's edge read off the canvas; the d-imagery and d-grid captures; axe in Imagery; MIL-STD-1472H measured and reported"
```

### Checkpoint after Task 5 (controller): the bundle and the sweep's time

Re-measure the bundle against the projection (352,204 B at M1.5c's close), and the readability sweep's time with the
Imagery scenes added, quiet and loaded. If the whole sweep passes about 20 min quiet (about 13 min before M1.5d; 15.2 min at
M1.5c's close-out with other sessions on the machine, and 2.74× that at the heaviest load seen, `c-measurements.md`), split
it further (one test per tick or per mode) before Task 11, rather than raising a timeout.

---

### Task 6: Grid references in the search: Go to

The coordinate entry 1472H §5.17.21.3.5 asks for, as M1.5c carried it here ("MGRS Go to"), and E8. A reference typed into
any list's search, full or short, adds a Go to row; Enter or a click flies there. Review Focus 4.

**Files:**
- Create: `web/src/ui/{gridRef.ts,gridRef.test.ts}`.
- Modify: `web/src/ui/{ListPanel.tsx,ListPanel.test.ts,app.css}`, `web/e2e/smoke.spec.ts`.

**Interfaces:**
- Consumes: `UtmFrame`, `utmFrameOf`, `utmZone`, `mgrs` (`ui/mgrs.ts`); `ringSquare`, `Square` (`scene/contextRing.ts`);
  `flyTo` (`scene/CameraRig.tsx`), `FlyGoal` (`scene/flight.ts`); `CenterOnIcon`, the navigation arrow (`ui/icons.tsx`);
  `placeholderOf(panel, lens)` (`ListPanel.tsx:31`, M1.5c Task 13's fix round).
- Produces: `GridRef` (`{ kind: 'point'; e; n; precisionM; text } | { kind: 'box'; e0; n0; e1; n1; precisionM; text }`),
  `GridRefRefusal` (`{ refused: string; text }`), `parseGridRef(query, frame, ring): GridRef | GridRefRefusal | null`
  (null: not shaped like a reference); the list's `grid-goto` row.

**Key mutants:** digits rounded instead of truncated; the square's centre left out (its corner flown to); the row letter
resolved to the wrong 2,000 km band; an odd digit count read; another zone or square accepted; a point off the ring
accepted; a short form needing its spaces; `1230` read only as a track (no Go to row); the lens switched by a Go to; the
row left after the query is cleared.

- [ ] **Step 1: Write the failing tests**

Create `web/src/ui/gridRef.test.ts`:
```ts
import { expect, test } from 'vitest';
import { parseGridRef } from './gridRef';

const FRAME = { epsg: 32611, origin_easting: 717195, origin_northing: 4029385 };
const RING = { e0: -10225, n0: -10225, e1: 20455, n1: 20455 };

test("a full reference reads to its square's centre in ENU m: the ground station's own reads back beside it (notes §5)", () => {
  // 11S QA 2231 3450: easting 722,310, northing 4,034,500, a 10 m square; its centre 5 m in, at ENU (5120, 5120).
  expect(parseGridRef('11S QA 2231 3450', FRAME, RING)).toEqual({ kind: 'point', e: 5120, n: 5120, precisionM: 10, text: '11S QA 2231 3450' });
});

test('the short forms read the same, case and spaces aside, the zone, its band and the square taken from the map where left out (Review Focus 4)', () => {
  for (const q of ['qa 2231 3450', 'QA22313450', '2231 3450', '22313450', ' 11s  qa  2231  3450 ', '11 QA 2231 3450', '11qa22313450'])
    expect(parseGridRef(q, FRAME, RING), q).toMatchObject({ kind: 'point', e: 5120, n: 5120, precisionM: 10, text: '11S QA 2231 3450' });
});

test('precision follows the digits: 100 m and 1 m center their square; 1 km and 10 km frame it (E8)', () => {
  expect(parseGridRef('QA 223 345', FRAME, RING)).toEqual({ kind: 'point', e: 5155, n: 5165, precisionM: 100, text: '11S QA 223 345' });
  expect(parseGridRef('22310 34500', FRAME, RING)).toEqual({ kind: 'point', e: 5115.5, n: 5115.5, precisionM: 1, text: '11S QA 22310 34500' });
  expect(parseGridRef('22 34', FRAME, RING)).toEqual({ kind: 'box', e0: 4805, n0: 4615, e1: 5805, n1: 5615, precisionM: 1000, text: '11S QA 22 34' });
  expect(parseGridRef('2 3', FRAME, RING)).toEqual({ kind: 'box', e0: 2805, n0: 615, e1: 12805, n1: 10615, precisionM: 10000, text: '11S QA 2 3' });
});

test('the row letter takes the 2,000 km band nearest the map, never the one 2,000 km south', () => {
  expect(parseGridRef('QA 0000 0000', FRAME, { e0: -20000, n0: -40000, e1: 20000, n1: 20000 })).toMatchObject({ kind: 'point', n: 4000005 - 4029385 });
});

test("a reference off this map, or malformed, is refused with why; a string that is no reference is not one (Review Focus 4)", () => {
  expect(parseGridRef('11S QB 2231 3450', FRAME, RING)).toEqual({ refused: 'QB is off this map, which lies in 11S QA', text: '11S QB 2231 3450' });
  expect(parseGridRef('12S QA 2231 3450', FRAME, RING)).toEqual({ refused: 'zone 12S is off this map, which lies in 11S', text: '12S QA 2231 3450' });
  // A zone without its band is read with the map's band, so another zone is refused, never missed.
  expect(parseGridRef('12 QA 2231 3450', FRAME, RING)).toEqual({ refused: 'zone 12S is off this map, which lies in 11S', text: '12 QA 2231 3450' });
  expect(parseGridRef('QA 2231 345', FRAME, RING)).toEqual({ refused: 'a grid reference has as many easting digits as northing digits', text: 'QA 2231 345' });
  expect(parseGridRef('QA 0000 0000', FRAME, RING)).toEqual({ refused: 'outside the map', text: '11S QA 0000 0000' });
  for (const q of ['T039', 'D12 #26', '12.26', 'ridge watch', '039', '', 'QA']) expect(parseGridRef(q, FRAME, RING), q).toBeNull();
  // Digits alone that are also a track's number: a reference too, and the list shows both (E8).
  expect(parseGridRef('1230', FRAME, RING)).toMatchObject({ kind: 'box', e0: -5195, n0: 615, precisionM: 1000, text: '11S QA 12 30' });
});
```
(The arithmetic: `223 345` is easting 722,300 and northing 4,034,500 to 100 m, centre +50 m, ENU (5155, 5165); `22310
34500` is to 1 m, centre +0.5 m; `22 34` frames 722,000–723,000 by 4,034,000–4,035,000; `2 3` frames 720,000–730,000 by
4,030,000–4,040,000. `QA 0000 0000` lies at easting 700,000, ENU −17,195, west of the ring's −10,225.)

`ListPanel.test.ts`: the search's `goRow(query, frame, ring)` (the pure part the row renders) returns the Go to row for a
reference, the refusal's words for a refused one, and nothing otherwise:
```ts
test('a grid reference in the search offers Go to above the rows, a refused one says why, anything else adds nothing (E8)', () => {
  expect(goRow('2231 3450', FRAME, RING)).toEqual({ label: 'Go to 11S QA 2231 3450', go: { kind: 'point', e: 5120, n: 5120 }, refused: null });
  expect(goRow('QB 2231 3450', FRAME, RING)).toEqual({ label: '11S QB 2231 3450', go: null, refused: 'QB is off this map, which lies in 11S QA' });
  expect([goRow('T039', FRAME, RING), goRow('', FRAME, RING), goRow('2231 3450', null, RING)]).toEqual([null, null, null]);
});
```
Run: `cd web && npm test -- gridRef ListPanel`
Expected: FAIL.

- [ ] **Step 2: Implement `ui/gridRef.ts`**

```ts
import type { Square } from '../scene/contextRing';
import { type UtmFrame, mgrs, utmToLatLon, utmZone } from './mgrs';

/*
 * Grid references an operator types (1472H §5.17.21.3.5; E8): `11S QA 2231 3450` and its short forms, read to the square
 * they name on this map. No library: the inverse of `mgrs` within the map's own 100 km square, which the whole context ring
 * lies in (notes §5). A reference names a square; Go to centers its middle, or frames a square of 1 km or more. Nothing is
 * marked on the map.
 */

export type GridRef =
  | { kind: 'point'; e: number; n: number; precisionM: number; text: string }
  | { kind: 'box'; e0: number; n0: number; e1: number; n1: number; precisionM: number; text: string };
export interface GridRefRefusal {
  refused: string;
  text: string;
}

// A zone's digits, with or without its band, only where a square's two letters follow (so `1230` stays digits alone).
const SHAPE = /^(?:(\d{1,2})([c-hj-np-x])?\s*(?=[a-hj-np-z][a-hj-np-v]))?(?:([a-hj-np-z])([a-hj-np-v]))?\s*(\d+)\s*(\d*)$/i;

/** The square `query` names on this map, why it names none here, or null when `query` is not shaped like a reference. */
export function parseGridRef(query: string, frame: UtmFrame, ring: Square): GridRef | GridRefRefusal | null {
  const q = query.trim().replace(/\s+/g, ' ');
  const m = SHAPE.exec(q);
  if (!m) return null;
  const [, zoneDigits, bandLetter, col, row, a, b] = m;
  // Unspaced digits alone need four or more, so a track number typed with no T (`039`) is no reference.
  if (!col && b === '' && a.length < 4) return null;
  const digits = b === '' ? a : a + b;
  const zone = utmZone(frame.epsg);
  const { lat } = utmToLatLon(frame.origin_easting, frame.origin_northing, zone);
  const here = mgrs(frame.origin_easting, frame.origin_northing, zone, lat).split(' ');
  const [hereZone, hereSquare] = [here[0], here[1]];
  // A zone typed without its band takes the map's: the whole ring lies in one band (notes §5).
  const zoneText = zoneDigits ? `${Number(zoneDigits)}${(bandLetter ?? hereZone.slice(-1)).toUpperCase()}` : hereZone;
  const square = col ? `${col}${row}`.toUpperCase() : hereSquare;
  const half = (s: string) => (b === '' ? [s.slice(0, s.length / 2), s.slice(s.length / 2)] : [a, b]);
  const [de, dn] = half(digits);
  const text = `${zoneText} ${square} ${de} ${dn}`;
  if (zoneText !== hereZone) return { refused: `zone ${zoneText} is off this map, which lies in ${hereZone}`, text: q };
  if (square !== hereSquare) return { refused: `${square} is off this map, which lies in ${hereZone} ${hereSquare}`, text };
  if ((b === '' && digits.length % 2 === 1) || de.length !== dn.length || de.length > 5) return { refused: 'a grid reference has as many easting digits as northing digits', text: q };
  const precisionM = 10 ** (5 - de.length);
  // The square's south-west corner: this square's 100 km easting and northing, from the map's own, plus the digits.
  const e100 = Math.floor(frame.origin_easting / 100_000) * 100_000;
  const n100 = Math.floor(frame.origin_northing / 100_000) * 100_000;
  const [ce, cn] = [e100 + Number(de) * precisionM - frame.origin_easting, n100 + Number(dn) * precisionM - frame.origin_northing];
  const inside = (e: number, n: number) => e >= ring.e0 && e <= ring.e1 && n >= ring.n0 && n <= ring.n1;
  if (!inside(ce + precisionM / 2, cn + precisionM / 2)) return { refused: 'outside the map', text };
  return precisionM >= 1000 ? { kind: 'box', e0: ce, n0: cn, e1: ce + precisionM, n1: cn + precisionM, precisionM, text } : { kind: 'point', e: ce + precisionM / 2, n: cn + precisionM / 2, precisionM, text };
}
```
(The square is the map's own, so its 100 km easting and northing come from the map's origin: the row letter's 2,000 km
cycle never arises. The test with a ring 40 km south checks that the band is the map's, not a cycle away. `utmToLatLon`
is exported by `mgrs.ts`. The refusal for an unequal pair keeps the operator's own words; the others print the reference
read back.)

`ListPanel.tsx`: `goRow(query, frame, ring)` (exported, pure) maps `parseGridRef` to the row model the test pins (a box's
`go` is `{ kind: 'box', e0, n0, e1, n1 }`); the panel renders it, when present, above the groups as one button row
`data-testid="grid-goto"` (the navigation arrow, the label, `aria-label` the same), or a muted line with the refusal; a click,
or Enter in the search while the row stands, calls `flyTo(row.go)` and leaves the query and the lens as they are; the
search's `title` names the forms, following the lens: `T039, D12·#26 or a grid reference such as 11S QA 2231 3450`, and under
View as `D12·#26 or a grid reference such as 11S QA 2231 3450` (no station number in that lens), from a pure `titleOf(panel,
lens)` beside the landed `placeholderOf(panel, lens)` (`ListPanel.tsx:31`, M1.5c Task 13's fix round, I-2: the placeholder
already follows the lens) and unit-tested beside it in `ListPanel.test.ts`; the placeholder unchanged. M1.5c's page-wide
View-as check reads `placeholder`, `title` and `aria-label` with the Tracks list open (the three-lenses smoke test), so a
`T###` in this `title` under View as fails it.
`app.css`: the row in the list's row style, 28 px, its text truncating with the full reference in `title` (Review Focus 6).

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: The smoke test**

Extend **the cursor readout …** (its title gains `; a grid reference typed into the search flies there and keeps the lens
(E8; Review Focus 4)`): pause; zoom in with the wheel until the scale bar's `data-mpp` is 2 or less (Go to keeps the zoom,
and at the fit a pixel spans more than the 10 m square, so the centre's readout could name a neighbor); select a drone and
switch to View as (`3`); press `/`, type `2231 3450`; the `grid-goto` row reads `Go to 11S QA 2231 3450`; press Enter; once
the fly ends (400 ms), the cursor readout at the visible stage's centre reads `11S QA 2231 3450`; the lens is still `view`;
the search's `title` names no `T###`; clear the query and type `2231 345` (an unequal pair): the row is the muted refusal.
Run three times; re-time.
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add web/src/ui/gridRef.ts web/src/ui/gridRef.test.ts web/src/ui/ListPanel.tsx web/src/ui/ListPanel.test.ts web/src/ui/app.css web/e2e/smoke.spec.ts
git commit -m "feat(web): grid references in the search: 11S QA 2231 3450 and its short forms read to their square on this map, Go to centers or frames it and marks nothing; off-map, malformed or another zone's references are refused with why"
```
The report gives the bundle delta.

---

### Task 7: The status strip: one crowding rule (R2), and the bell's level by shape

R2 (the Global Constraints' crowding rule, with its measured widths) and M1.5c Task 7's review: the bell shows its level
by hue alone, against TR5's "severity shows by shape and colour". The bell's level icon costs 20 px, measured into R2's
figures. Ruled before M2a's Task 8, which adds the Mesh readout through the same function. Review Focus 6.

**Files:**
- Create: `web/src/ui/{stripLayout.ts,stripLayout.test.ts}`.
- Modify: `web/src/ui/Hud.tsx`, `web/src/ui/app.css`, `web/e2e/smoke.spec.ts`.

**Interfaces:**
- Consumes: `Hud.tsx`'s strip (`.status-strip`, `.exercise`, `.mission-time`, `.custody-summary`, the fleet, `.message-rate`,
  `Bell`, the Keys button), `exerciseName(scenario, compact)`, `compact` (below 1500 px), `useAlertBadge`'s `worst` and
  `count`, `AlertIcon` and `AttentionIcon`.
- Produces: `EXERCISE_FLOOR_PX` (80); `StripWidths { fixed, exercise, messageRate, mesh: { full, compact } | null }`;
  `StripForms { exercisePx, messageRate: 'shown' | 'folded', mesh: 'full' | 'compact' | 'icon' | null, short }` (the
  Mesh's widths `{ full, compact, icon }`, M2a's to re-measure);
  `stripLayout(width, widths): StripForms`; the strip parts' `data-form` and `data-strip="fixed"` attributes; the bell's
  `data-testid="bell-level"` with `data-level`. M2a's Task 8 passes the Mesh's widths and reads `mesh`.

**Key mutants:** the message rate folded before the exercise reaches its floor; the floor ignored (the exercise down to
nothing); the folded rate keeping its gap; the Keys button shrinkable again; the bell's icon dropped below 1500 px; the
DTG dropped rather than compacted; the layout read from the exercise's clipped width, not its natural one; the observer
set on the parts, not the strip (a resize loop); the icon-only Mesh form skipped, or taken before the compact one.

- [ ] **Step 1: Write the failing tests**

Create `web/src/ui/stripLayout.test.ts`, its figures R2's measured ones:
```ts
import { expect, test } from 'vitest';
import { EXERCISE_FLOOR_PX, stripLayout } from './stripLayout';

// R2's reference state (Global Constraints): the parts that never yield 1,285.3 px at 1500 px and over, 1,230.7 px below;
// the exercise 183.7 px in full, 74.9 px as the scenario's name; the message rate 87.5 px plus its 24 px gap; M2a's Mesh
// 148.0 px, 70.7 px or about 31 px (its icon-only form), each plus a 24 px gap: M2a's widths, to be re-measured.
const full = { fixed: 1285.3, exercise: 183.7, messageRate: 111.5, mesh: null };
const compact = { fixed: 1230.7, exercise: 74.9, messageRate: 0, mesh: null };
const mesh = { full: 172, compact: 94.7, icon: 55 };

test('without the Mesh: the exercise truncates below 1,581 px and keeps its floor; the message rate never folds at 1500 px or over (R2)', () => {
  expect(EXERCISE_FLOOR_PX).toBe(80);
  expect(stripLayout(1582, full)).toEqual({ exercisePx: 183.7, messageRate: 'shown', mesh: null, short: false });
  expect(stripLayout(1580, full).exercisePx).toBeCloseTo(183.2, 6);
  expect(stripLayout(1550, full)).toMatchObject({ messageRate: 'shown', short: false });
  expect(stripLayout(1500, full).exercisePx).toBeCloseTo(103.2, 6);
  expect(stripLayout(1499, compact)).toEqual({ exercisePx: 74.9, messageRate: 'folded', mesh: null, short: false });
  expect(stripLayout(1366, compact)).toEqual({ exercisePx: 74.9, messageRate: 'folded', mesh: null, short: false });
});

test("with M2a's Mesh: the exercise to its floor, then the message rate folds, then the Mesh compacts, then its icon-only form, at R2's widths", () => {
  const w = { ...full, mesh };
  expect(stripLayout(1754, w)).toMatchObject({ exercisePx: 183.7, messageRate: 'shown', mesh: 'full' });
  expect(stripLayout(1752, w)).toMatchObject({ messageRate: 'shown', mesh: 'full' });
  expect(stripLayout(1752, w).exercisePx).toBeCloseTo(183.2, 6);
  expect(stripLayout(1650, w)).toMatchObject({ messageRate: 'shown', mesh: 'full', short: false });
  expect(stripLayout(1648, w)).toMatchObject({ messageRate: 'folded', mesh: 'full', exercisePx: 183.7 });
  expect(stripLayout(1539, w)).toMatchObject({ messageRate: 'folded', mesh: 'full', short: false });
  expect(stripLayout(1537, w)).toMatchObject({ messageRate: 'folded', mesh: 'compact', short: false });
  // Below 1500 px, all compact: the Mesh takes its icon-only form below 1,406 px with the exercise at its floor; at 1366 the
  // exercise is left its floor, and a longer scenario name (the radio variant's, 116.5 px) truncates, whole on its tooltip.
  const c = { ...compact, exercise: 116.5, mesh };
  expect(stripLayout(1407, c)).toMatchObject({ mesh: 'compact', short: false });
  expect(stripLayout(1405, c)).toMatchObject({ mesh: 'icon', short: false, exercisePx: 116.5 });
  expect(stripLayout(1366, c)).toMatchObject({ mesh: 'icon', short: false });
  expect(stripLayout(1366, c).exercisePx).toBeCloseTo(80.3, 6);
});
```
`smoke.spec.ts`, **the laptop's strip: …** (`:3820`): its 1366 and 1500 px checks run in R2's reference state (Valley Watch
seed 1, `seek(2900)` then `seek(2600)`, paused: `10/12 held` with `1 unheld · 1 untracked`, the REPLAY chip, one entry
counted), and it gains 1499, 1550, 1580 and 1582 px. Two landed facts (`d1c2893`): the test's 1500 px case already reaches
that state by `seek(2610)` then `seek(2600)` (`REPLAY · head T+04:21`; R2 measured it from 2,900, `T+04:50`, the chip's
tabular digits the same width), and either pair serves; and R2's "one entry counted" was read at `3cae31b`, before
staleness took custody's 10 s on-delay (M1.5c `e8da7be`), so the bell's count there is re-read and reported. R2's fixed
width assumes the level icon and a two-digit count either way, so a bell with fewer digits, or none, only adds room.
`Hud.tsx`, `hudMath.ts` and `app.css` are unchanged from `3cae31b` to `d1c2893`, so R2's other widths stand. At each width: the clock, the DTG, the bell (with `bell-level`) and the custody
figure each show whole (`scrollWidth ≤ clientWidth + 0.5`); the Keys button is 28 px; the exercise is at least 80 px or
whole; `.message-rate`'s `data-form` is `shown` at 1500 px and over and `folded` below; the strip itself does not overflow
(`scrollWidth ≤ clientWidth`). Its title gains `; R2: the exercise gives way first, to its 80 px floor, and no other part
shrinks, at 1366, 1499, 1500, 1550, 1580 and 1582 px`. **The alerts test** checks that where the bell is first red it
shows `bell-level` with `data-level="alert"`, and that acknowledged to nothing, `bell-level` is gone.
Run: `cd web && npm test -- stripLayout && npm run build && npx playwright test e2e/smoke.spec.ts -g "laptop's strip|alerts:"`
Expected: FAIL (the module is missing; the Keys button is 20.9 px at 1500 px; no `bell-level`).

- [ ] **Step 2: Implement**

Create `web/src/ui/stripLayout.ts`:
```ts
/*
 * The status strip's crowding rule (R2, the controller's ruling; one rule for M1.5d and the M2a UI lane): when the strip
 * lacks room its parts give way in one order. The exercise name truncates, down to its floor; then the message rate folds
 * into the fleet's tooltip and leaves the row; then M2a's Mesh readout takes its compact form, then its icon-only form (the
 * glyph and the count of groups out, its words on its tooltip and its live region). The bell, `T+`, the DTG and
 * every other part never shrink (the DTG compacts below 1500 px, as the strip's compact layout always has). Pure: the strip
 * measures, this decides.
 */

/** The exercise name never truncates below this, px: `Valley W…`; the scenario's own name below 1500 px while room allows. */
export const EXERCISE_FLOOR_PX = 80;

/** The strip's measured widths, px. */
export interface StripWidths {
  /** The parts that never yield, with their gaps and the strip's padding. */
  fixed: number;
  /** The exercise name's natural width (its full name at 1500 px and over, the scenario's name below). */
  exercise: number;
  /** The message rate with its gap while it may show; 0 where it always folds (below 1500 px). */
  messageRate: number;
  /** M2a's Mesh readout with its gap, in its full, compact and icon-only forms (M2a measures them); null before M2a. */
  mesh: { full: number; compact: number; icon: number } | null;
}

/** Each yielding part's form, and whether even the last form left the exercise under its floor (a finding, never a layout). */
export interface StripForms {
  exercisePx: number;
  messageRate: 'shown' | 'folded';
  mesh: 'full' | 'compact' | 'icon' | null;
  short: boolean;
}

/** The strip's forms at `width` px (R2). */
export function stripLayout(width: number, w: StripWidths): StripForms {
  const room = (rate: number, mesh: number) => width - w.fixed - rate - mesh;
  const forms = (rate: 'shown' | 'folded', mesh: StripForms['mesh'], left: number): StripForms => ({
    exercisePx: Math.max(0, Math.min(w.exercise, left)),
    messageRate: rate,
    mesh,
    short: left < Math.min(EXERCISE_FLOOR_PX, w.exercise),
  });
  const meshFull = w.mesh ? 'full' : null;
  // 1. Everything in its full form; the exercise takes what is left, down to its floor.
  const first = room(w.messageRate, w.mesh?.full ?? 0);
  if (first >= Math.min(EXERCISE_FLOOR_PX, w.exercise)) return forms(w.messageRate > 0 ? 'shown' : 'folded', meshFull, first);
  // 2. The message rate folds.
  const second = room(0, w.mesh?.full ?? 0);
  if (!w.mesh || second >= Math.min(EXERCISE_FLOOR_PX, w.exercise)) return forms('folded', meshFull, second);
  // 3. The Mesh compacts.
  const third = room(0, w.mesh.compact);
  if (third >= Math.min(EXERCISE_FLOOR_PX, w.exercise)) return forms('folded', 'compact', third);
  // 4. The Mesh takes its icon-only form: the glyph and the count of groups out; its words on its tooltip and live region.
  return forms('folded', 'icon', room(0, w.mesh.icon));
}
```
`Hud.tsx`: every strip child but the exercise and the spacer carries `data-strip="fixed"` and, in `app.css`,
`flex: none` (the Keys button stops shrinking). A `useStripForms()` hook observes the `.status-strip` element alone with a
`ResizeObserver` and, on each observed change and when the compact layout or the strip's words change (the custody
breakdown, the chip, the bell's count), measures: `fixed` as the sum of the `[data-strip="fixed"]` widths, the strip's
two paddings and its gaps (one between each pair of items in the row: the spacer and the exercise counted, the message
rate counted only while it may show); the exercise's natural width from its `scrollWidth`; the message rate's from a
measuring twin (`aria-hidden`, `visibility: hidden`, out of the flow); then `stripLayout(strip.clientWidth, …)`. It sets
React state only when the forms change, so the strip settles in one pass (the strip's width is the viewport's, which the
forms never change). `.message-rate` takes `data-form`: `folded` puts it out of the flow (absolutely positioned, visually
hidden, still read out), so no gap stays for it; the fleet bar's tooltip carries it then, as below 1500 px today. The
exercise's `max-width` is `exercisePx`. A `short` result logs one `console.warn` in development (the test widths prove it
never happens with M1.5d's parts).
**The bell:** after the bell icon, when `v.count > 0`,
`<span data-testid="bell-level" data-level={v.worst}>{v.worst === 'alert' ? <AlertIcon /> : <AttentionIcon />}</span>`,
in the level's token as the row icons are; the bell's hue stays. 16 px and a 4 px gap: R2's 20 px.

Run: `cd web && npm run lint && npm run typecheck && npm test`, then the two smoke tests three times; their timeouts
re-timed.
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add web/src/ui/stripLayout.ts web/src/ui/stripLayout.test.ts web/src/ui/Hud.tsx web/src/ui/app.css web/e2e/smoke.spec.ts
git commit -m "feat(web): the status strip's crowding rule: the exercise name gives way first, to an 80 px floor, then the message rate folds, then (M2a) the Mesh compacts; no other part shrinks; the bell shows its worst level by shape as well as hue"
```
The report gives the bundle delta and each test width's measured exercise width.

---

### Task 8: The small carries: the footprint over the ground (D11), the zoom pair at its limits, `m MSL`, ground lines that never dip, the pressed states, the rate menu's border

Six carried items, each with its own red-first check. Their sources: M1.5b's release note (the footprint ring at 2.02:1 on
lit terrain, the zoom pair enabled at its limits, the `.segmented` and `.rail-button` pressed contrast), M1.5a's release
note (`m MSL` alike in the readout and the card, roads and area outlines on `followView`, the laptop's rate menu's
border), and OD41's D11.

**Files:**
- Modify: `web/src/scene/{Footprint.tsx,Roads.tsx,Areas.tsx,wideLines.ts}`, `web/src/ui/{StageChrome.tsx,furniture.ts,
  furniture.test.ts,mgrs.ts,mgrs.test.ts,app.css}`, `web/src/readability.test.ts`, `web/e2e/smoke.spec.ts`,
  `web/e2e/capture-m1-5.spec.ts` (`a-cursor-2x`'s readout pattern, `:344` at `d1c2893`).

**Interfaces:**
- Consumes: `FOOTPRINT_STYLES`, `FOOTPRINT_OUTLINE_ALPHA`, `FOOTPRINT_RING_ALPHA` (`scene/Footprint.tsx:37–40`); `premixed`;
  `MIN_MPP` and the tile's `maxMpp` (`scene/controls.ts`); `view.mpp`; `readoutText` (`ui/mgrs.ts:135–138`; the card's
  `m MSL` already, `cardText.ts:95`); `followView`; `readability.test.ts`'s `cssTokens()`, `tokens`, `panel`, the
  `contrast` describe's `lit`, `bg`, `floor` and `hex`, and its `.btn.quiet` pressed-bar test (`:560–573`) as the pattern.
- Produces: `zoomAvailable(mpp, minMpp, maxMpp): { in: boolean; out: boolean }` (`ui/furniture.ts`); `readoutText` ending
  `m MSL`; both footprint lines premixed over `terrainLit`.

**Key mutants:** either footprint line premixed over the background again; the ring brighter than the outline (the L15
rule); the zoom buttons `disabled` (the focus drops) instead of `aria-disabled`; the limit compared without the camera's
float tolerance; `MSL` on the readout but one smoke pattern left behind; `followView` left out of the areas' pending
outline; a pressed indicator at its unpressed ground's luminance; the rate menu's border in `--line` (1.34:1).

- [ ] **Step 1: Write the failing tests**

`readability.test.ts`, inside the `contrast` describe (where `lit`, `bg`, `floor` and `hex` live), the footprint test
(**the footprint takes no hue …**, `:750–776`) changes three pins (D11):
```ts
    // The selection's white at 60 % and 40 % over the lit terrain they are drawn on, as `premixed` mixes it (D11).
    expect([FOOTPRINT_STYLES.outline.color, FOOTPRINT_STYLES.ring.color]).toEqual([
      premixed('selection', FOOTPRINT_OUTLINE_ALPHA, 'terrainLit'),
      premixed('selection', FOOTPRINT_RING_ALPHA, 'terrainLit'),
    ]);
    // No hue of its own: mixed over the lit terrain, each line greys it.
    for (const line of [outline, ring]) expect(chroma(line)).toBeLessThan(chroma(lit));
    // The outline reads against the terrain (4.87:1); the ring at 3:1 too (3.07:1, WCAG 1.4.11), told apart from the
    // outline by its fainter ink, 1.5:1 or more apart (L15; 1.58:1).
    for (const ground of [lit, floor]) expect(contrast(outline, ground)).toBeGreaterThanOrEqual(3);
    expect(contrast(ring, lit)).toBeGreaterThanOrEqual(3);
    expect(contrast(ring, lit)).toBeLessThan(contrast(outline, lit));
    expect(contrast(outline, ring)).toBeGreaterThanOrEqual(1.5);
```
(its title gains `, the ring 3:1 too (D11)`; its other lines stand). Beside it:
```ts
  test('every line that lies on the ground follows the camera: drawn in paint order on the map, so no draped piece dips under a ridge (CD7; M1.5a carry)', () => {
    for (const file of ['scene/Boundary.tsx', 'scene/Roads.tsx', 'scene/Areas.tsx', 'scene/Grid.tsx']) {
      const src = read(file);
      const built = (src.match(/staticWideLines\(|wideLines\(/g) ?? []).length;
      expect([file, (src.match(/followView\(/g) ?? []).length >= Math.max(1, built)]).toEqual([file, true]);
    }
  });

  test("a pressed segment and a pressed rail button show their state by an indicator 3:1 against the ground each stands on (WCAG 1.4.11; M1.5b carry)", () => {
    const css = cssTokens().rest.replace(/\/\*[\s\S]*?\*\//g, '');
    // Each pressed state's indicator (an inset bar, a border or a ground, the first it sets), resolved through :root,
    // against the ground of each place it stands: a segment on the stage's pill (`--pill`, the background at 85 % over
    // the lit terrain) or, in the lens bar, on the map itself (lit terrain); a rail button on the panel. Today both press
    // with `--line` alone (about 1.3:1), so this fails until Step 2.
    const pill = over(bg, 0.85, lit);
    for (const [selector, grounds] of [
      [".segmented button[aria-pressed='true']", [pill, lit]],
      [".rail-button[aria-pressed='true']", [panel]],
    ] as const) {
      const ink = parseHex(pressedIndicator(css, selector));
      grounds.forEach((ground, i) => expect([selector, i, contrast(ink, ground) >= 3]).toEqual([selector, i, true]));
    }
  });

  test("the laptop's rate menu has a border 3:1 against the panel (WCAG 1.4.11; M1.5a carry)", () => {
    const css = cssTokens().rest.replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = /\.rate-menu\s*{([^}]*)}/.exec(css)?.[1] ?? '';
    const border = /border:\s*var\(--line-rule\)\s+solid\s+var\(--([\w-]+)\)/.exec(rule);
    if (!border) throw new Error(`no border on the rate menu: ${rule}`);
    expect(contrast(parseHex(tokens[border[1]]), panel)).toBeGreaterThanOrEqual(3);
  });
```
(`read`, `cssTokens`, `tokens`, `panel`, `over` and the describe's `bg` and `lit` as the file has them;
`pressedIndicator(css, selector)` is a helper beside the test that finds the selector's rule and returns the value of its
`box-shadow` inset color, else its `border-color`, else its `background` token, the `.btn.quiet` test's parsing generalized.
The laptop's rate menu is `select.rate-menu` (`Timeline.tsx:147–150`; `app.css:496` at `d1c2893`), bordered in `--line`
today.)
`furniture.test.ts`:
```ts
test("the zoom pair says when it can go no further: within the camera's float tolerance of a limit, that button is spent (M1.5b carry)", () => {
  expect(zoomAvailable(13.8, 0.5, 24.95)).toEqual({ in: true, out: true });
  expect(zoomAvailable(0.5, 0.5, 24.95)).toEqual({ in: false, out: true });
  expect(zoomAvailable(0.5 + 1e-9, 0.5, 24.95)).toEqual({ in: false, out: true });
  expect(zoomAvailable(24.95, 0.5, 24.95)).toEqual({ in: true, out: false });
  expect(zoomAvailable(0.51, 0.5, 24.95)).toEqual({ in: true, out: true });
});
```
`mgrs.test.ts`: the readout's tests expect `· 612 m MSL` (and `— · 612 m MSL` past the lettered grid), and:
```ts
test('the readout names its datum, as the card does (`861 m MSL`): elevation above mean sea level (M1.5a carry)', () => {
  expect(readoutText(5115, 5115, 612.4, FRAME, 'mgrs')).toBe('11S QA 2231 3450 · 612 m MSL');
});
```
Run: `cd web && npm test -- readability furniture mgrs`
Expected: FAIL (the footprint's background premix; no `followView` in Roads and Areas; no rate-menu border;
`zoomAvailable` missing; `612 m`; and the pressed check if the CSS falls short).

- [ ] **Step 2: Implement**

- **The footprint** (D11). `Footprint.tsx:37–40`: both colors `premixed('selection', …, 'terrainLit')`; the comment says
  why: drawn on the ground, each is mixed over the ground, the outline at 60 % reading 4.87:1, the ring at 40 % 3.07:1,
  1.58:1 apart. The Layers swatch follows (it is `FOOTPRINT_STYLES.outline`). The design review sees the brighter outline
  (Task 12, Q3).
- **The zoom pair.** `furniture.ts`: `zoomAvailable` with a relative tolerance of `1e-6` (the camera ends exactly inside its
  limits, M1.5b's `whenMoved`). `StageChrome.tsx`'s chrome step writes `aria-disabled` on each zoom button when it changes
  (the DOM, never React state); a press on a spent button does nothing; the focus stays (R1).
- **`m MSL`.** `mgrs.ts`'s `readoutText`: `` `${…} · ${Math.round(heightM)} m MSL` ``; its doc comment says the readout and
  the card name the same datum.
- **Ground lines.** `Roads.tsx` and `Areas.tsx` call `followView(lines, state.camera)` in their frame step for every line
  object they draw (the pending outline included), as `Boundary.tsx` does; `wideLines.ts`'s comment on `followView` drops
  "roads and areas may follow, M1.5d".
- **The pressed states.** If the check fails: the pressed segment and rail button take an inset 3 px `--control` bar (the
  Space-pressed state's device, M1.5b `a5d455e`), never a new hue.
- **The rate menu.** `app.css:496`: `.rate-menu`'s border becomes `var(--line-rule) solid var(--muted)` (about 6.9:1 on the
  panel; `--line` reads 1.34:1).

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: The smoke tests and the capture**

- **lists and instruments: …** (`@heavy`): zoom in by the button until it reads `aria-disabled="true"`, its focus kept, one
  more press changes no `data-mpp`.
- **below 1500 px the rates fold into one menu, …**: the menu's computed `border-top-color` is `--muted`'s value and its
  `border-top-width` 2 px or more.
- The readout patterns move to `m MSL`: **the cursor readout: …** (`smoke.spec.ts:4047, 4058, 4066` at `d1c2893`), the
  test world's readout (`:4094`), **the context ring loads once, …** (`:4187`), and `capture-m1-5.spec.ts:344`
  (`a-cursor-2x`).

Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add web/src/scene/Footprint.tsx web/src/scene/Roads.tsx web/src/scene/Areas.tsx web/src/scene/wideLines.ts web/src/ui/StageChrome.tsx web/src/ui/furniture.ts web/src/ui/furniture.test.ts web/src/ui/mgrs.ts web/src/ui/mgrs.test.ts web/src/ui/app.css web/src/readability.test.ts web/e2e/smoke.spec.ts web/e2e/capture-m1-5.spec.ts
git commit -m "fix(web): the carried small items: the footprint's lines mixed over the ground they are drawn on (outline 4.87:1, ring 3.07:1), the zoom pair spent at its limits with the focus kept, the readout's m MSL as the card's, roads and outlines drawn in paint order on the map, pressed states and the rate menu's border at 3:1"
```

---

### Task 9: A hover that always shows, and the focus audited against R1

M1.5b Task 4's review m-9 (a "Not in the picture" row rings no ghost; an entity hovered under the list is ringed out of
sight), M1.5b's release-note carries (area rows ring nothing on the map; a focus audit of every path where content
changes under a focused control, Set high priority while an order pends among them), E9 and E12 under R1. M1.5b's
carry on the strip's roving focus is settled by M1.5c (Task 10's fix round: the focus stays on the mark pressed, F34),
and the audit pins it. Review Focus 2.

**Files:**
- Create: `web/src/ui/HoverChevron.tsx`.
- Modify: `web/src/state/{store.ts,selection.ts,store.test.ts}`, `web/src/scene/{Symbols.tsx,Symbols.test.ts,Areas.tsx}`,
  `web/src/ui/{lists.ts,lists.test.ts,ListPanel.tsx,furniture.ts,furniture.test.ts,StageChrome.tsx,TrackPanel.tsx,app.css}`,
  `web/e2e/smoke.spec.ts`.

**Interfaces:**
- Consumes: `Selection`, `sameSelection`, the store's `hover` and `setHover`; `writeSymbols(…, hover)` and `anchorOf`
  (at `d1c2893`: `anchorOf` `Symbols.tsx:132–155`, `writeSymbols`' `hover: Selection | null` `:176–182`, R8's hover ring
  `:295–298`; `drawsStationAlerts(lens)` at `:156` gates the lost squares, untouched here); `ListRow`, `trackModel`'s
  "Not in the picture" rows (keyed `vehicle:${v}`, `lists.ts:199`), `areaModel` (`area:${i}`, `:285`); `chevronAt`, `sightPoint`, `CHEVRON_PX` (`ui/furniture.ts`); `stageBounds`
  (`ui/layout.ts`) and `insetRect` (`scene/flight.ts:48`); the landed rescues (the card's `focusout` in `Panel.tsx:146–169`,
  `AlertsPanel.tsx:197–202`, `OrdersPanel.tsx:138–146`, `LayersPanel`'s heading rescue, `ListPanel`'s `focusAfter`); the
  strip's mark buttons (`.strip-marks button[data-tick]`, `EventStrip.tsx:205–211`); the store's `landed` (a number);
  `TrackPanel.tsx:229`'s priority button (`disabled` today); Task 8's `aria-disabled` zoom pair.
- Produces: `Hover` (`Selection | { kind: 'vehicle'; v: number } | { kind: 'area'; i: number }`), `sameHover(a, b)`;
  `ListRow.hover?: Hover`; `writeSymbols`' `hover: Hover | null`; `hoverOutOfSight(x, y, inside)`; `HoverChevron`
  (`data-testid="hover-chevron"`); the priority button `aria-disabled` while its order pends.

**Key mutants:** a ghost's hover ringing nothing in Truth, or ringing in Picture (where no ghost is drawn); an area's hover
not drawn; the hover chevron focusable, or clickable (it must do nothing); the chevron shown for an entity in sight;
`setHover`'s equality ignoring the new kinds (a frame per pointer move); the priority button left `disabled` (the focus
drops while its order pends); its guarded click sending a second input while pending.

- [ ] **Step 1: Write the failing tests**

`store.test.ts`, beside `followRenames`:
```ts
test('hovers compare by kind and identity, the new kinds included, so a pointer resting on a row asks no frame (E9)', () => {
  expect(sameHover({ kind: 'vehicle', v: 2 }, { kind: 'vehicle', v: 2 })).toBe(true);
  expect(sameHover({ kind: 'vehicle', v: 2 }, { kind: 'vehicle', v: 3 })).toBe(false);
  expect(sameHover({ kind: 'area', i: 0 }, { kind: 'vehicle', v: 0 })).toBe(false);
  expect(sameHover({ kind: 'drone', id: 7 }, { kind: 'drone', id: 7 })).toBe(true);
  expect(sameHover({ kind: 'area', i: 1 }, null)).toBe(false);
});
```
`lists.test.ts`:
```ts
test('each row says what its hover rings: an entity its selection, a vehicle not in the picture its ghost, an area itself (E9; M1.5b m-9)', () => {
  // In Truth, with a declared vehicle no track holds, and the scenario's areas: the fixtures the file's Truth-column and
  // Areas tests build (named here `truthTracks`, `areasFixture`, `cacheFixture`; the file's own names where they differ).
  const tracks = truthTracks();
  const ghost = tracks.groups.find((g) => g.id === 'absent')!.rows[0];
  expect([ghost.select, ghost.hover]).toEqual([null, { kind: 'vehicle', v: Number(ghost.key.split(':')[1]) }]);
  const area = areaModel(areasFixture(), cacheFixture()).groups[0].rows[0];
  expect(area.hover).toEqual({ kind: 'area', i: Number(area.key.split(':')[1]) });
  const held = tracks.groups.find((g) => g.id === 'held')!.rows[0];
  expect(held.hover).toEqual(held.select);
});
```
`Symbols.test.ts`, beside **a list row's hover rings its entity …**:
```ts
test('a hovered vehicle not in the picture is ringed at its ghost in Truth, and nowhere in Picture, which draws no ghost (E9; M1.5b m-9)', () => {
  const s = newSymbolScratch();
  const run = (c: FrameCache, hover: Hover | null) => {
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    writeSymbols(w, c, s, { x: 0, y: 0, z: 0 }, focusOn(c, null), hover);
    return w.finish();
  };
  const truth = fullFrame();
  expect(truth.vehicleCount).toBeGreaterThan(2);
  expect(run(truth, { kind: 'vehicle', v: 2 })).toBe(run(truth, null) + 1);
  const picture = { ...fullFrame(), vehicleCount: 0 };
  expect(run(picture, { kind: 'vehicle', v: 2 })).toBe(run(picture, null));
});
```
`furniture.test.ts`:
```ts
test('an entity hovered out of sight (under the list, off the visible stage) gets the hover chevron; one in sight gets none (E9)', () => {
  const inside = { left: 272, top: 40, right: 1280, bottom: 704 };
  expect([hoverOutOfSight(200, 300, inside), hoverOutOfSight(700, 300, inside), hoverOutOfSight(700, 900, inside)]).toEqual([true, false, true]);
});
```
The focus audit, a new smoke test tagged `@heavy` (shard 4; about 70 s here, est., so about 6 min of CI). Shard 4 projects
to 13.9 min at M1.5c's close (est.; lists and instruments 77.2 s and the camera at its limits 57.1 s here), and Tasks 8 and 9
lengthen lists and instruments too, so this takes shard 4 to about 20 min as projected: Task 11 places it by the measured
times of M1.5c's PR (an untagged shard, or a fifth runner if the owner's decision there allows one). The audit types the
store through `smoke.spec.ts`'s global `TestStore` (`window.__skeinStore`; the file has no `Win` type), which has `curr`,
`select`, `seek`, `pause` and `landed`:
```ts
test("the focus never falls to the page when what holds it changes: content that leaves hands it to its container's heading; a control that becomes unavailable keeps it; a jump keeps it on the mark pressed (WCAG 2.4.3; R1; E12; Review Focus 2)", { tag: '@heavy' }, async ({ page }) => {
  test.setTimeout(onCi(ciTimeout(70_000))); // (est.)
  await page.setViewportSize({ width: 1600, height: 900 });
  // Cut Off seed 1 loses T006 at tick 3,299 (last measured 2,999): the alert path needs a loss.
  await page.goto('/?scenario=/cut-off.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const landing = () =>
    page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      if (a === null || a === document.body) return 'body';
      if (a.tagName === 'H2') return `h2:${(a.textContent ?? '').trim()}`;
      return a.dataset.testid ?? (a.dataset.panel ? `rail:${a.dataset.panel}` : (a.getAttribute('aria-label') ?? a.tagName));
    });
  const audit: Record<string, string> = {};

  // 1. Layers in Truth: the error lines' checkbox focused, then 1: the Truth group leaves; the Layers heading takes it.
  await page.keyboard.press('2');
  await page.keyboard.press('l');
  await page.getByRole('checkbox', { name: 'Show error line: vehicle to its track' }).focus();
  await page.keyboard.press('1');
  await expect.poll(landing).toBe('h2:Layers');
  audit.layersTruthGroup = await landing();

  // 2. The priority button while its order pends (paused, the input waits for the next tick): aria-disabled, the focus kept.
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    await s.seek(1200);
    const t = window.__skeinStore.getState().curr!.tracks;
    s.select({ kind: 'track', origin: t[0], seq: t[1] });
  });
  await page.getByTestId('high-priority').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('high-priority')).toHaveAttribute('aria-disabled', 'true');
  expect(await landing()).toBe('high-priority');
  audit.priorityPending = await landing();

  // 3. Orders: the pending order's Go to focused; back to 600, a track held there selected, and H (a page shortcut, so no
  //    focus moves): an input before the order's tick branches it away; the Orders heading takes the focus.
  await page.keyboard.press('o');
  await page.getByTestId('order-card').first().getByRole('button', { name: /^Go to/ }).focus();
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    await s.seek(600);
    const t = window.__skeinStore.getState().curr!.tracks;
    s.select({ kind: 'track', origin: t[0], seq: t[1] });
  });
  await page.keyboard.press('h');
  await expect.poll(landing).toMatch(/^h2:Orders/);
  audit.orderBranched = await landing();

  // 4. Alerts: the loss's Acknowledge focused at 3,400, then a seek to 3,000, before the loss: the row leaves; the heading.
  await page.evaluate(async () => void (await window.__skeinStore.getState().seek(3400)));
  await page.keyboard.press('n');
  await page.locator('[data-testid="alert-row"][data-level="alert"]').first().locator('[data-role="ack"]').focus();
  await page.evaluate(async () => void (await window.__skeinStore.getState().seek(3000)));
  await expect.poll(landing).toMatch(/^h2:Alerts/);
  audit.alertVoided = await landing();

  // 5. The zoom pair at its limit (Task 8): Zoom in pressed by the keyboard until spent; the focus stays.
  const zoomIn = page.getByRole('button', { name: /^Zoom in/ });
  await zoomIn.focus();
  for (let i = 0; i < 12 && (await zoomIn.getAttribute('aria-disabled')) !== 'true'; i++) await page.keyboard.press('Enter');
  await expect(zoomIn).toHaveAttribute('aria-disabled', 'true');
  expect(await landing()).toMatch(/^Zoom in/);
  audit.zoomLimit = await landing();

  // 6. A lane jump: the strip's first mark focused and pressed; the jump lands at its tick, and the focus stays on it (F34).
  const mark = page.locator('.strip-marks button[data-tick]').first();
  const tick = await mark.getAttribute('data-tick');
  await mark.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => String(window.__skeinStore.getState().landed))).toBe(tick);
  expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.tick ?? null)).toBe(tick);
  audit.laneJump = await landing();

  console.log(JSON.stringify({ focusAudit: audit }));
  expect(Object.values(audit)).not.toContain('body');
});
```
(The headings' words are the panels' `h2`s as landed; where an `h2` holds a count beside its title, the `toMatch` forms above
allow it. The order card, the alert row and its Acknowledge are M1.5c Tasks 7 and 9's: `order-card`, `alert-row`,
`[data-role="ack"]`. The row carries its own `data-level` (`AlertsPanel.tsx:273`), so path 4 selects
`[data-testid="alert-row"][data-level="alert"]`; a `filter({ has: '[data-level="alert"]' })` finds no row, since `has`
matches descendants only.)

Run: `cd web && npm test -- store lists Symbols furniture && npm run build && npx playwright test e2e/smoke.spec.ts -g "the focus never falls"`
Expected: FAIL: the new helpers are missing; in the audit, path 2 alone (the priority button is `disabled`, so the focus
falls to the page while its order pends). Paths 1, 3, 4 and 6 pin landed behavior; path 5 passes once Task 8 has landed.

- [ ] **Step 2: Implement**

- **Hover kinds** (E9). `store.ts`: `export type Hover = Selection | { kind: 'vehicle'; v: number } | { kind: 'area'; i: number };`,
  `hover: Hover | null`, `setHover(hover: Hover | null)` comparing by `sameHover` (`selection.ts`, beside `sameSelection`).
  `lists.ts`: `ListRow` gains `hover?: Hover`; `trackModel`'s "Not in the picture" rows set `{ kind: 'vehicle', v }`,
  `areaModel`'s rows `{ kind: 'area', i }`, every other row its `select`; `ListPanel.tsx` sets `row.hover ?? row.select`.
  `Symbols.tsx`: `writeSymbols`' `hover` parameter becomes `Hover | null`; its "not the selection's own" check uses
  `sameHover(hover, selection)`; `anchorOf` gains the vehicle kind (the vehicle layer's `e`, `u` + `LIFT_M`, `n`, present
  only in Truth's display frame), so R8's ring draws at the ghost; an area's hover is no symbol (`anchorOf` returns −1).
  `Areas.tsx`: the hovered area's outline draws again over itself in `--control` at `LINE_PX.areaHighOutline` (one line
  object, rebuilt only when the hovered area changes).
- **The hover chevron** (E9). `furniture.ts`: `hoverOutOfSight(x, y, inside)`. `HoverChevron.tsx`: an `aria-hidden`
  element, `pointer-events: none`, never focusable, in `--control`, placed at
  `chevronAt(insetRect(stageBounds), x, y, pieces, CHEVRON_PX)` when the hover's anchor is out of sight, hidden when the
  hover ends; stepped by the stage chrome's step (Task 10 moves that step onto the canvas's frames). `StageChrome.tsx`
  mounts it beside the off-screen chevron.
- **The priority button** (R1). `TrackPanel.tsx:229`: `aria-disabled={button === 'pending' || undefined}` in place of
  `disabled`, and its click returns at once while pending; `app.css`: `.btn.filled[aria-disabled='true']` takes the
  disabled filled button's look. The focus stays on it while its order pends.
- No change to the slot panels' rescues, the card's, or the strip's roving stop: the audit pins them (R1).

Run: `cd web && npm run lint && npm run typecheck && npm test` and the focus audit three times; its timeout re-timed.
Expected: PASS; the audit logs no `body`.

- [ ] **Step 3: The smoke extension**

Extend **lists and instruments: …** (`@heavy`): in Truth, hovering a "Not in the picture" row rings its ghost (a pixel read
at the ghost, or the symbol writer's count); at 1366 × 768, hovering a held row whose track sits under the list shows
`[data-testid="hover-chevron"]`, and leaving the row hides it; hovering an area row asks one frame and brightens its
outline. Re-time it.

- [ ] **Step 4: Commit**

```bash
git add web/src/ui/HoverChevron.tsx web/src/state/store.ts web/src/state/selection.ts web/src/state/store.test.ts web/src/scene/Symbols.tsx web/src/scene/Symbols.test.ts web/src/scene/Areas.tsx web/src/ui/lists.ts web/src/ui/lists.test.ts web/src/ui/ListPanel.tsx web/src/ui/furniture.ts web/src/ui/furniture.test.ts web/src/ui/StageChrome.tsx web/src/ui/TrackPanel.tsx web/src/ui/app.css web/e2e/smoke.spec.ts
git commit -m "feat(web): a hover that always shows: a vehicle not in the picture rings its ghost, an area row its outline, an entity out of sight gets a quiet chevron; the priority button keeps the focus while its order pends; the focus audited path by path against R1"
```
The report gives the bundle delta and the audit's log.

---

### Task 10: Frame hygiene, and the §8.2 probe at M1.5's full scope

Design §7 and notes §8: long animation frames during 16× playback, the frame p95 "with the panels open, a track selected and
trails on, in Relief and in Imagery", `panelUpdateMs`, the basemap switch among the interactions (the first Imagery load
reported apart), and the default cold load's bytes, the worker's fetches included (E15); and M1.5a's carry, the two stage-chrome loops that run every display
frame while the canvas is idle. Review Focus 5.

**Files:**
- Modify: `web/src/ui/{StageChrome.tsx,CursorReadout.tsx,useSampled.ts}`, `web/src/scene/Scene.tsx` (the pointer's update
  call), `web/src/probe/{probe.ts,measure.ts,observe.ts,measure.test.ts,observe.test.ts}`, `web/src/worker/{protocol.ts,
  sim.worker.ts}` and `web/src/transport/types.ts` (the `resources` query), `tools/perf/probe-table.mjs`,
  `web/src/readability.test.ts`, `web/e2e/smoke.spec.ts`, `web/e2e/probe.spec.ts` (it pins `r.probe` to `'m1-5b-1'` at
  `:28`, which becomes `'m1-5d-1'`).

**Interfaces:**
- Consumes: r3f's `addAfterEffect` (the probe already uses it); `view`; `pointer`; the probe's `early`, `playback`,
  `interactions`, `canvasPaint`, `repeat`, `summarize`, `PROBE_VERSION`, `STILL_MS` (1,100 ms after Task 2); the transport's
  `query('memory', 0)` and the worker's answer to it (`sim.worker.ts:289–290`), the pattern the new query follows;
  `RING_BUILD`; the store's `setBasemap` and `imagery`.
- Produces: `chromeFrame` (one after-frame step for the compass, the scale bar, the zoom pair's state and the hover
  chevron) and `cursorFrame` (the readout's), registered with `addAfterEffect`; `loafsDuring(entries, from, to, overMs)`;
  `transferred(entries)`; the worker's `resources` query (`{ name, transferSize, startTime }[]`, its `startTime` on the
  shared epoch clock); `panelCost` (`{ times, updates }`); the probe's `PROBE_VERSION` `'m1-5d-1'`,
  `playback` and `playbackImagery`, `costs.panelUpdateMs`, `costs.longAnimationFrames`, `interaction.basemapFirst` and
  `interaction.basemapSwitch`, `load.transferredBytes`; `probe-table.mjs`'s new rows.

**Key mutants:** a `requestAnimationFrame` loop left in `StageChrome` or `CursorReadout`; the readout not updated on a
pointer move while the canvas is idle; a long animation frame counted from outside the playback window; the threshold
`>= 50` turned `> 500`; the Imagery playback run in Relief; the transferred sum counting a cached resource's encoded size,
or leaving out the worker's entries (2.3 MB of the 4.0);
`panelUpdateMs` timing the read but not the commit.

- [ ] **Step 1: Write the failing tests**

`readability.test.ts`:
```ts
test("no stage chrome runs its own animation-frame loop: the compass, the scale bar, the zoom pair, the hover chevron and the cursor readout step with the canvas's frames and the pointer (render on demand; M1.5a carry)", () => {
  for (const file of ['ui/StageChrome.tsx', 'ui/CursorReadout.tsx', 'ui/HoverChevron.tsx']) {
    const src = readFileSync(join(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect([file, /requestAnimationFrame\(/.test(src)]).toEqual([file, false]);
  }
});
```
`observe.test.ts`:
```ts
test('long animation frames are counted inside the playback window only, over 50 ms, with the worst kept (design §7)', () => {
  const entries = [{ startTime: 90, duration: 80 }, { startTime: 110, duration: 49 }, { startTime: 120, duration: 50 }, { startTime: 130, duration: 61 }, { startTime: 400, duration: 120 }];
  expect(loafsDuring(entries, 100, 300, 50)).toEqual({ over: 1, worstMs: 61 });
  expect(loafsDuring([], 0, 1, 50)).toEqual({ over: 0, worstMs: null });
});
```
(50 ms itself is not over 50: the budget reads "none over 50 ms".)
`measure.test.ts`:
```ts
test("the cold load's bytes: every resource the page and the worker fetched until the network rests, by transfer size and by kind, present kinds only; the imagery none (design §7's ≤ 5 MB; E15)", () => {
  const page = [
    { name: 'http://h/assets/index-a.js', transferSize: 300_000 },
    { name: 'http://h/fonts/plex.woff2', transferSize: 0 },
    { name: 'http://h/tiles/valley-of-fire/context.u16', transferSize: 1_179_648 },
  ];
  // The worker's own resource timing: the WASM, the scenario, the tile and the roads load there (sim.worker.ts).
  const worker = [
    { name: 'http://h/assets/skein_wasm_bg-x.wasm', transferSize: 216_000 },
    { name: 'http://h/valley-watch.json', transferSize: 4_000 },
    { name: 'http://h/tiles/valley-of-fire/height.u16', transferSize: 2_097_152 },
    { name: 'http://h/tiles/valley-of-fire/roads.json', transferSize: 17_822 },
  ];
  expect(transferred([...page, ...worker])).toEqual({ total: 3_814_622, byKind: { script: 300_000, font: 0, tile: 3_294_622, wasm: 216_000, scenario: 4_000 }, imagery: 0 });
  expect(transferred([{ name: 'http://h/tiles/valley-of-fire/imagery-sw.jpg', transferSize: 360_000 }])).toEqual({ total: 360_000, byKind: {}, imagery: 360_000 });
});
```
(A transfer size of 0 is a cached resource: it counts as 0, which is what this visit transferred; the probe runs from a cold
cache, as its spec arranges.)
`smoke.spec.ts`, **paused and still, …**: an init script counts `requestAnimationFrame` calls
(`addInitScript(() => { const w = window as unknown as { __rafCalls: number }; const raf = window.requestAnimationFrame.bind(window); w.__rafCalls = 0; window.requestAnimationFrame = (cb) => (w.__rafCalls++, raf(cb)); })`);
in one still window of 2 s with the pointer off the stage, the count rises by at most 4 (the labels' owed frame and its
echo), where today's two chrome loops add about 240.

Run: `cd web && npm test -- readability observe measure`
Expected: FAIL (two loops; the helpers missing).

- [ ] **Step 2: Move the chrome onto the canvas's frames**

`StageChrome.tsx`: the compass, scale bar and zoom pair's step (and Task 9's hover chevron) becomes `chromeFrame()`,
registered once with `addAfterEffect` (r3f's after-frame effect, which runs only when the canvas draws, under SkeinCanvas
as under r3f's own canvas) and removed on unmount; its early outs on unchanged values stay. A camera move draws a frame, so
the chrome follows it; a still canvas runs nothing. `CursorReadout.tsx`: its step becomes `cursorFrame()`, registered the
same way, and also called from `Scene.tsx`'s `onPointerMove` after it writes `pointer` (a pointer move over a still map
draws no canvas frame, and the readout must still follow it), and on `pointerleave` (a dash). Each comment says which
events step it.

- [ ] **Step 3: The probe**

- `observe.ts`: when the browser supports `long-animation-frame` (Chromium), observe it buffered into `early.loafs`
  (`{ startTime, duration }`), as the long tasks are; `supported` lists it.
- `measure.ts`: `loafsDuring` and `transferred` (Step 1's), pure. `transferred` sums every entry's `transferSize`, and by
  kind, a key only for a kind present: `.js`/`.css` as `script`, `.wasm` as `wasm`, `.u16`, `roads.json`, `context.json` and
  `tile.json` as `tile`, `.woff2` as `font`, a scenario's `.json` as `scenario`, the rest as `other`; `imagery*` files go to
  `imagery`, apart from `byKind`.
- `worker/protocol.ts`, `transport/types.ts`, `sim.worker.ts`: a `resources` query beside `memory`, which the worker answers
  with its own `performance.getEntriesByType('resource')` as `{ name, transferSize, startTime: performance.timeOrigin +
  startTime }`.
- `useSampled.ts`: each sample that changes its value stamps `performance.now()`; a layout effect after the commit records
  the time since into `panelCost` (`{ times: Float32Array, updates }`, the `labelCost` pattern): the read, the render and the
  commit of every rate-limited panel update.
- `probe.ts`: `PROBE_VERSION` `'m1-5d-1'`. Before 16× playback the probe opens the list on Tracks and selects the first held
  track (its card opens; trails are on by default), as design §7's row says; `playback` also returns
  `costs.longAnimationFrames` (`loafsDuring` over the run's window) and `costs.panelUpdateMs` (`summarize` of `panelCost`'s
  samples in the window). It then switches to Imagery (`setBasemap('imagery')`), timing from the call to the first canvas
  paint after `imagery` lands (`interaction.basemapFirst`, the first load, reported apart), runs the same playback again as
  `playbackImagery`, and times five switches back and forth from the call to the next canvas paint
  (`interaction.basemapSwitch`, through `repeat`). `load.transferredBytes`: after the load watch, the probe waits for the
  context ring's build (`RING_BUILD`) and then for two seconds in which neither side starts a resource, asks the worker for
  its entries (`resources`), and sums both lists with `transferred`: the cold load is everything fetched until the network
  rests after the first frame, before the probe acts.
  `DEFINITIONS` describes each new figure.
- `probe-table.mjs`: rows for the frame p95 and long animation frames in each basemap, `panelUpdateMs`, the two basemap
  figures and the cold load's bytes, printed against design §7's targets.
- **The light probe and CI** (landed at `d1c2893`): the light run keeps loading, playback and memory (`probe.ts:648–650`),
  and `e2e/probe.spec.ts` runs it on CI on Test Ridges (`?scenario=/test-ridges.json&seed=1&probe=light&coverWait=30`),
  whose tile has no imagery beside it. Whichever of the new steps the light run takes, on a terrain without imagery the
  Imagery figures (`playbackImagery`, `basemapFirst`, `basemapSwitch`) are null with the reason, never a wait for a drape
  that cannot land. Test Ridges has no context ring either (`probe.spec.ts` expects `r.load.contextRing` null), so
  `load.transferredBytes`' wait for `RING_BUILD` ends at once on a terrain without one. `probe.spec.ts`'s pin moves to
  `'m1-5d-1'`, and it checks the new fields the light run fills. The spec runs in the `after` project on CI's shard 2, already the slowest as projected (18.3
  min est., the probe spec 20.1 s here), so its new time goes into Task 11's placement.

Run: `cd web && npm run lint && npm run typecheck && npm test`, then the light probe once for shape:
`npm run build && PERF=1 npx playwright test --grep @perf --headed` (the timed run is Task 11's, on a quiet machine).
Expected: PASS; the result carries every new field; `probe-table.mjs` prints them.

- [ ] **Step 4: Commit**

```bash
git add web/src/ui/StageChrome.tsx web/src/ui/CursorReadout.tsx web/src/ui/useSampled.ts web/src/scene/Scene.tsx web/src/worker/protocol.ts web/src/worker/sim.worker.ts web/src/transport/types.ts web/src/probe/probe.ts web/src/probe/measure.ts web/src/probe/observe.ts web/src/probe/measure.test.ts web/src/probe/observe.test.ts tools/perf/probe-table.mjs web/src/readability.test.ts web/e2e/smoke.spec.ts web/e2e/probe.spec.ts
git commit -m "perf(web): the stage chrome steps with the canvas's frames and the pointer, so a still page runs no animation-frame loop; the probe at M1.5's scope: long animation frames and the frame p95 at 16x in Relief and Imagery with a card open, panel updates, the basemap switch, the cold load's bytes, the worker's included"
```
The report gives the bundle delta and the light probe's shape.

---

### Task 11: The close's measurements: the gates, the budgets, the five-second answers, the captures, the readability re-audit (controller-run)

Notes §10's M1.5d exit criteria and design §1's first criterion. The controller runs this task (OD40: a controller-run
task gets a diff check and the gates); its code edits are test-only, except `ci.yml`'s figures and the auditor's prompt.

**Files:**
- Modify: `web/e2e/capture-m1-5.spec.ts`, `.claude/agents/readability-auditor.md`, `.github/workflows/ci.yml` (its shard
  figures always; its matrix only if Step 5 moves tests or adds a runner; the `alert-logs.mjs --check` step is landed,
  SYNC C5e, `ci.yml:39–42`); any capture spec Step 6 fixes (the `capture-m1d.spec.ts` strip hover is landed, SYNC C5f).
- Create: `docs/perf/m1-5/{d-desktop.json,d-desktop-uncapped.json,d-measurements.md,d-five-seconds.json}`.

**Interfaces:**
- Consumes: every task above; SYNC C3's `c-alerts.json` and C5's `c-measurements.md`, `c-desktop.json` and the CI figures,
  all landed at `d1c2893` (C5a–C5g; no fallback runs); the Bundle constraint's loop; Task 10's probe (`m1-5d-1`) and
  `probe-table.mjs`; `capture-m1-5.spec.ts`'s `openAt(page, width, height, tick, query = 'seed=1')` (`:87`) and `still`.

- [ ] **Step 1: The five-second screenshots and their answers, read before the visit (E10)**

`capture-m1-5.spec.ts` gains:
```ts
test('@capture d-five-seconds: Valley Watch seed 1 at T+01:00 and T+05:10, with the answers the screen gives (design §1 criterion 2; OD26)', async ({ page }) => {
  test.setTimeout(240_000);
  const answers: Record<string, { custody: string; trouble: string; swarm: string[] }> = {};
  for (const [name, tick] of [['0100', 600], ['0510', 3100]] as const) {
    await openAt(page, 1600, 900, tick);
    await still(page);
    await page.screenshot({ path: join(OUT, `d-five-seconds-${name}.png`) });
    const custody = [await page.getByTestId('custody').innerText(), await page.getByTestId('custody-breakdown').textContent({ timeout: 1000 }).catch(() => null)].filter(Boolean).join(' · ');
    const first = page.locator('.list-group[aria-labelledby="list-group-attention"] .list-row').first();
    const trouble = (await first.count()) > 0 ? (await first.innerText()).replace(/\s+/g, ' ') : 'nothing flagged';
    // Where the swarm works: the areas with three or more drones inside, as the Areas list counts them.
    await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().setListPanel('areas'));
    const rows = await page.locator('.list-slot[data-panel="areas"] .list-row').evaluateAll((els) => els.map((el) => ({ name: el.querySelector('.name')?.textContent ?? '', inside: Number((el.querySelector('.aside')?.textContent ?? '0').split(' ')[0]) })));
    answers[name] = { custody, trouble, swarm: rows.filter((r) => r.inside >= 3).map((r) => r.name) };
    await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().setListPanel('tracks'));
  }
  writeFileSync(join(OUT, 'd-five-seconds.json'), `${JSON.stringify({ scenario: 'valley-watch', seed: 1, answers }, null, 2)}\n`);
  console.log(JSON.stringify(answers));
});
```
(`openAt` is the spec's helper, its `?epoch=` landed with M1.5c's close-out (C5b, `94882e6`); a row's name element is the
class `ListPanel`'s `Row` renders (`.name`, `.aside` "N inside", `ListPanel.tsx:360–369`); `setListPanel` is the store's,
and the spec's `Store` type (`:20–39`) gains it.) Run it; copy `web/captures/m1-5/d-five-seconds.json` to
`docs/perf/m1-5/d-five-seconds.json`. Cross-check the T+05:10 trouble against `c-alerts.json`'s `queueAt0510` (SYNC C3,
landed: counted 0, worst none, nothing under Active, `nothingFlagged` true): "nothing flagged" exactly when it counts 0 and
lists no entry; any difference is a finding before the visit. The one landed way they can differ: the Tracks list's Needs
attention takes a track stale by its age at 10 s, before its queue entry opens 10 s later (`lists.ts:124–128`, M1.5c
`e8da7be`), so a stale row there with an empty queue is that on-delay, still settled before the visit, never by hand.
Expected (OD26, est.): custody `5/12 held` at T+01:00 and `11/12 held` at T+05:10 (`11/12 held · 1 untracked` in M1.5c's
`a-five-seconds-1600`), each with its breakdown; trouble "nothing flagged" at T+05:10 (`queueAt0510`), and as measured at
T+01:00. **A second reader** (the controller, or a fresh agent given only the two screenshots and the JSON) confirms each
answer against its screenshot before the file is committed: these are criterion 2's expected answers. (The fallback for a
missing `c-alerts.json` is moot: it is committed, `0fc3197`.)

- [ ] **Step 2: The readability auditor's prompt, brought to M1.5 (E11)**

`.claude/agents/readability-auditor.md`: its run lists the Imagery scenes and the 1472H block among the `@readability`
tests, the captures under `web/captures/m1-5/` beside `m1c/` and `m1d/`, and axe's count of states (nineteen after Task 5:
M1.5c's close left eighteen, `9bf0592`; the prompt, last brought up to date at M1.5a, still says eight); its judging table adds design §1 criterion 1's checks (the slot maps, the banner at both edges, font coverage,
label bounds, axe on every new panel) and, under rule 1, "the Imagery scenes: hue nowhere, the drape below every symbol";
its five-second section reads `d-five-seconds-0510.png` as well as `one-unheld.png`. No vendor name.

- [ ] **Step 3: The standing gates**

Check the machine's load first (the interference guard). From the repository root:
```bash
git diff --quiet 5d7f969..HEAD -- crates && echo "engine untouched"
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py && bash tools/parity/parity.sh && bash tools/metrics/summaries.sh --check
node tools/fixtures/alert-logs.mjs --check
cargo build --release -p skein-cli && ./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80
node tools/perf/wasm-tick.mjs scenarios/valley-watch.json
cd tools/terrain && python -m unittest test_build_tile && cd ../..
cd web && npm run wasm && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke
READABILITY=1 npx playwright test --grep @readability --workers=1
npx playwright test e2e/a11y.spec.ts --no-deps
```
Expected: everything passes; `engine untouched`; nothing under `docs/metrics/` changes; the alert logs' fixtures up to date
(M1.5c's CI gate, SYNC C5e: `up to date (14 + 19 + 27 + 5 + 7 events)`); custody unchanged from M1.5c's close (mean
0.8329614583333333, `c-measurements.md`, Step 2); parity's eight final digests M1.5c's; the readability suite's reference scenes and the 27 Imagery scenes with `outside`, `underChrome`, `overlaps`,
`closePairs` and `hiddenHigh` 0, `fewestFriendlyPx` ≥ 40 and every drone's edge ≥ 3:1; axe 0 in every state; the WASM
tick ≤ 3 ms.

- [ ] **Step 4: The budgets on the desktop (design §7)**

On a quiet machine:
```bash
cd web && npm run build
for f in $(grep -oE 'assets/[^"]+\.(js|css)' dist/index.html | sort -u); do printf '%s ' "$f"; gzip -c "dist/$f" | wc -c; done
gzip -c src/wasm/pkg/skein_wasm_bg.wasm | wc -c
PERF=1 npx playwright test --grep @perf --headed
cp captures/perf/probe-desktop.json ../docs/perf/m1-5/d-desktop.json
cp captures/perf/probe-desktop-uncapped.json ../docs/perf/m1-5/d-desktop-uncapped.json
node ../tools/perf/probe-table.mjs ../docs/perf/m1-5/a-desktop.json ../docs/perf/m1-5/b-desktop.json ../docs/perf/m1-5/c-desktop.json ../docs/perf/m1-5/d-desktop.json
```
(The loop sums every file `dist/index.html` loads at start; with the one-start-chunk build check, that is the whole start
load, so a lazy import reaching three.js would show.) `dist` is
built from the measured commit with the tracked tree clean (`buildCommit` without `-dirty`); a timed run with a `cargo`,
`rustc`, `skein`, `clippy-driver` or `wasm-pack` process in its window is discarded.
Expected, each against design §7:

| Budget | Target | Where |
|---|---|---|
| Frame p95 at 16×, the list open, a track selected, trails on | ≤ 16.7 ms in Relief and in Imagery | `playback`, `playbackImagery` |
| Long animation frames during 16× playback | none over 50 ms, in both | `costs.longAnimationFrames` |
| Label and panel updates, p95 | ≤ 1 ms and ≤ 2 ms | `costs.labelUpdateMs`, `costs.panelUpdateMs` |
| Interaction | visible ≤ 100 ms, INP ≤ 200 ms, fly-to within 400 ms; a basemap switch after the first ≤ 100 ms; the first Imagery load reported | `interaction.*`, `basemapSwitch`, `basemapFirst` |
| TTI · LCP · layout shift | ≤ 3 s · ≤ 2.5 s · ≤ 0.1 | `load.*`, beside the scene canvas's start-up figures (C5d, landed: `c-measurements.md`'s "Start-up after Task 7a", first frame on screen 182, 189 and 209 ms, the first canvas frame 298, 298 and 334 ms) and M1.5c's probe, which ran loaded (first frame 242.5 ms, LCP 380 ms, TTI 651.09 ms; its release note leaves the quiet start-up re-measure to this run) |
| Fonts · context · imagery | ≤ 250 KB · ≤ 1.2 MB · ≤ 1.6 MB, the imagery fetched only on a switch | `budgets.test.ts`'s logs; `load.transferredBytes.imagery` 0 |
| Default cold load | ≤ 5 MB transferred, the worker's fetches included | `load.transferredBytes.total` (E15) |
| Main bundle, gzipped | ≤ 404,732 B (OD31) | the loop above |
| WASM · engine tick · seek | ≤ 1.5 MB gz · ≤ 3 ms · ≤ 500 ms | `gzip`, `wasm-tick.mjs`, `seeks` |
| Laptop · phone | reported only if the owner runs the probe (D8) · best-effort | `?probe=1` / `?probe=light` |

Record every figure, with its command, time and output line for line, in `docs/perf/m1-5/d-measurements.md` (the form of
`measurements.md`): the probe table, the bundle per task (the reports), the imagery's quality and bytes (Task 1), the
readability sweep's time per `@readability` test, quiet and loaded (with the Imagery scenes, Task 5's checkpoint), the
focus audit's log (Task 9), the 1472H block's figures (Task 5), the idle rAF count (Task 10), R2's measured strip widths
(Task 7), and the CI figures (Step 5). A miss
of a gated budget goes to the controller before the notes are written: the first remedy is the code; raising a ceiling is
the owner's call.

- [ ] **Step 5: CI's shards, and the alert-log check**

SYNC C5e is landed (`5d295b2`): `ci.yml`'s parity job runs `node tools/fixtures/alert-logs.mjs --check` after
`parity.sh` (`:39–42`). Nothing to add.

**Where M1.5c left the shards.** Four web runners: `--shard=1/3` to `3/3` of the untagged tests, and `--grep @heavy`
(`ci.yml:88–101`). At M1.5c's close they project to 16.5, 18.3 (with the unit checks and the `after` project: axe and the
probe spec), 17.4 and 13.9 min (est., local × 5.5 on a loaded machine, plus setup: `c-measurements.md`, "CI's shards"):
past about 15 min on three of four, and no order of the tests across four runners fits (576.1 s of tests at 15 min against
643.9 s). M1.5c's release note says this criterion is not met; the owner chose (2026-10-04) to measure the shard times on
M1.5c's PR first, and to add a fifth runner only if a real shard passes about 15 min. M1.5d adds one page load (the focus
audit, `@heavy`, so shard 4) and lengthens several smoke tests (Tasks 2–10: the three lenses, paused and still, the
context ring, the cursor readout, the laptop's strip, the alerts test, lists and instruments) and the probe spec (Task 10,
shard 2's `after` project).

So this step starts from **the PR's measured times** (each shard's list-reporter log in M1.5c's PR's CI run, the matrix
then in force, and the owner's decision taken there), never from the projections alone. M1.5d's added time, measured
locally on one worker, is placed on those measured shards at the ratio the PR's logs show between CI and local times
(about 5.5 by M1.5b's measure). If a shard passes about 15 min, rebalance by time (move tests across the `--shard` span
boundaries by their order in `smoke.spec.ts`, or tag a heavy test `@heavy`, or untag the focus audit), and list every shard
again (`--list`: every test in exactly one shard). If no rebalance brings every shard under about 15 min, a web runner is
added only as the owner's decision at M1.5c's PR allows, and either way it is **flagged for the owner at M1.5d's PR**, with
the measured times. `ci.yml`'s comment gives the new figures, measured or projected and saying which, and cites
`d-measurements.md`.

- [ ] **Step 6: The captures**

Run `cd web && npm run build && CAPTURE=1 npx playwright test --grep @capture --workers=1`: every `a-*`, `b-*`, `c-*` and
`d-*` capture is retaken with its fixed DTG, each fixed with the smallest test-only edit if the new chrome moved what it
clicks (`capture-m1d.spec.ts`'s strip hover already walks the Tracks lane at its `laneBox`, SYNC C5f, `94882e6`; M1.5c's
run took 40 captures in 10.7 min, `c-measurements.md`, Step 4). Open the four `d-*` captures, the two five-second shots and the retaken `a-five-seconds-*` and check them by eye.

- [ ] **Step 7: The readability re-audit (design §1 criterion 1)**

Dispatch a fresh `readability-auditor` (Step 2's prompt) at the measured commit: "Audit Skein's operator view at <commit>
against all nine rules of main §9, with M1.5's added checks (design §1 criterion 1), the reference scenes and the Imagery
scenes; report the 1472H block for information." The pass rule: every rule passes, its automated checks green and no
screenshot showing a violation; "not checked" is not a pass. A failing rule or a defect becomes a controller-added fix task
(Task 11a): each defect red-first, then the failing check re-run, then the auditor resumed on the fix. Its verdict table
goes into the release note (Task 13). Its five-second answer is compared with `d-five-seconds.json`.

- [ ] **Step 8: Commit**

```bash
git add web/e2e/capture-m1-5.spec.ts .claude/agents/readability-auditor.md .github/workflows/ci.yml docs/perf/m1-5/d-desktop.json docs/perf/m1-5/d-desktop-uncapped.json docs/perf/m1-5/d-measurements.md docs/perf/m1-5/d-five-seconds.json
git commit -m "test(m1.5d): the close's measurements: design §7's budgets in full on the desktop, the five-second answers read before the visit, every capture retaken, CI's shards, the readability auditor at M1.5's scenes"
```
Add any capture spec Step 6 fixed by name.

---

### Task 12: The extended five-second test, the cold visitor and the design review (controller-run)

Design §1's criteria 2, 3 and 4; notes §9's design review; E10, E11. The controller dispatches both agents fresh and keeps
their full reports outside the repository, as M1d's visit was kept; the release note quotes the five-second conclusions and
the verdict tables, with any vendor name an agent wrote replaced by "a commercial C2" (OD34).

**Files:**
- Create: `.claude/agents/design-reviewer.md`.

**Interfaces:**
- Consumes: Task 11's build, captures and `d-five-seconds.json`; design §1, §4.13, Appendix A, Appendix B; the `cold-visitor`
  agent (`.claude/agents/cold-visitor.md`).

- [ ] **Step 1: Serve the app and the screenshots' pages**

From the measured commit: `cd web && npm run build && npx vite preview --port 5191 --strictPort` (in the background). In the
session's scratchpad, a folder holding `d-five-seconds-0100.png`, `d-five-seconds-0510.png` and two pages, one per
screenshot, so each fills the visitor's 1600 × 900 window at its own size: `screenshot-1.html` (the T+01:00 shot, captioned
only "Screenshot 1", with a link "Next screenshot") and `screenshot-2.html` (the T+05:10 shot, "Screenshot 2", with a link
"Open the app" to `http://localhost:5191/?seed=1`); serve them with `python -m http.server 5192` from that folder. Nothing
of this is committed. The controller stops both servers when the visit ends.

- [ ] **Step 2: The cold visitor (criteria 2 and 3)**

Dispatch a fresh `cold-visitor` with one URL, `http://localhost:5192/screenshot-1.html`, and these words before its own
visit: "The page shows a screenshot of an app, and links to a second one. For each screenshot, before you go on, write: how
many vehicles are held, which one, if any, is in trouble, and where the swarm is working. Then follow the second page's link
and visit the app as your instructions say." Score:
- **Criterion 2:** for each screenshot, the visitor's three answers against `d-five-seconds.json`: *held* matches when it
  gives the custody figure's held count and the declared count (or the breakdown); *trouble* matches the first
  Needs-attention row's track, or "nothing flagged" when that is the recorded answer ("none", "nothing", "all held" match
  it); *where* matches when it names every recorded area, by name or by an unambiguous place, and no area with fewer than
  three drones. All three in both screenshots, or the criterion fails.
- **Criterion 3:** the visitor's confusions are read for cold-visitor items #2 (track numbers), #6 (untracked vehicles
  nearly missed), #7 (event jumps naming unlabeled drones) and #14 (the empty left fifth, labels outside the frame): none
  raised again. #1 (no coverage layer) is not expected resolved; its slot is design §6's Picture row, M2's, and the record
  says so.
A miss is a finding: a defect becomes a controller-added fix task (Task 12a, red-first), and a reading that needs a taste
change goes to the owner. The visitor is never re-briefed toward the answer; a re-run after a fix is a fresh visitor.

- [ ] **Step 3: The design reviewer's prompt (E11)**

Create `.claude/agents/design-reviewer.md` (tools: Read, Glob, Grep; reports only, never edits the repository):
```markdown
---
name: design-reviewer
description: Reviews Skein's operator view against design Appendix A's traits of a professional C2 console, from the committed captures. Start a fresh instance for each review and give it the capture list. It scores each trait met, partial or missing with a capture for each verdict, checks design §4.13's list, and answers the design questions it is given. Reports only; never edits the repository.
tools: Read, Glob, Grep
model: inherit
---

You review the design of Skein's operator view (`docs/specs/2026-09-29-m1-5-c2-frame-design.md`) against its Appendix A,
the traits of a professional C2 console, each with M1.5's target. You report; you never fix.

## Inputs
- Design Appendix A (the traits and targets), §4.13 (what Skein keeps as its own, and what it never uses), §1 criterion 4.
- The captures you are given, under `web/captures/m1-5/` (and `m1d/` where named). Open every one with Read.
- The design questions you are given, each with its evidence.
- You may view private reference images whose path the dispatch gives you. Never copy them, never cite them as files,
  and never name their source; cite only Skein's own captures.

## Judge
For each trait: met, partial or missing, against its target. A partial names its deferred piece and milestone, as
Appendix A does. A verdict without a capture is not given. Then check §4.13's right-hand column against every capture.
Then answer each question: keep, or change (the change, and why, in one or two sentences).

## Report
1. A table: trait, target, verdict, capture, what the capture shows.
2. §4.13: clean, or each breach with its capture and where in it.
3. The questions, each answered.
4. The pass rule (design §1 criterion 4): every trait at its target, every partial with its deferred piece and milestone,
   §4.13 clean. Say pass or fail, and why.
```

- [ ] **Step 4: The design review (criterion 4)**

Dispatch a fresh `design-reviewer` (opus) with: every `a-*`, `b-*`, `c-*` and `d-*` capture and the two five-second
shots; the path of the private reference images (in the dispatch only); and these questions, each carried here from an
earlier slice:
- **Q1** The exercise boundary against the mission-area outlines: 4.01:1 against a weight-1 outline's 3.39:1 and below a
  weight-2's (`readability.test.ts` pins the order). Keep, or should the boundary out-contrast every area?
  (`a-boundary-truth`, `a-five-seconds-1600`)
- **Q2** SHORT's flash: `1 OF 2` from the first short tick, its alert at 10 s; 74 short spells in 17 runs, median one
  tick. OD41's D7 settles it for M1.5 (no dwell; M2d removes the single-tick custody dips): record how it reads.
  (`c-handover-4x`, `c-alerts`; `c-alerts` is a patrol world, Q13)
- **Q3** The footprint over the ground it is drawn on (D11): the outline at 60 % now 4.87:1 and visibly brighter, the ring at
  40 % 3.07:1, 1.58:1 apart; and a single-cell ring of about 7 px, which may read as a point mark. (`b-footprint`)
- **Q4** Trails over Imagery and shaded slopes: the fade and the dim mix toward one ground; a stale trail's newest part
  against a fresh trail mid-fade measured 1.02:1, a stale trail's floor on lit terrain 1.19:1; and M1.5c Task 12's
  dead-reckoned tail, dotted in the stale ink, inherits that 1.19:1 floor, so it is faint at the default zoom (re-confirmed
  in M1.5c's `c-measurements.md` and release note). (`d-imagery-selected`, `b-trails-4x`)
- **Q5** Near a symbol, the trail and the speed leader together: does the direction of travel read? (`b-trails-4x`,
  `d-imagery-selected`)
- **Q6** The Drones list's guard row (`guard 5 s ago · holding T039`), cut at 272 px: shorten its words, or keep the cut with
  the whole row on its tooltip? No committed capture shows a guard (Valley Watch records none); the reviewer reads the row's
  text in `ui/lists.ts` against the slot's width.
- **Q7** At 1366 × 630: the north-west corner tick behind the lens bar, and the open list pushing the lens bar 272 px in so
  more drones sit under it. (`a-five-seconds-1366x630`)
- **Q8** The draw tool's pointer is the system's crosshair cursor (`Scene.tsx`), against F7's "no crosshair anywhere".
  Keep (a precision pointer while placing a vertex), or a neutral cell cursor?
- **Q9** The grid's ink, 1.67:1 on lit terrain, between the contours and the roads (D3): unobtrusive and still legible?
  (`d-grid`)
- **Q10** The Imagery drape's tone (a fixed stretch, gamma 1.5, inside Relief's range): does the map recede behind the
  symbols? Tuning is M7's (TR7). (`d-imagery-1600`, `d-imagery-1366`)
- **Q11** The untracked ghost's bold state flaps at 16× (bold and thin about three times a second, the evaluator's 5 s
  custody age; M1.5c Task 11's review). OD41's D7 leaves it for M2d's engine fix, with no display dwell in M1.5; the lens
  bar's count beside it no longer flickers (Task 2). Record how it reads. (`c-truth-ghosts`; the Truth pass at 16×)
- **Q12** The Truth lens bar reserves the width of its longest count text, so in Truth it shows a blank space when nothing
  is hidden (M1.5c Task 11, Review Focus 3's no-resize rule). Keep the reserve, or collapse it with a ruling on the resize
  loop it prevents? (`c-truth-ghosts`, `c-layers`)
- **Q13** The alerts capture is a patrol world (M1.5c Task 16's finding; its final review's m-8, cold-visitor notes).
  `c-alerts` (and `c-lost-track`) show Test Ridges seed 16 at tick 2,904, because no seed of Valley Watch or Cut Off holds
  an active loss, an acknowledged entry and a cleared one at once. So the shot shows the patrol flood, Unheld rows that
  the alert count reports as a known limit (Test Ridges 8.6 per 10 min, reported, not gated; custody demand from tasking
  is M3's), and the strip's figure reads `0/4 held` in amber. In the panel, the head's `ALERTS 4` (the bell's
  unacknowledged count, `alerts-count`) stands just above `ACTIVE 8` (the section's rows), two counts that read alike,
  and T004 appears three times under Active. The five-second scene is clean (`a-five-seconds-1600`). Should the alerts
  capture use a custody world (and which scene, given no single one holds all three states), and should the head's count
  and the section's count be told apart (words, placement, or one of them dropped)? (`c-alerts`, `c-lost-track`)
- **Q14** `c-layers` leaves the Truth group below the panel's fold at 900 px (M1.5c Task 16's finding): the shot shows
  Basemap and Picture only, though the capture is named for the Truth group. Retake it scrolled to the Truth group, or
  taller, or keep it and add a second shot? (`c-layers`)
- **Q15** `c-lanes`' Orders lane is empty (M1.5c Task 16's finding): Valley Watch's run has no operator input, so no capture
  shows an order's tick in its lane (the smoke tests check it). Should a capture send an order first, as `c-orders` does,
  so the three lanes each show a mark? (`c-lanes`, `c-orders`)
- **Q16** One name, two sets (M1.5c's final review, m-7): the legend's Needs-attention row says the triangle means
  "unheld at once, short of its slots for 10 s, or stale" (`layers.ts:120`), but the Tracks list puts a newly unheld track
  under "Not yet held" until 10 s (`lists.ts:167`, `:205–208`), so the same words name two different sets. Should the
  legend and the list's groups share one vocabulary, and which side changes? (`c-layers`; the Tracks list in
  `b-track-card` and `b-search`; the reviewer reads the two texts in `ui/layers.ts` and `ui/lists.ts`)

The pass rule is Step 3's. Expected scores (Appendix A's targets): L1, L2, L4, L5, L6, L11, L12 and L14 met; L3, L7, L8,
L9, L13 and L15 partial with their deferred pieces (drone freshness M2; drone staleness M2; per-entity history M7; receipts
M2b and acceptance M3; measure M3 and Follow M7; team coverage by age M2); L10 missing (planned, M3). A trait short of its
target is a finding, never a reason to change the claim. A defect becomes a controller-added fix task (Task 12a,
red-first); an answer that changes a taste choice goes to the owner, batched.

- [ ] **Step 5: Commit**

```bash
git add .claude/agents/design-reviewer.md
git commit -m "docs(agents): the design reviewer: design Appendix A's traits scored from the committed captures, §4.13 checked, the carried design questions answered"
```

---

### Task 13: The notes: the spec amendments M1.5d owns, M1.5d's release note, the M1.5 study note, the roadmap (docs; controller-checked)

Design §10 and notes §12 for what M1.5d builds; notes §9's close ("a release note per slice … one study note"); the
roadmap at M1.5's close. Every number is copied from Tasks 1–12's records, truncated, never rounded up. Nothing is quoted
from the private ledgers, the standards audit or the reviews; no vendor name.

**Files:**
- Modify: `docs/specs/2026-09-24-skein-design.md`, `docs/specs/2026-09-29-m1-5-c2-frame-design.md`,
  `docs/specs/2026-09-29-m1-5-c2-frame-build-notes.md`, `docs/study/m1-5-c2-frame.md`, `docs/roadmap.md`, `CLAUDE.md`.
- Create: `docs/releases/m1-5d.md`.

- [ ] **Step 1: The amendments**

Main spec:
- **§7.2**, the basemaps as built: "Relief, the hillshade and contours, is the default; Imagery is USDA NAIP 2022 as
  luminance only, its fixed stretch drawn inside Relief's range so every symbol keeps its contrast, contours off by default;
  `B` switches. An MGRS grid (1 km, 100 m when close) is optional on the map, off by default."
- **§8.1:** "the imagery header test (one gray component, its size, its checksums), the focus audit, and a report-only
  MIL-STD-1472H block in the readability suite".
- **§8.2:** rows for long animation frames (none over 50 ms during 16× playback), the frame p95 in Imagery, the imagery
  (≤ 1.6 MB, fetched only on a switch) and the default cold load (≤ 5 MB, the worker's fetches included), each "met at
  M1.5d" with its figure. (The reference-hardware sentence under OD35 is landed, SYNC C4: main §8.2, `:692`, M1.5c
  `a171864`; nothing to add.)
- **§9 rule 7** (D4): "Changing values update at a limited rate so they do not jitter: text figures once a second, the clock
  four times a second; the views that move geometry or keep labels clear refresh twice a second."
- **§10:** the data line adds "USDA NAIP 2022 imagery (public domain)" (it lacks it today, `:769` at `d1c2893`).

M1.5 design:
- **§3.2**, "What else changes": the strip's crowding rule (R2) in its own words: the exercise name truncates first, to an
  80 px floor; then the message rate folds into the fleet's tooltip; then (M2a) the Mesh readout compacts, then takes its
  icon-only form (the glyph and the count of groups out, its words on its tooltip and live region); the bell, `T+`
  and the DTG never drop; with the measured widths and the test widths.
- **§4.3**, the cursor readout: `11S QA 2231 3450 · 612 m MSL`; the alerts segment (as M1.5c Task 15 left it, "a bell in the
  worst unacknowledged level's token, and the count") gains "and that level's shape (the square or the triangle)" (Task 7).
- **§4.4**, the Imagery row as built: plain luma in four 2048 px tiles at 2.5 m, `imagery.json` beside the tile (E2), the
  quality searched to 1.5 MB (73, 1,473,124 B, or as measured), the stretch and gamma in the shader into Relief's range
  (E1, D2), R8 textures, fetched on the first switch, a failed load keeping Relief; the Instruments row: "an optional MGRS
  grid, 1 km and 100 m when close, on the map, its figures placed by the label solver at the lowest priority (D3)".
- **§4.11**, the Basemap group as built (the Relief or Imagery control, the grid row).
- **§10.3 As built in M1.5d**, a new section after §10.2 in its style (a sentence or three a bullet, each with its
  commits): the imagery and its tone (E1–E5); contours per basemap (E6); the grid (E7); Go to (E8); hover kinds and the
  hover chevron (E9); the one focus rule and its audit, with the priority button `aria-disabled` while pending (E12, R1);
  text figures at 1 Hz and queries at 2 Hz (D4, E13); the Truth count at the figures' rate (D7); the strip's crowding rule
  and the bell's shape (R2); the footprint over the ground (D11), the zoom pair at its limits, `m MSL`, roads and outlines in
  paint order, the pressed states and the rate menu's border (Task 8); the frame hygiene and the cold load measured on both
  sides (E15); the four pass checks' outcomes.

Build notes:
- **§6**, Imagery as built: the request, the scenes recorded, plain luma, the tone in the shader, `imagery.json` (E2),
  the quality rule (E3); "records the quality in tile.json" goes.
- **§8**, the probe's new measures as built (`m1-5d-1`).
- **§9**, the Imagery scenes (27, which ticks and viewports), the focus audit and the 1472H block.

Check: `grep -nE "quality in tile\.json|M1\.5d adds the imagery|slice [0-9]+ of 4" docs/specs/*.md || true` prints nothing.

- [ ] **Step 2: The release note**

Create `docs/releases/m1-5d.md`:
1. **Headline:** design §8's M1.5d sentence; the last of M1.5's four slices; whether M1.5 passes its four checks.
2. **What changed**, a short paragraph each: Imagery (D1, D2, E1–E6; the drape's permanent cost in the git pack, stated as
   D1 states it); the two rates and the Truth count (D4, D7); the grid (D3); Go to; the strip's crowding rule and the bell
   (R2); the carried fixes (Task 8, D11); hover and focus (Task 9, R1); the 1472H block (Task 5); frame hygiene and the
   probe (Task 10).
3. **M1.5's four checks**, each with its evidence: the readability audit's rule table (Task 11); the extended five-second
   test, the visitor's answers beside `d-five-seconds.json`'s, in both screenshots (Task 12); cold-visitor items #2, #6,
   #7 and #14, and #1's slot (Task 12); the design review's trait table and §4.13 (Task 12).
4. **Measurements**, design §7's rows, target against measured, each citing `../perf/m1-5/d-measurements.md` or
   `d-desktop.json`; the start-up figures beside M1.5c's.
5. **Standards conformance:** the 1472H table in brief, with its gaps and where each goes (ΔE(Yu′v′) and the lighter
   friendly blue: M7; the countdown: M3, D6; a brightness control: M7, D9; truth words on their pill under 6:1); the
   deviations kept (no S on each symbol, OD23; no sound and no blinking).
6. **Checks:** Task 11 Step 3's commands and results; the engine untouched.
7. **Honest limits:** the imagery is a 2022 grayscale still at 2.5 m, its stretch fixed and its tuning M7's; the grid
   covers the exercise area on the map only; Go to marks nothing; the hover chevron is quiet and unfocusable by design; the
   focus audit covers the paths it lists; the drape's decoded bitmaps stay in main memory for a context restore (about
   64 MB); SHORT's flicker and the untracked ghost's flapping stay until M2d (D7); at 1366 px with M2a's Mesh, the exercise
   sits at its 80 px floor and the Mesh at its icon-only form (R2); the laptop and phone (D8, else "not measured", OD5).
8. **Carried**, closing every item carried to M1.5d by name (M1.5a's, M1.5b's and M1.5c's release notes; this plan's
   Carries table gives each one's place): done here; to the M2a UI part ("n inside" under View as); to M2d (single-tick
   custody dips, D7); to M3 (the countdown, D6; coordinate entry in the draw tool); to M7 (imagery tuning: the hillshade
   blend, anisotropy, a brightness control, D9; the context ring's build split; the 3D seam; a lighter friendly blue; an
   opt-in sound; the grid in 3D).

- [ ] **Step 3: The M1.5 study note, completed**

`docs/study/m1-5-c2-frame.md` (M1.5c's sections exist, SYNC C5, landed at `d1c2893`: §1 The idea to §11 Further reading,
with §7 Measured results, §8 Limits and §9 Questions holding M1.5c's) gains, in the form of `m1a-sense-and-track.md` (the
idea, key equations, tuning, measured results, limits, interview questions with answers), the sections below, numbered
into its contents before §7, whose measured results, limits and questions gain M1.5d's (one study note for M1.5, notes §9).
Its head paragraph, written at M1.5c ("**This version holds M1.5c's sections**, branch `m1-5c-alerts` … M1.5d adds its own
sections … and closes the note"), is rewritten for the closed note, and its code paths name `main`'s files:
- **Transverse Mercator and MGRS:** the readout's inverse series against GDAL; truncation, never rounding; the grid as
  straight lines because ENU is UTM less an origin; Go to as the inverse within one 100 km square; grid convergence (about
  1.47°, "grid" bearings).
- **Marching squares and Chaikin:** the footprint's outline, the saddle rule, two smoothing passes, the clipped-loop count.
- **Label placement under insets and obstacles:** priorities (selected to the grid's figures, last), the visible stage,
  the furniture as obstacles, the cover fallback, leaders.
- **Luminance and contrast:** the WCAG ratio; the contrast-scope ruling (a symbol's edge, not its fill); sRGB against
  linear blending (M1.5c's adjudication: shader mixes are linear, framebuffer blends sRGB); the imagery's range; the 1472H
  measures (visual angle, ΔE(Yu′v′), ΔE L*u*v*), with the table's figures.
- **Font subsetting and layout shift:** Plex's splits, the `cmap` coverage test, metric-matched fallbacks, the measured
  layout shift.
- **Imagery:** why luminance only (rule 1, sandstone against amber and red); Rec. 709 luma; the stretch and gamma and why in
  the shader (the measured budget); the JPEG quality search; R8 textures and their memory.
- **Rates and the crowded strip:** text figures at the human-factors once a second, geometry and clearance at twice; why
  the label layer reads its furniture with every figure refresh (one alternation M1.5c measured); the strip's crowding rule
  as a measured, ordered fold (R2).
- Interview questions with answers for each (about two each), and the note's close: what M1.5 measured, and what it left.

- [ ] **Step 4: The roadmap and `CLAUDE.md`**

`docs/roadmap.md`: the status line says M1.5 C2 Frame closed (the date) with its four checks' outcome, then M2's next part;
the M1.5 row's status reads "Closed …" with the M1.5d release note; the M2 row notes R3's order (M1.5d merged first, the
M2a UI part after it); the Links line gains
`· M1.5d: [plan](plans/<the file the controller commits this plan as>) · [release note](releases/m1-5d.md)`; "Next plan:
M1.5 C2 Frame" becomes the next plan's section (M2a's UI part, as the roadmap orders it), its M1.5 text kept short in the
milestone row; the carried-items table's M1.5 row marks each item done or names where it moved. "Owner decisions" gains
nothing: SYNC C5g is landed (`d1c2893`), and its "Decided during M1.5c and the planning of M2a's UI part and M1.5d" list
(`:77–122`) already records OD27–OD41 in neutral words, OD36 as "an independent evaluator, written by a different model
family from the spec text alone", OD37 as "the owner implements M2b's interference model", and **OD41** as D1–D11. Task 13
checks that list against this plan's settled table (OD41's line names each of D1–D11) and that no line names a vendor,
product or model (OD34); a decision the owner takes after this plan (such as the fifth runner, at M1.5c's or M1.5d's PR)
is added there in the same form.
`CLAUDE.md` commands gain: `python tools/terrain/build_tile.py --imagery scenarios/tiles/valley-of-fire/tile.json` (the
Imagery drape); the capture line names `m1-5/`'s `d-*` captures and `d-five-seconds`; the readability line says it includes
the Imagery scenes and the 1472H block.
Check: `grep -c "releases/m1-5d.md" docs/roadmap.md` prints 2 or more.

- [ ] **Step 5: Commit**

```bash
git add docs/specs/2026-09-24-skein-design.md docs/specs/2026-09-29-m1-5-c2-frame-design.md docs/specs/2026-09-29-m1-5-c2-frame-build-notes.md docs/releases/m1-5d.md docs/study/m1-5-c2-frame.md docs/roadmap.md CLAUDE.md
git commit -m "docs(release): M1.5d Imagery and close, and M1.5 closed: the drape, the grid and Go to, the carried fixes, design §7's budgets, MIL-STD-1472H measured, the re-audit, the cold visitor and the design review, the study note completed"
```

## Exit criteria (notes §10, M1.5d; design §1)

| Criterion | Where |
|---|---|
| The imagery header test passes; the imagery within budget and fetched only on a switch | Task 1 (`budgets.test.ts`, `CommittedImageryTest`); Task 3 (the context-ring smoke test's request count); Task 11 (`load.transferredBytes.imagery` 0) |
| The Imagery reference scenes pass | Task 5's 27 scenes; Task 11 Step 3 |
| The §8 budgets are met, or recorded under OD5 | Task 10 (the probe), Task 11 Step 4 (`d-measurements.md`) |
| Criterion 1: all nine rules pass, with M1.5's added checks | Task 11 Step 7 (the auditor), Task 5 (the scenes, the 1472H block), Task 2 (rule 7's rates) |
| Criterion 2: the five-second test, extended, at T+01:00 and T+05:10 | Task 11 Step 1 (the answers, confirmed by a second reader before the visit); Task 12 Step 2 |
| Criterion 3: cold-visitor items #2, #6, #7, #14 resolved; #1's slot | Task 12 Step 2 |
| Criterion 4: the design review passes | Task 12 Steps 3–4 |
| The engine untouched: no `crates/` change, summaries unchanged, parity, `SNAPSHOT_FORMAT` 7 | Every task's last step; Task 11 Step 3 |
| The standing gates (custody ≥ 0.80, parity, the WASM tick, cargo, boundary, web tests and smoke, metrics, readability) | Task 11 Step 3 |
| No idle frames and no free-running loop with the new layers; text at 1 Hz, geometry at 2 Hz | Tasks 3, 4 ("paused and still" extended), Task 10 (the rAF count and the source check), Task 2 (the cadence pins) |
| The focus never falls to the page (R1) | Task 9's audit |
| The strip keeps R2 at its test widths | Task 7 (`stripLayout`'s unit test; the laptop strip smoke test) |
| CI shards each under about 15 min; the bundle within 404,732 B | Task 11 Steps 4–5 (from the measured shard times of M1.5c's PR and the owner's decision there: M1.5c closed with this criterion not met, its shards projected at 16.5, 18.3, 17.4 and 13.9 min); every task's report; the checkpoint after Task 5 |
| The notes: M1.5d's release note, the M1.5 study note, the roadmap | Task 13 |

## Self-review

**Coverage** (design §8's M1.5d row; notes §10; the brief; OD41; R1–R3):

| Item | Task |
|---|---|
| NAIP: built by the terrain tool, its source, license and credit, its size against its own budget (not the bundle), its git cost, the engine untouched | 1, 3 (D1, D2, D10) |
| The symbols readable over imagery: the §9 sweep in Imagery, contrast at the symbol's edge (`ghostSides`' method), fpx ≥ 40 | 3 (the range, by construction), 5 |
| The grid: MGRS, density by zoom, labels through the solver at key 11, its Layers toggle | 4 (D3) |
| Grid references and Go to (M1.5c's carry) | 6 |
| Text figures at 1 Hz, queries and furniture reads at 2 Hz; the Truth count's rate | 2 (D4, D7) |
| One crowding rule for the strip, with measured and test widths; the bell's shape | 7 (R2) |
| The small carries, the footprint over the ground | 8 (D11) |
| Hover kinds and the focus audit under R1 | 9 |
| The budgets: the bundle (OD31), the §8.2 probe in full with the worker's fetches, the readability sweep's time | 10, 11, the checkpoint after 5 |
| The re-audit over all nine rules | 11 |
| The cold visitor, URL only, and the extended five-second test | 11 (answers), 12 |
| The design review against Appendix A, by a fresh agent | 12 |
| The notes: release note, study note, roadmap | 13 |
| Every carry placed or ruled out, none taken from M1.5c's plan text alone | the SYNC table (C5a–C5g), the Carries table |
| The owner decisions and the rulings | the settled table (OD41), R1–R3 |
| The review policy (OD40) | the Review and pace section; each logic task's Key mutants |

**Placeholder scan.** The measured values are each named with the step that measures them: the imagery's quality and
bytes (Task 1 Step 4; the probe's 73 and 1,473,124 B marked est.), the smoke timeouts (`(est.)` until timed), the a11y floor
(first run), the Imagery scenes' figures and timeouts (Task 5, from loaded runs), the probe's figures (Task 11), the
five-second answers (Task 11 Step 1, before the visit). `5d7f969` is filled in by the controller at commit.
R2's widths are measured (on M1.5c at `3cae31b`; the strip's files are unchanged at `d1c2893`); Task 7 re-measures them
with its own parts and reports each.

**Type consistency.** Spelled the same in every task: `IMAGERY_FORMAT`, `QUADS`, `ImageryTone`, `ImageryHeader`, `Imagery`,
`ImageryLoad`, `imageryTone`, `imageryUv`, `imageryProblem`, `loadImagery`, `imageryLoader`, `IMAGERY_GLSL`,
`IMAGERY_CAPTION`, `imageryCaption`, `acquiredText`; the store's `Basemap`, `basemap`, `imagery`, `imageryState`,
`contourMemory`, `setBasemap`, `shownBasemap`, `Hover`, `sameHover`; `FIGURE_HZ`, `FIGURE_MS`, `QUERY_HZ`, `QUERY_MS`,
`countToWrite`; `GRID_FINE_MPP`, `GRID_SAMPLE_M`, `GRID_ALPHA`, `GRID_STYLE`, `GridLine`, `gridStep`, `gridLines`,
`gridFigure`, `gridLabelAnchor`, `gridSegments`, `gridLabelText`, `addGridLabels`, `PRIORITY.grid`, `KEY.grid`
(`11 * KEY_SPAN`), `LINE_PX.grid`, `LayerToggle` `'grid'`, `toggleOff(toggle, lens, hasGrid)`, `GRID_OFF`, `LayerRow.toggle`
`'basemap'`, `sceneStats.imageryOn`, `sceneStats.gridSegments`; `GridRef`, `GridRefRefusal`, `parseGridRef`, `goRow`,
`titleOf`; `EXERCISE_FLOOR_PX`, `StripWidths`, `StripForms`,
`stripLayout`; `zoomAvailable`; `hoverOutOfSight`, `HoverChevron`; `symbolSides`, `DRONE_SIDES`; `charHeightPx`,
`visualAngleArcmin`, `pitchMm`, `yuvDifference`, `luvDifference`, `REFERENCE_DISPLAYS`, `CAP_HEIGHT`, `DESCENDER`;
`chromeFrame`, `cursorFrame`, `loafsDuring`, `transferred`, `panelCost`, the `resources` query, `PROBE_VERSION`
`'m1-5d-1'`. Python: `imagery_frames`, `naip_params`, `scene_params`, `scene_query`, `fetch_retry`, `fetch_rgb`, `luma`,
`tone_of`, `encode_jpeg`, `pick_quality`, `jpeg_frame`, `build_imagery`. Test ids: `bell-level`, `grid-goto`,
`hover-chevron`; attributes `data-form`, `data-strip`; files `imagery.json`, `imagery-{sw,se,nw,ne}.jpg`,
`d-five-seconds.json`, `d-desktop-uncapped.json`.

**Consumes, in order.** Each task consumes what an earlier task or M1.5c produces: Task 2's rates are read by every later
task's waits; Task 3 reads Task 1's header; Task 4 the landed Layers toggle (SYNC C2); Task 5 Tasks 2–4; Task 7's bell icon
is in R2's widths; Task 8's zoom pair is read by Task 9's audit; Task 9's hover chevron is stepped by Task 10's
`chromeFrame`; Task 5's Table V reads `c-desktop.json` and Task 11 refreshes it; Task 11 reads every task; Task 12 reads
Task 11's build and answers; Task 13 reads all.

**Review Focus.** Each of its six lines has its test in its owning task: 1 in Task 3; 2 in Task 9; 3 in Tasks 4 and 5; 4 in
Task 6; 5 in Tasks 2, 3, 4 and 10; 6 in Tasks 3, 4, 6 and 7.

**Departures, each argued above:** E1 (the tone in the shader: D2), E2 (`imagery.json`, against notes §6's `tile.json`),
E7 (the grid on the map only, and its 100 m step: D3), E8 (Go to in the search), E9 (hover kinds without a third selection
kind), E12 (R1), E13 (two rates: D4; the label layer's owed frames after a pause become at most two), E14 (the strip by
measurement: R2), E15 (the worker's own resource timing).

## Carries: placed or ruled out

Every item an earlier slice carried to M1.5d, from M1.5a's and M1.5b's release notes, from M1.5c's reviews and close-out (as
restated in SYNC C5), and those its plan text leaves out.

| Item | From | Placed |
|---|---|---|
| Imagery and the grid | M1.5a, design §8 | Tasks 1, 3, 4, 5 |
| Long animation frames, panel updates, the cold load | M1.5a | Task 10; measured in Task 11 |
| The two stage-chrome loops that run every display frame while idle | M1.5a | Task 10 |
| Splitting the context ring's build (one long task at load) | M1.5a | **Ruled out to M7:** it misses no gated budget (time to interactive holds by seconds; the long-animation-frame budget is playback's); Task 11 measures it again (C5d) |
| The 3D seam where the ring's edge meets the tile ("zipper") | M1.5a | **Ruled out to M7:** 3D polish (TR7) |
| Area outlines and roads on `followView` (CD7) | M1.5a | Task 8 |
| The boundary against the weight-1 outlines; "should the boundary out-contrast the areas?" | M1.5a; M1.5c Task 5 review | Task 12, Q1 (figures pinned: 4.01 against 3.39) |
| The north-west tick at 1366 × 630; the lens bar displaced there by the open list | M1.5a; M1.5b | Task 12, Q7 |
| The rate menu's border | M1.5a | Task 8 (`--muted`, 3:1 pinned) |
| `m MSL` in the readout and the card alike | M1.5a | Task 8 |
| R5 and its pre-flight item: the pan clamp | M1.5a (owner, at M1.5d at the latest) | **Settled:** OD41 D5, kept |
| The readability audit, the cold visitor, the design review | M1.5a, design §1 | Tasks 11, 12 |
| The footprint ring's contrast (2.02:1) and its 40 % | M1.5b | Task 8 (D11: both lines over lit terrain); the 40 % and the single-cell ring: Task 12, Q3 |
| The footprint's dropped-loop warning, `MAX_CELLS`, its smoke coverage (2D, one seek, one lens) | M1.5b | **Ruled out:** unreachable today (2.5× headroom, `sceneStats.footprintClipped` 0 at every capture; `MAX_CELLS` beyond any footprint), the lens rule unit-tested (`drawsFootprint`); M2a's `footprintAnswer` swap brings its own checks |
| The trail's fade over shaded slopes and Imagery; the stale trail's 1.02:1 and 1.19:1; the dotted tail's 1.19:1 floor | M1.5b; M1.5c Tasks 2 and 12 | Task 12, Q4 (with `d-imagery-selected`) |
| The trail and the speed leader blurring the direction near the symbol | M1.5b | Task 12, Q5 |
| The `.segmented` and `.rail-button` pressed contrast | M1.5b | Task 8 |
| Muted text at 6:1 | M1.5b | **Done in M1.5c** (Task 5: 6.94:1 and 6.29:1); recorded in Task 5's 1472H block |
| The MIL-STD-1472H conformance table | M1.5b; M1.5c | Task 5 |
| Held against hollow interiors, measured (the contrast-scope ruling's new measurement) | M1.5c Task 3 review | Task 5 |
| Truth words on their pill under 6:1 | M1.5c standards work | Task 5 (reported, kept) |
| The focus audit of every content-changes-under-focus path, Set high priority while an order pends among them | M1.5b final review; M1.5c | Task 9 (R1) |
| A "Not in the picture" row's hover rings no ghost; a hovered entity under the list is ringed out of sight (m-9) | M1.5b Task 4 review; M1.5c Task 11 | Task 9 |
| Area rows ring nothing on the map | M1.5b | Task 9 |
| The strip's roving focus stays on the mark pressed | M1.5b | **Resolved in M1.5c** (Task 10's fix round: the focus stays on the mark pressed, F34; `EventStrip.tsx:147–157`); Task 9's audit pins it (R1) |
| The zoom buttons stay enabled at the limits | M1.5b | Task 8 |
| The 2 Hz figure updates against the 1 Hz guidance | M1.5b | **Settled:** OD41 D4, Task 2 |
| "n inside" under View as counts the viewed drone alone | M1.5b | **Ruled out to the M2a UI part:** a drone's knowledge of its teammates' places comes with heartbeats there; `areaModel`'s comment records the rule meanwhile |
| The M1.5 study note (MGRS, marching squares and Chaikin, label placement, contrast, fonts) | M1.5a, M1.5b, notes §9 | Task 13 |
| MGRS Go to | M1.5c (its standards work) | Task 6 |
| The bell's level by hue alone | M1.5c Task 7 review | Task 7 |
| A minimum dwell for SHORT's label, chip and row | M1.5c Task 8 review | **Settled:** OD41 D7 (none in M1.5); Task 12, Q2 |
| The untracked ghost's bold state flapping at 16× | M1.5c Task 11 review | **Settled:** OD41 D7 (no dwell; M2d); Task 12, Q11 |
| The Truth lens bar's count changing up to three times a second | M1.5c Task 11 review | Task 2 (D7: written on the figures' tick) |
| The Truth lens bar's blank reserved width | M1.5c Task 11 review | Task 12, Q12 |
| A refusal reading AHEAD after the tick shown | M1.5c Task 9 | **Resolved in M1.5c** (Task 9's fix: a branch discards the refusals sent after it; with no branch, AHEAD stays, as notes §4.1 says) |
| Latitude and longitude cut on a lost row | M1.5c Task 8 | **Resolved in M1.5c** (Task 8's fix: four places with both hemisphere letters, the full figure on the tooltip); Task 11's retaken `c-lost-track` shows it |
| The folded strip's likely duplicate against an order mark | M1.5c Task 10 review | **Resolved in M1.5c** (Task 10's fix: the duplicate's tick at half height, folded and in its lane) |
| The Drones list's guard row cut at 272 px | M1.5b Task 5; M1.5c's carries | Task 12, Q6 |
| The draw tool's crosshair pointer against F7 | found while drafting | Task 12, Q8 |
| The 10 s countdown on a far seek (1472H) | the standards work | **Settled:** OD41 D6 (M3) |
| A basemap brightness control (1472H) | the standards work | **Settled:** OD41 D9 (M7) |
| A lighter friendly blue (1472H's ΔE(Yu′v′)); an opt-in sound for the red level | M1.5c's carries | **M7**, as M1.5c routed them; Task 5's table records the gap |
| No async renderer factory in the scene's own canvas | M1.5c Task 7a | **M7**, as M1.5c routed it |
| Single-tick custody dips (most `1 OF 2` flashes) | M1.5c Task 8 review | **M2d** (engine), as M1.5c routed it; D7 |
| The bundle loop over every start chunk; the readability spec's `?epoch=`; re-timed readability budgets; the start-up figures and the ring's later build; `alert-logs.mjs --check` in CI; the capture's strip hover; OD27–OD40 in the roadmap | M1.5c's close-out (its ledger, not its plan text) | **Done in M1.5c** (SYNC C5a–C5g, all landed by `d1c2893`; OD41 recorded too); every fallback moot. Task 11's quiet probe is the start-up re-measure M1.5c's release note leaves to M1.5d |
| The OD35 reference-hardware sentence in main §8.2 | M1.5c Task 15 (its ledger) | **Done in M1.5c** (SYNC C4, `a171864`, main §8.2 `:692`) |
| The `c-alerts` capture's patrol world; `c-layers`' Truth group below the fold; `c-lanes`' empty Orders lane | M1.5c Task 16's capture findings | Task 12, Q13–Q15 |
| One name for two sets (the legend's "unheld at once" against the list's "Not yet held"); the alerts capture's cold-visitor notes (`0/4 held` in amber, `ALERTS 4` above `ACTIVE 8`, T004 three times under Active) | M1.5c's final review, m-7 and m-8 | Task 12, Q16 and Q13 |
| The CI shards past about 15 min, and a fifth runner | M1.5c's close-out (criterion not met; the owner measures on M1.5c's PR first, 2026-10-04) | Task 11 Step 5, from the PR's measured times |
| The start-up re-measured on a quiet machine | M1.5c's release note (its probe ran loaded) | Task 11 Step 4 |

## Revision log (2026-10-03)

The pre-flight's findings, and how each was handled. Task numbers in the "Handled" column are the revised plan's. The
draft's tasks map as: 1 → 1; 2 → 3; 3 → 4; 4 → 5 (with the draft's 1472H block); 5 → 6; 6 → 8 (its bell → 7); 7 → 9;
8 → 2 (D4) and 5 (1472H); 9 → 10; 10 → 11; 11 → 12; 12 → 13. Task 2 (the rates) and Task 7 (the strip) are new.

| Finding | Handled |
|---|---|
| B1 The draft's Task 7: its focus rule and audit against the landed rescues; the roving stop; the audit's dead selectors | **Applied** (R1): E12 rewritten (the container's heading; the rail button only when a panel closes); `slotFocusLanding`, `rovingAfterJump` and their tests dropped; the M1.5b roving carry marked resolved in M1.5c; the audit rewritten against the landed selectors (`.strip-marks button[data-tick]`, `String(landed)`, the headings, `showName`'s checkbox name), checking that the focus stays on the pressed mark; `TrackPanel.tsx`'s priority button made `aria-disabled` (Task 9's one change); the expected red re-derived (the priority path alone) |
| I-1 `pace.ts` missing | **Applied** (Task 3: `QUIET_KEYS` in `pace.ts`, `DRAWN` in `pace.test.ts`, both files listed and staged) |
| I-2 `KEY.grid` 9 collides with M2a | **Applied** (`11 * KEY_SPAN`, D3; L1 names it) |
| I-3 the Mono count | **Applied** (Task 4: `fontCoverage.test.ts`, `'ui/labels.ts'` 9 → 10) |
| I-4 D4 is not one constant | **Applied** (D4 as OD41 decided it: `FIGURE_HZ` 1 for text, `QUERY_HZ` 2 for queries and furniture reads; Task 2 lists every reader, test and wait that moves, with the re-derived expectations) |
| I-5 the footprint test and the ring against the outline | **Applied** (D11: both lines over lit terrain; Task 8 changes the test's three pins) |
| I-6 `m MSL` leaves patterns behind | **Applied** (Task 8 lists the five smoke patterns and the capture) |
| I-7 the rate menu's border token and ink | **Applied** (`var(--line-rule) solid var(--muted)`, pinned ≥ 3:1; the selector is the landed `.rate-menu`) |
| I-8 the edge-contrast heuristic | **Applied** (Task 5: `ghostSides` generalized to `symbolSides`, the arch's radii from `symbolGeometry`, page coordinates explicit, reported first, then gated at 3:1) |
| I-9 timeouts and the checkpoint under load | **Applied** (one test per viewport; every timeout from a loaded run × 1.6; the checkpoint splits further past about 20 min quiet) |
| I-10 the cold load cannot see the worker | **Applied** (E15: the worker's `resources` query; the cold load until the network rests after the ring; `byKind` present kinds only) |
| I-11 `openAt`'s arity | **Applied** (`openAt(page, 1600, 900, tick)`; the extra `setViewportSize` dropped) |
| I-12 the refusal the parser never sees | **Applied** (Task 6 types `2231 345`) |
| I-13 SYNC C5 rests on carries missing from M1.5c Task 16's text | **Applied** (C5a–C5g, each with "If missing"; the bundle loop written as a command; Task 13 records OD27–OD40 before OD41) |
| I-14 M1.5c Task 11's carries | **Applied** (Carries rows; the count's rate in Task 2, as OD41's D7 placed it; Q11 and Q12) |
| I-15 the strip at 1500 px | **Applied** (R2 in the Global Constraints with measured and test widths; Task 7; the bell's 20 px measured in) |
| I-16 both lanes in the main checkout | **Applied** (R3: the Environment section and L1) |
| I-17 owner-visible choices | **Applied** (OD41's D1 with the git cost and `.gitattributes`; D10 for the service's strings) |
| m-1 `ROOT` | **Applied** (`join(SRC, '../../scenarios/…')`) |
| m-2 `css` and `lit` | **Applied** (Task 8's tests sit in the `contrast` describe and read `css` locally) |
| m-3 the pressed-state grounds | **Applied** (per place: the pill over lit terrain and lit terrain for a segment, the panel for the rail; the `.btn.quiet` test's pattern) |
| m-4 "no grid on this terrain" | **Applied differently:** `toggleOff`'s optional third argument and `RowToggle` reading the session, so `LayersContext` (S8, shared with M2a) stays as it is |
| m-5 `Grid.tsx`'s cleanup | **Applied** (`removeFromParent` before dispose) |
| m-6 The draft's Task 6 file lists | **Applied** (Task 8's lists match its steps; the File structure rewritten) |
| m-7 `ghost.vehicle` | **Applied** (the test reads the vehicle from the row's key, `vehicle:${v}`) |
| m-8 `writeSymbols`' types; `insetRect`'s home | **Applied** (Task 9 names the `Hover` change and `sameHover`; `insetRect` from `scene/flight.ts`) |
| m-9 the rAF counter's `any` | **Applied** (`as unknown as { __rafCalls: number }`) |
| m-10 `.gitattributes` | **Applied** (Task 1) |
| m-11 the uncapped probe output | **Applied** (`d-desktop-uncapped.json` in Task 11) |
| m-12 `hfe.ts`'s constants and the 1440p pitch | **Applied differently:** the OS/2 pin goes in `fontCoverage.test.ts`, beside the reader that decompresses the tables; the pitches are computed from each display's diagonal and resolution (0.2767, 0.2335, 0.2018 mm; angles 14.97′, 12.63′, 10.92′) |
| m-13 the 1472H citations | **Applied** (Task 5 Step 6 quotes each limit it reads; D9 cites §5.2.2.7 c) |
| m-14 design §4.3's bell; §10.3's list | **Applied** (Task 13) |
| m-15 main §10 | **Applied** (unconditional) |
| m-16 D1's "If declined" | **Superseded:** OD41 approved D1; the settled table records the outcome |
| m-17 the Go to smoke check at the fit | **Applied** (Task 6 zooms to 2 m/px or closer first) |
| m-18 the search's title under View as | **Applied** (it follows the lens) |
| m-19 a zone without its band | **Applied** (read with the map's band, so another zone is refused, never missed; two test cases) |
| m-20 the focus audit's cost | **Applied** (tagged `@heavy`) |
| m-21 the visitor's stacked screenshots | **Applied** (two pages, one screenshot each) |
| m-22 the sweep's cadence | **Applied** (the Imagery scenes only in tasks that touch the map; the whole sweep in Tasks 5 and 11) |
| m-23 the decoded bitmaps' memory | **Applied** (kept for a context restore and stated: about 64 MB, in the constraints, the loader's comment and the release note's limits) |
| m-24 contours while loading | **Applied** (E6: the contours switch in the update that lands the drape; `shownBasemap`, `contoursFor`; the store test checks the loading moment) |
| m-25 the caption after loading | **Applied** (`imageryCaption`: the date once loaded, the load clause gone) |
| m-26 the Python test's allocation | **Applied** (a broadcast sum) |

None rejected.

**The controller's rulings on the revision's four questions (2026-10-03), applied:** R2 gains step 4, the icon-only Mesh
below its measured width, with 1366 px (the icon form, the exercise at its floor), 1405 and 1407 among `stripLayout`'s test
widths and the Mesh's widths marked M2a's to re-measure; the floor stays 80 px; D4's bound of two owed frames is accepted,
within `framesWhileStill` ≤ 2; OD27–OD40, if Task 13 records them, go in neutral words, none left out.

## Verification against M1.5c as landed (d1c2893)

Checked 2026-10-04, read only, against branch `m1-5c-alerts` at `d1c2893` (M1.5c's 16 tasks and 7a, tree clean) and its
ledger's rulings for Tasks 12–16 (the M1.5c controller ledger, kept outside the repository). Nothing was
committed. OD41 (D1–D11), R1–R3 and every gate's threshold are unchanged; the four merge-commit placeholders are kept for
the controller. R1's anchors (`AlertsPanel.tsx:197–202`, `OrdersPanel.tsx:138–146`, `ListPanel.tsx:191–196`,
`EventStrip.tsx:147–157`, `togglePanel`'s hand-off) all hold at `d1c2893`, so R1's text is untouched.

### SYNC items

| Id | Status | At | What changed in this draft |
|---|---|---|---|
| C1 | Held | `dd279a5`, `00d75f9` | Marked landed; the older-end rule and the 1.19:1 floor re-confirmed (`c-measurements.md`) |
| C2 | **Changed** | `82b46e1`, `8d2417e` (not `3cae31b`) | The ground swatch is `{ kind: 'ground'; color }`; a disabled toggle's reason is on screen (caption + `aria-describedby`); the legend's tests pin every swatch, scan for literals and require every default on; toggles are proved by `sceneStats`. Tasks 3, 4 and 6 follow (below) |
| C3 | Held; fallback moot | `0fc3197` (`2a7fbbd` byte-identical) | `queueAt0510` quoted (counted 0, nothing flagged); Task 11's cross-check notes the list's Needs-attention-by-age on-delay difference |
| C4 | Held; fallback moot | `a171864` | Main §8.2 `:692` has OD35's sentence; Task 13 adds nothing there |
| C5 | Held | `d1c2893` | Release note, `c-measurements.md`, `c-desktop(-uncapped).json`, study note §1–§11, roadmap at "M1.5d next" |
| C5a | Held | `d1c2893` (`c-measurements.md`) | The same loop; the bundle base 352,204 B |
| C5b | Held; fallback moot | `94882e6` | `readability.spec.ts:172`; Task 5's fallback removed |
| C5c | Held | `16dd10c` | Budgets 2,000 s and 1,900 s (a run × 2.74 × 1.6); Task 5 times only its new tests |
| C5d | Held; fallback moot | `c-measurements.md` | "Start-up after Task 7a" quoted; M1.5c's probe ran loaded, so Task 11 Step 4's quiet run is the re-measure its release note promises |
| C5e | Held; fallback moot | `5d295b2` | `ci.yml:39–42`; Task 11 Step 3 runs it among the gates |
| C5f | Held; fallback moot | `94882e6` | `capture-m1d.spec.ts:227–236`; Task 11's fallback removed |
| C5g | Held; fallback moot | `d1c2893` | Roadmap `:77–122` records OD27–**OD41**; Task 13 records none, it checks them |
| C6 | **Changed** | `d1c2893` | Line anchors re-taken throughout; the controller re-checks at the merge |
| L1 | Held | `d1c2893` | `ui/layerToggles.ts` is where M2a's `'comms'` goes (M1.5c Task 13's carry), as L1 says |

Counts, each row once: **held 4** (C1, C5, C5a, C5c), **moot 7** (landed, so the fallback is unneeded: C3, C4, C5b, C5d,
C5e, C5f, C5g), **changed 2** (C2, C6); L1 held.

### Changes, by place

- **Header, Global Constraints:** the verification note; the bundle base 352,204 B (projection about 360–364 KB); CI: where
  M1.5c left the shards (16.5, 18.3, 17.4 and 13.9 min est.; criterion not met) and the owner's choice to measure on the PR
  first; the captures' `EPOCH` landed; Disk: the `summaries.sh` binary and stale shared-target binaries (M1.5c's two
  traps).
- **SYNC table:** each row's status and commit (above); the intro says every fallback is moot.
- **File structure:** `sceneStats.ts` in Tasks 3 and 4; `web/e2e/probe.spec.ts` in Task 10.
- **Task 2:** the readers re-read at `d1c2893` (all of the draft's hold). Added the "2 Hz" and "500 ms" comments the list
  missed (`DronePanel.tsx:177`, `TrackPanel.tsx:135`, `trackSnapshot.ts:40`, `hudMath.ts:218`, `LabelLayer.tsx:276, :342,
  :1019`, `useSelectionQuery.ts:106–107`, and test titles and comments in `LabelLayer.test.ts`, `orders.test.ts`,
  `intent.test.ts` and `hudMath.test.ts`), and named the query comments that stay true. Re-anchored `store.ts:35` → `:36`,
  `LabelLayer.test.ts:343–430` → `:343–441`, smoke `:2881`, `:4056`, `:4101–4106` and `:4248–4331` → `:3008–3009`,
  `:4278`, `:4226–4237` and `:4375–4458`, plus `:4465`, and `capture-m1-5.spec.ts`'s `still` `:43–58` → `:55–68`, with
  `openAt`'s comment at `:96`. **`still`'s period has to be passed into `page.evaluate` as its argument**, because the
  spec's import is out of scope in the browser. The three-lenses extension reuses the landed `__countWrites` observer
  (`:1215–1240`). Commit line updated.
- **Task 3:** the basemap swatch is now `{ kind: 'ground', color: COLORS.terrainLit }`. It was `luminance: 1`, which the
  landed `Swatch` lacks and the source scan rejects. "An honest legend"'s `want` gains it, and the C13 test's
  `LAYER_DEFAULTS` line leaves `'basemap'` out. Also: the `keys.test.ts:217–219` expectation, `pace.test.ts:129–136`, and
  `sceneStats.imageryOn` (set in Terrain's frame loop) with the smoke test's reads. **The smoke snippet uses
  `window.__skeinStore`**: smoke has no `Win` type, and `TestStore` (`:34–134`) and `TestSceneStats` (`:197–210`) gain the
  fields.
- **Task 4:** the grid swatch is now `line(GRID_STYLE)`. It was a literal `opacity: 1`, which the source scan rejects.
  Added the `layers.test.ts` changes the landed tests require: `want`, the styles list, **the every-default-on assertion at
  `:164`, which `grid: false` would break**, the frame-loop test, and a glossary formatter check. Also: `layerToggles.ts`'
  comment; the no-UTM-frame reason as `GRID_OFF`, shown as caption, `aria-describedby` and `title` (M1.5c review m-5), with
  the press guarded; `sceneStats.gridSegments` in `Grid.tsx`, and the three-lenses toggle loop proving the grid's
  checkbox; the consumes list.
- **Task 5:** `ghostSides` `:488–560` → `:495–572`; `openAt`'s fifth parameter and `EPOCH`; C5b and C5c landed (fallback
  removed; only the new tests are timed); the capture spec's `Store` type gains the basemap and layer fields; axe's
  nineteenth scene, its viewport reset from the last landed scene's 1366 × 768; the checkpoint cites 15.2 min and 2.74×.
- **Task 6:** the search `title` comes from a pure `titleOf(panel, lens)` beside the landed `placeholderOf`; the page-wide
  View-as check reads `title`.
- **Task 7:** the landed 1500 px case reaches R2's state by `seek(2610)` → `seek(2600)`. "One entry counted" was read before
  `e8da7be`, so the bell is re-read (R2's widths assume the worst case). The strip's files are unchanged since `3cae31b`.
  R2 itself is untouched.
- **Task 8:** smoke readout patterns `:4047, :4058, :4066, :4094, :4187`; `capture-m1-5.spec.ts:344`; `app.css:496`.
- **Task 9:** `Symbols.tsx` anchors (`:132–155`, `:176–182`, `:295–298`), `lists.ts:199` and `:285`. **The audit uses
  `window.__skeinStore`** (9 casts replaced). **Path 4's selector** is now `[data-testid="alert-row"][data-level="alert"]`:
  the row carries `data-level` itself, so `filter({ has })` found no row. With the `@heavy` audit, shard 4 (13.9 min est.)
  rises to about 20 min as projected, for Task 11 to place.
- **Task 10:** **`e2e/probe.spec.ts` pins `'m1-5b-1'`** (`:28`). It is added to Files and the commit, with the pin moving
  to `'m1-5d-1'`. Its light run uses Test Ridges, which has no imagery and no context ring, so the Imagery figures and the
  ring wait must end at once there. Its time on shard 2 goes to Task 11.
- **Task 11:** `openAt` `:74` → `:87`; the C3, C5e and C5f fallbacks removed; the five-second cross-check's expected answer
  and the on-delay caveat; `setListPanel` in the capture spec's `Store` type; the auditor prompt: nineteen states (it still
  says eight); the standing gates gain `alert-logs.mjs --check` and M1.5c's custody mean; the TTI row cites C5d and the
  loaded probe. **Step 5 is rewritten from the landed shard state**: it works from the PR's measured times and the owner's
  decision there.
- **Task 12:** notes on Q2 and Q4. **Q13–Q16 added**: the patrol-world `c-alerts` with the final review's m-8 notes
  (`0/4 held` in amber, `ALERTS 4` above `ACTIVE 8`, T004 three times); `c-layers`' Truth group below the fold; `c-lanes`'
  empty Orders lane; and m-7's one name for two sets (the legend's "unheld at once" against the list's "Not yet held").
- **Task 13:** the main §8.2 sentence is landed (nothing to add); §10's line `:758` → `:769`; the study note's head
  paragraph and numbering; the roadmap's OD records (OD27–OD41) are landed, so Task 13 checks them and adds only later
  decisions.
- **Exit criteria, Self-review, Carries:** the CI row's starting point; type names added (`GRID_OFF`, `titleOf` and the
  two `sceneStats` counters). In Carries, the C4 and C5 rows are marked done in M1.5c, and rows are added for Task 16's
  capture findings, the final review's m-7 and m-8, the shards and the quiet start-up.

### Identifiers checked and found as cited (beyond the above)

`layerToggles.ts` (`LayerToggle`, `LAYER_DEFAULTS`, import-free), `toggleOff`'s two-argument signature, `RowToggle`,
`showName` (`Show MGRS grid` stays as written), `SwatchView`, the heading rescue, `placeholderOf`, `drawsStationAlerts`
(no M1.5d task depends on it), the `sceneStats` counters, `DR_STYLE`, `LINE_PX.deadReckoned`, `isAppPage`,
`SessionInfo.terrain.url`, the terrain shader's anchors (`vGround`, `CELL_UV_GLSL`, the `float shade` line, `mix(uBase,
uLit, shade)`), `QUIET_KEYS` (`pace.ts:46`), `KEY_PLAN`, `PRIORITY.boundary` −2, `KEY.lost` 8 (11 free), `fontCoverage`'s
`'ui/labels.ts': 9` at `:290`, `LabelLayer.test.ts`'s unique-starts test `:161–167`, `wideLines` exports, `heightAt`,
`LIFT_M`, `stageBounds`, `addBoundaryLabel`, `utmToLatLon` (exported), `ringSquare`, `FlyGoal`, `CenterOnIcon`,
`exerciseName`, `useAlertBadge`, `AlertIcon` and `AttentionIcon`, the readability spec's helpers, the a11y `Scene` form and
floors, `sim.worker.ts:289–290`'s memory query, `RING_BUILD`, the two chrome `requestAnimationFrame` loops, the focus
audit's test ids and headings, `TrackPanel.tsx:229`'s `disabled` priority button, `.gitattributes`.

### Unworkable

None. No task is unworkable against the landed code; each difference above has a direct fix in the task's own text.


## Controller carry (2026-10-04, from PR #9 CI debugging)
- Task 9 (frame hygiene): `Hud.tsx` bell and custody-figure pulses start their timer at `setPulse` in a passive effect — the same latent render-latency pattern M1.5c fixed in the Alerts rows (96c9d80: start each pulse timer in a useLayoutEffect at the commit that applies the class). Fix both, with a lifetime test under injected long frames.
