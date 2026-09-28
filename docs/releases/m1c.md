# M1c Operator View — release note

Internal increment of M1 Custody. Source: `da2e3a6`, where every timing below was measured (the next
commit, `ccf617e`, corrects four code comments and changes no code), on Intel(R) Core(TM) Ultra 7
265KF (20 cores), NVIDIA GeForce RTX 5070, 68,414,750,720 bytes RAM (~63.7 GiB), with a 2560 × 1440
display at 359 Hz, on 2026-09-27; the browser figures come from headed Chromium
(`Chrome/153.0.8010.12`). The machine's load was checked once, at 19:54, just before the timed runs:
two other applications used 0.96 and 0.30 of a core (per-process CPU over 5 s), and total processor
time was 14.7–26.4 % of the 20 cores (`typeperf`). Valley Watch (M0), whose code M1c does not
change, benched at 336.59 µs in a check run and 333.35 µs in the timed run, both within 1 % of M1b's
333.98 µs, so the machine compares with M1b's. An earlier pass, taken while a game used about four
cores, was discarded. Timings vary between runs; every other figure is exact, and every figure is
truncated, never rounded up. Without operator inputs, M1c changes no custody behaviour: apart from
`final_digest`, every committed metric is the same as at M1b (`git diff 069b334 -- docs/metrics`
shows only the six `final_digest` lines).

## What works
- **The tactical map is the default view** (spec §7.2, §9 rule 3). An orthographic camera looks
  straight down, north up, and frames the whole tile with a 24 px margin. The wheel zooms about the
  cursor, left-drag pans, and right-drag turns the map or tilts it up to 30°. `P` switches to 3D
  perspective and `M` back, in one move that starts where the other camera stands and holds the
  scale at the focus: the perspective camera starts 100 km out with its field of view narrowed to
  the map's scale, then closes to 45° (a dolly zoom). A compass and a scale bar follow the view; the
  bar is exact on the map and reads "at focus" in 3D (`the tactical map`, `the transition` and
  `the scale bar` tests; the smoke test
  `opens on the tactical map framing the whole tile, and P and M switch to 3D and back at the same scale`).
- **Screen-space symbols** (spec §7.2, §9 rule 2). The frames are hand-built after MIL-STD-2525:
  friendly air for drones, unknown ground for tracks, friendly installation for the ground station.
  Each has a constant pixel size and a dark halo. State is fill and stroke, not shape: a custodian
  is filled, a drone handing over dashed, a searcher (or a patrolling drone) hollow; a held track is
  filled, a stale one dashed, an unheld one carries the amber attention mark, and a high-priority
  one a double frame. Every drone has a height stalk. Its altitude figure shows on every drone label
  at the near tier and on the selected drone's label at every tier (`symbols (spec §9 rule 2)`,
  `the altitude figure (D20, spec §7.2)`; the smoke test
  `symbols are drawn for the fleet and the picture, and a click selects a drone`).
- **Labels that do not overlap or touch** (spec §9 rules 4 and 5). A pure solver over buffers
  allocated once places up to 320 labels a frame by priority: selected 10, high priority 8, alerts
  6, a pending watch area 5, held 4, areas and the station 3, searching 2, truth ghosts 1. Each
  label tries the place it held last frame first, then the other seven: eight places in all. The
  first that stays on screen, clears every symbol the layer passes in but its own and keeps 2 px
  from every placed label, leader and piece of stage chrome wins; a far place draws a 2 px leader
  line in the label's ink, and takes the place only if the leader's path is clear too. An alert
  (priority 6 or more) that finds no place tries the same eight again, allowed over symbols this
  time, never over a label, a leader or the chrome; if all eight still meet one, it hides, and the
  layer counts it in `data-hidden-high`. Any other label that finds no place hides; labels are
  placed in falling priority, so the lowest hide first. By construction no two placed labels come
  within 2 px of each other, however crowded the screen (`solveLabels` tests, 64 labels in one
  bucket among them). In 45 reference scenes the labels the browser drew had 0 overlapping pairs
  and 0 pairs closer than 2 px (Readability below). Detail follows zoom: above 16 m per pixel the
  drones become count badges, one per cluster of at least three (`4 custody · 2 searching`), and of
  the drones and tracks only alerts and the selection keep a label; from 5 to 16 m per pixel the
  searchers are badged; at 5 m per pixel or less every drone is labelled with its altitude
  (`label tiers (spec §9 rule 5)`).
- **"Why?"** (spec §6.7, §7.4). Selecting a drone shows its activity, slot, height above ground and
  speed, the last reason for change as a sentence, and the options it weighed at its latest
  allocation round, once a second: the option it chose, the best slot on another track and the best
  other search cell, best first. Every row prints its factors, whose product is its score. The
  marked row is the chosen one, which need not be the top one; a choice the drone has moved on from
  since that round is said to be so (`alternatives: every row shows its factors (D12)`,
  `the options are a round old: a handover or rename since then is said, not contradicted`).
  Decision records now carry those passed-over options unpruned. Over Valley Watch (M1), seeds 1–3,
  118,399 of 133,282 search rounds hold a slot option (M1b: 213), 43,792 of 45,603 custody rounds
  hold three options (M1b: one option in 45,588), and 1,088 of 1,115 handover rounds hold three
  (`a_custodians_record_shows_the_slot_and_the_cell_it_passed_over`,
  `a_searchers_record_scores_a_slot_it_cannot_win`;
  `cargo test --release -p skein-engine --test custody_quality -- --ignored --nocapture`, reported,
  not gated). Every drone's first decision records `Started`
  (`every_drone_records_that_it_started_on_its_first_tick`).
- **Track inspection** (spec §7.4). A selected track shows who holds it (handovers included),
  `custodians N of M` against the slots the engine gives it (in amber when short), its speed and
  heading, its covariance (σ and a 2σ ellipse glyph), its age, its custodian's current NIS, and a
  custody history from the event log that follows the track back through its renames
  (`trackHistory`, `trackSnapshot` tests; the smoke test
  `the panel explains a selected custodian and inspects the track it holds`).
- **Queries follow seeks.** The drone panel, the footprint and the track panel's NIS come from the
  selected drone's query, which now carries the tick it answers for. It follows the same rule as
  View as: a query is drawn only with a frame at or after its tick, and a seek drops it and asks
  again at once, so nothing from before a seek is shown after it (`answersFor` in
  `web/src/state/queryRule.ts`; `a seek drops the selected drone's query and its NIS trace…`).
- **Focus and context** (spec §9 rule 6). The selection and what its custody links relate to stay at
  full strength; everything else drops to 40 % in the same frame and comes back in the same frame, a
  step rather than a fade (spec §9 rule 8) (`focus and context (spec §7.4, §9 rule 6)`).
- **Three lenses** (spec §7.3):
  - **Operator picture** draws what the ground station has: its tracks, its fleet picture
    (heartbeats dead-reckoned to the tick) and the custody links resolved against its tracks. It
    draws no vehicle. Two named exceptions come from drone state: drone activity and the custody
    links (departure 5), and the selected drone's footprint (Honest limits).
  - **Truth** adds a grey ghost, haloed like every symbol, at each true vehicle, and an error line
    to the track the evaluator pairs it with under the custody rule.
  - **View as Dnn** draws only the drone query: its confirmed tracks predicted to the display tick,
    the claims it knows, its coverage grid as a luminance wash, the operator's watch areas as its
    own copy of the intent has them, and the drone itself at its navigation position. The ground
    station, the scenario's mission areas, the roads and the tile edge still draw: they are
    `MissionPublic` and `PublicMap` data that every drone holds (spec §4.2).

  A persistent tag names the lens, and the two non-default lenses add an inset frame. The lens
  governs the stage; the HUD, the track panel and the timeline stay the operator's, and the drone
  panel shows the selected drone's own record. Outside the Picture lens the drone panel is captioned
  as that drone's own record and the track panel "Operator picture". The View-as tests poison the
  truth layer, the station's tracks, fleet and links, the drone layer, the station's event log and
  the operator's pending inputs with sentinel values, and offer a query from a later tick after a
  seek back; none of it reaches what the layers draw, and in the Picture lens the same sentinels do
  (`the View-as frame path reads the drone query and nothing else (D1)`,
  `a_drones_view_is_its_own_knowledge`; the smoke test
  `the three lenses: picture, truth with ghosts, and one drone's own knowledge`).
- **HUD** (spec §7.6): the clock and the rate; the custody figure `● N/12 held`, where 12 is the
  exercise's declared count and more tracks than vehicles reads `· duplicates` rather than clamping.
  When short, it turns amber, pulses amber once for 600 ms when it falls during playback, and says
  why beside it, as in `● 10/12 held  1 unheld · 1 untracked`: the tracks no drone holds, and at
  least how many declared vehicles have no operator track (a floor, since the station cannot tell a
  duplicate track from a second vehicle). A click selects the next unheld track, switching to the
  Picture lens from View as. In Truth the figure becomes the evaluator's count and says so, and its
  tooltip words the custody rule the engine reports (`ViewConfig.custody`). Beside it: the fleet by
  activity, with a patrolling drone counted as searching, as on the map; and messages per
  drone-second over the last 10 simulated seconds. The clock changes at most four times a second,
  the other figures at most twice (`hudMath` and `Hud` tests; the smoke test
  `the HUD sums up custody and the timeline marks and steps through events`).
- **Timeline** (spec §7.5): play and pause, rates 1× to 16×, scrubbing, and one mark per
  detection, handoff, drop and operator input up to the simulated horizon. Next and previous event
  step between them. An input after a seek back to a tick behind the simulated horizon branches the
  timeline and discards the recorded future, with a notice; an input at the horizon does not
  branch, so an input still pending there stays (the smoke tests
  `the branch notice shows only when an input discards simulated ticks; at the end, next says so`
  and `an input at the horizon after a seek keeps an input still pending for the next tick`). The
  events are derived per tick for display and are not simulation state
  (`display_events_follow_the_operator_picture_and_custody`,
  `display_events_regenerate_identically_after_a_restore`, which covers a custody world;
  `timelineMath` tests).
- **Operator inputs** (spec §7.5): drawing a priority watch area (`W`) and setting a track to high
  priority (`H`). Both pass through the ground station as recorded inputs. The station keeps one
  versioned intent, follows the picture's renames, drops tracks the picture drops, and broadcasts
  the intent whole when it changes; each drone keeps the newest version it hears from the station. A
  high-priority track gets two custody slots by the drones' slot rule, which the station also
  applies to report each track's slot count in the frame. The view shows each input as pending until
  the event log shows the station applied that input, which in M1 is the tick it was scheduled for.
  The engine refuses up front an input the station could not apply, and the view shows its reason: a
  watch area with fewer than three vertices or a priority outside (0, 100]; an input for a tick
  after the run's last; and a live high-priority input (set or clear) for a track the operator
  picture no longer holds, for example one just renamed. The draw tool keeps every vertex on the
  tile. `W` pressed at the run's last tick, `3` with no drone selected, `H` with no track selected
  and View as while drawing each say at once why nothing happens; one exception, an outline still
  open when the run ends, is a named limit (`tests/intent.rs`;
  `a_high_priority_track_draws_a_second_custodian`;
  `the_engine_refuses_an_input_the_run_would_never_apply`;
  `a_priority_input_naming_a_track_the_picture_no_longer_holds_is_refused`;
  `area_priorities_are_bounded_above`; the smoke tests
  `an operator draws a watch area and sets a track to high priority, each pending until the ground station applies it`
  and
  `a degenerate outline cannot be placed, and an input the engine refuses shows the engine's reason and does not stay pending`).
- **Determinism.** Native and WASM runs give identical per-tick digests for all six scenarios at
  full length, and the Valley Watch and Crossing cases replay both new inputs; Crossing sets high
  priority and later clears it (`bash tools/parity/parity.sh`: six `parity ok` lines). Removing
  either kind of input from either case changes the final digest. The watch areas in both cases, and
  high priority in Valley Watch, also change how the drones behave; in Crossing the test asserts
  that high priority does not, because no drone other than its custodian knows that vehicle under
  the station's identity (Honest limits)
  (`crossing_parity_inputs_change_the_digest_and_do_what_they_are_for`;
  `valley_watch_parity_inputs_change_the_digest_and_how_the_drones_behave`, ignored by default and
  run for this note; `operator_inputs_resume_identically_from_a_snapshot`).
- **The engine contract.** The TypeScript mirror of the engine's types is pinned three ways:
  - fixtures generated from Rust values (`committed_web_fixtures_match_the_generator`), the drone
    activity codes among them;
  - every fixture decodes to exactly its JSON, and strict decoders fail with the field's path
    (`the engine contract` tests);
  - a smoke test that round-trips a drone view and two inputs through the WASM build
    (`the event log, the drone view and operator inputs work through the worker`).

  The WASM API gains `checkInput`, `droneViewJson`, `droneCoverage`, `droneMessagesSent` and
  `viewConfigJson`: the resolved search grid, sensor limits and custody rule, so the web app
  restates no engine default (`the_view_config_is_the_resolved_grid_and_sensor_the_engine_runs`).
- **Review agents** (spec §11): `readability-auditor`, `cold-visitor` and `autonomy-reviewer` in
  `.claude/agents/`.

## What changed since M1b (carried-forward items)
| Item | Resolution | Evidence |
|---|---|---|
| The "Why?" panel renders decision records | Drone panel with the reason and the options, every row with its factors | `the panel explains a selected custodian and inspects the track it holds` |
| Decision records gain unpruned alternatives | The chosen option, the best slot on another track, the best other search cell, and `chosen` | Tests and counts above |
| Tests for `HandoverTimedOut` and the take-back | Pinned: a timed-out handover releases the slot | `an_outbid_custodian_gives_up_when_the_new_one_never_reports`, `a_custodian_handing_over_takes_the_slot_back_when_the_new_claim_lapses` |
| `Reason::Started` fired for 5 of 50 drones | Every drone's first decision | `every_drone_records_that_it_started_on_its_first_tick` |
| `skein handoff --scenario` panicked on other worlds | Refused with the reason | `only_the_ridge_world_can_be_checked`, `handoff_refuses_a_bundle_that_is_not_the_ridge_world` |
| Operator inputs | Through the ground station, versioned intent, pending in the view | `tests/intent.rs`; smoke test |
| Custody summary in the HUD | `● N/12 held`, with why it is short | `hudMath` tests |
| Missing §8.2 probes | Frame time with the full view and interaction response, desktop; the rest in M1d | Budgets below |
| Look-ahead and thinned snapshots | Not in M1c: M1d | — |
| Identity collisions; custody-link residual | Not in M1c: M2 (controller ruling) | — |
| Transit-aware positioning | Not in M1c: M5 or later (controller ruling) | — |
| `SNAPSHOT_FORMAT` | 4 | `operator_inputs_resume_identically_from_a_snapshot`; parity snapshot-resume |

### Behaviour changed from the plan during execution
Review rulings changed the plan's code in these places, each pinned by the tests named:
- **Engine and contract.**
  - The engine refuses invalid inputs in `Sim::apply` and `Sim::schedule`
    (`SimError::InvalidInput`), and an input for a tick after the run's last
    (`SimError::InputAfterEnd`); the worker asks first with `checkInput`, so a refused input does
    not branch the timeline (`the_engine_refuses_an_input_the_run_would_never_apply`,
    `an input the engine refuses after a seek back keeps the logged future`; the CLI's input log
    names the file and the input,
    `an_input_log_with_an_input_after_the_runs_end_is_refused_naming_file_and_input`).
  - `check_input` and `apply` (the live path) also refuse a high-priority input for a track the
    operator picture does not hold, which the station would otherwise drop after logging it as
    applied; `schedule` (replay, parity) does not, since a recorded input can precede its track's
    birth (`a_priority_input_naming_a_track_the_picture_no_longer_holds_is_refused`).
  - An area's priority must lie in (0, 100], and a patrol area needs a finite radius: a priority
    near the largest float overflowed a custodian's bid to infinity
    (`area_priorities_are_bounded_above`, `operator_inputs_are_bounded`).
  - `DroneView` carries the drone's own copy of the intent and its own activity, so View as draws
    its watch areas and its symbol from the query alone (`a_drones_view_is_its_own_knowledge`).
    `DroneInfo` carries the tick it answers for (`the_drone_query_carries_the_decision_record`).
  - The frame's track layer gains a `slots` column (`TRACK_STRIDE` 13), computed by the station with
    `skein_autonomy::custody::track_priority`, the one slot rule the drones also use, so the
    panel's `custodians N of M` counts against the slots a Junction watch (priority 2) track really
    has. The test compares the column with the square's geometry and with the drones' own records
    (`a_tracks_slots_come_from_its_area_or_the_operators_high_priority`,
    `each_operator_track_carries_the_slots_the_drones_give_it`).
  - `WasmSim.viewConfigJson`, with the custody rule; the activity codes pinned by a generated
    fixture (What works).
  - The handoff display-event test checks each event's track independently rather than restating
    the counting rule (`display_events_follow_the_operator_picture_and_custody`).
- **The view.**
  - View as draws the drone at its query position, computes focus from the drone's own claims after
    the swap, and takes watch areas from the drone's intent; nothing of the station's layers, the
    drone layer or the event log is read (D1 tests above). The selected drone's query follows the
    same seek rule.
  - Pending clears only on the input's own event, at or after its scheduled tick. Drawn vertices are
    kept on the tile and rounded to 0.01 m before sending, and the match allows 1e-6 m:
    `serde_json` without `float_roundtrip` reads some 17-digit decimals one unit in the last place
    off, so an area drawn at full precision could stay pending for ever
    (`each pending input is cleared by its own event only (D2)…`,
    `a vertex of 17 significant digits comes back from the engine 1 ULP off…`,
    `the_engine_reads_centimetre_vertices_exactly`).
  - The label solver never drops a box: bucket lists share one preallocated pool with no per-bucket
    cap, and past it the overlap test reads every box
    (`sixty-four labels with their symbols in one bucket…`); its obstacle capacity holds every mark
    the stage can draw plus the chrome. An alert covers a symbol rather than hide
    (`COVER_PRIORITY` 6, `an alert covers a symbol rather than hide, but never another label`).
    Leaders are 2 px in the label ink, stroke-aligned, with their paths kept clear, and later labels
    keep off earlier leaders.
  - One activity-code table and one classification: a patrolling drone counts as searching in the
    symbols, the badges and the HUD's fleet bar alike.
  - One figure cadence, `FIGURE_HZ` = 2, read by every 2 Hz figure
    (`figure cadence (spec §9 rule 7)`).
  - A branch only for an input behind the simulated horizon (Timeline above).
  - Focus and context dims in one step, and the loading screen names its real stages without
    animation (spec §9 rule 8).
  - Mission-area outlines are draped on the terrain and drawn opaque, premixed from the palette,
    at 3:1 or more against the lit terrain; the canvas is `flat` (no tone mapping), so what renders
    is the token (`mission area outlines keep the intent hue and reach 3:1…`,
    `every canvas draws the tokens as written: flat, without tone mapping`).
  - Every "Why?" row shows its factors (the plan printed them on the chosen row only), and the
    track panel shows the custodian's current NIS rather than an NIS history (Honest limits).
  - The falling custody figure pulses amber, not red: red means a dropped track only.
  - `@react-three/drei` was removed; no code used it (owner decision).
- **After the readability audit** (Readability below): the Truth ghost carries the dark halo
  (`b482995`), labels keep 2 px from each other, leaders and the chrome (`5a19e67`), and the short
  custody figure says why it is short (`3812f53`).
- **After the final reviews** (Reviews below): the fix wave `770e232`..`da2e3a6`.

## Reviews
Two reviews read the branch at `c6ce573`, the autonomy review its crates only; their findings were
fixed or recorded before this release note, in 13 commits (`770e232`..`da2e3a6`).
- **Final whole-branch review:** 0 Critical, 2 Important, 12 Minor. It traced one value of each
  lens from the engine to the pixel.
  - Fixed: a stale drone query after a seek (Important); one activity-code table; a branch at the
    horizon dropping a pending input; vertices off the tile; the HUD under View as; the drone
    panel's caption; one cadence constant; raw frame offsets in the capture spec; the custody rule
    from the engine; refused actions saying why at once; View as while drawing; the obstacle
    capacity.
  - Recorded as named limits (Honest limits): watch areas cannot be removed (Important); the
    footprint's centre in the Picture lens. A high-priority input for a track renamed before it
    applies was fixed instead, by the autonomy review's refusal.
  - Items it declined to judge became M1d items (Honest limits): the playback state shown at the
    end of the run, the test hooks in production builds, and two costs for the laptop measurement.
- **Autonomy review** (the spec §11 agent, on the crates): no blocking findings. The information
  boundary and the determinism rules hold. The `track_priority` refactor is digest-identical at
  every tick: a worktree build of the commit before it and the reviewed commit gave identical digest
  streams for Crossing, seed 3, over 6,000 ticks and Valley Watch, seed 1, over 12,000. Parity
  covers both inputs, set and clear.
  - Fixed: a high-priority input accepted, logged as applied and silently dropped (the one
    should-fix); bounds on priorities and patrol radii; three tests strengthened: the slots column
    checked against the drones' own records, the Crossing ablation's claim asserted, and the
    event-restore test run on a custody world.
  - Recorded: parity never renames or drops a high-priority track (native tests cover it);
    wording on CBBA's shared task list and on both directions of the identity limit (the study
    note, and Honest limits).
- **Fix-wave review** (scoped, `c6ce573..da2e3a6`): Approved; 0 Critical, 0 Important, 2 Minor.
  Its Minor 2, four inaccurate code comments about the query's tick and the input check, was fixed
  in `ccf617e`. Its Minor 1, the draw tool's end-of-run check while an outline is open, is parked
  for M1d (Honest limits).

Gates at `da2e3a6`: `cargo test --workspace` 265 passed, 2 ignored; `npx vitest run` 329 passed in
43 files; `npm run smoke` 23 passed; parity six of six with the same final digests as before the
fix wave; `bash tools/metrics/summaries.sh --check` clean.

## Readability (spec §9)
The `readability-auditor` agent audited `81c6a86`: rules 1, 3, 5, 6, 7, 8 and 9 passed; rules 2
and 4 failed. The failures were small enough to fix here, and a scoped re-audit of rules 2 and 4 and
the five-second test on `3a86943` passed both. The source between those two commits changed only
in the three fixes and a CSS rename (`3a86943`). The later fix wave changed UI edge cases (above)
and was not re-audited; the automated suite, re-run at `da2e3a6`, gave the same figures.

| Rule | First audit, `81c6a86` | Re-audit, `3a86943` | Evidence |
|---|---|---|---|
| 1 Colour only for meaning | pass | not re-audited | `colour discipline (spec §9 rule 1)` 5/5; `the map stays below every symbol in luminance`; every reference scene viewed: blue friendly, yellow tracks, amber only for attention, the Truth lens grey. No track dropped in any capture, so red was not checked by eye |
| 2 Screen-space symbols | **fail** | **pass** | First: the Truth ghost had no halo and measured 2.81:1 over a track ellipse's fill (`m1c/valley-watch-3100-truth-near.png`). Re-audit: its stroke measures 5.08:1 to 5.77:1 against its halo (`m1c/valley-watch-3100-truth-near.png`, `m1c/valley-watch-3100-truth-ghost-2x.png`); at least 57 friendly pixels round a drone in all 30 map scenes; drone frames 20 px wide near and far in 3D (`readability/valley-watch-4200-1920x1080-3d.png`). The ghost in 3D was not captured, so not checked |
| 3 The tactical map by default | pass | not re-audited | `viewMode: 'map'` by default; every scene opens on the map; `M` returns to it (`m1c/valley-watch-3100-map-again.png`) |
| 4 Labels never overlap | **fail** | **pass** | First: 0 overlaps and 0 hidden alerts in 36 scenes, but seven label pairs touched with no ground between them, six in reference scenes (three in `readability/valley-watch-600-1600x900-map-3x.png`) and one in `m1c/valley-watch-4200.png`. Re-audit: 45 scenes, the five-second scene and the sweep: 0 overlaps and 0 pairs closer than 2 px; of the seven pairs, five moved apart and in two the lower-priority label hid. The auditor's pixel scan agreed with the suite's least gap in 43 of 46 scenes; it cannot see pills over the dark stage background |
| 5 Detail follows zoom | pass | not re-audited | `label tiers (spec §9 rule 5)` 3/3; far-tier scenes show only badges, area labels and `GS`; every near-tier drone label carries its altitude |
| 6 Focus and context | pass | not re-audited | `focus and context (spec §7.4, §9 rule 6)` 5/5; `m1c/valley-watch-3100-selected.png`: unrelated labels and strokes drawn at 40 % |
| 7 One family, tabular, ≥ 12 px, AA contrast, limited rate | pass | not re-audited | Contrast and type tests pass; smallest label type 12 px in every scene; one family, rendered in the system fallback (Inter is not bundled); `rates.json` within its limits |
| 8 Motion means something | pass | not re-audited | Code read (no suite covers it): three animations, the custody figure's 600 ms pulse on a fall, the map↔3D move on `P`/`M` only (a cut under reduced motion), and entities interpolated between ticks. Focus dims in one step; no CSS transition; the loading screen is static |
| 9 Video-safe lines | pass | not re-audited | `every line is at least 1.5 px, and no width is written outside lineWidths.ts or a --line-* token`; no hairline seen at any zoom |

The automated figures behind them (`@readability`, `web/captures/readability/results.json` and
`rates.json`, re-run at `da2e3a6`; the scene and sweep figures are the same as at `3a86943`, and
the rates vary a little from run to run):
- **45 reference scenes** (Valley Watch, seed 1; ticks 600, 3,100, 4,200, 6,000 and 11,000 × three
  viewports × the default map, the map zoomed about 3× and 3D): 0 overlapping label pairs; 0 pairs
  closer than 2 px (least gap 2 px); 0 hidden labels of priority 6 or more; smallest label type
  12 px; at least 57 friendly-blue pixels around the most isolated drone on every map scene (floor
  40), a check of the symbol's size and presence.
- **Hidden-alert sweep** (1600 × 900, default map, ticks 100 to 12,000 every 100, 120 ticks): with
  the cover fallback, 0 alerts hidden, 0 overlaps and 0 close pairs; with it switched off (a test
  switch), 10 alerts hidden at 9 ticks. The "0 hidden" holds for scenes with no selection: a
  selection lowers unrelated labels by 2 priority points, so a dimmed alert does not cover symbols
  and can hide (the layer still counts it in `data-hidden-high`).
- **Rates**, over 5 s of 16× playback (headless): at the middle tier the busiest clock changed 12
  times and the busiest other figure, label or badge 5 times; at the near tier 20 and 9. The limits
  are 21 (4 Hz) and 11 (2 Hz). Headed, at the display's 359 Hz (`rates-headed.json`, at
  `da2e3a6`): 20 and 5 at the middle tier, 20 and 9 at the near tier.
- **Five-second scene**, the earliest tick from 3,000 with exactly one unheld track: tick 4,200
  (07:00), `one-unheld.png`. The HUD reads `● 10/12 held  1 unheld · 1 untracked`: one operator
  track no drone holds, and at least one declared vehicle with no operator track.
  - First audit, blind, from the screenshot alone: "10 vehicles held; T12.28 is in trouble". The
    right answer: `● 10/12 held`, T12.28. A match. The auditor noted that the HUD was two short
    while the map flagged one; the breakdown `3812f53` answers that.
  - Re-audit: the same answer, a match, but not blind: an image read failed and the auditor read
    `results.json` first.

Contrast, line widths and type are also checked on the tokens without a browser
(`readability.test.ts`): panel and HUD text reaches 4.5:1; label text 4.5:1 on its pill over any
map ground; every symbol colour 3:1 against its halo and the lit terrain; the Truth ghost's stroke
3:1 against its halo over its worst ground, a track ellipse's fill included; mission-area outlines
3:1 against the lit terrain and the valley floor. Rendered contrast was checked only by the
auditor's spot measurements (the ghost, the dimmed labels).

## Budgets (spec §8.2)
| Budget | Target | Measured | Source |
|---|---|---|---|
| Engine tick, Valley Watch (M1), WASM | ≤ 3 ms | 1.4404 ms (Node; 1.9283 ms per tick in the slowest 100-tick window); 1.8997 ms in headed Chromium during 16× playback (M1b: 0.9273 and 1.4181 ms) | `tools/perf/wasm-tick.mjs`; perf-m1c.json `meanStepMs` |
| Engine tick, Valley Watch (M1), native | — | 1,267.10 µs and 1,297.80 µs (M1b: 799.36 µs) | `skein bench --ticks 12000`, two runs |
| Render frame p95, desktop, full view | ≤ 16.7 ms | 2.89 ms at the display's 359 Hz refresh (3,559 frames in 10 s; worst 8.30 ms); 0.60 ms uncapped (29,523 frames in 10 s) | perf-m1c.json, perf-m1c-uncapped.json |
| Interaction response, desktop (median / worst of five) | Visible ≤ 100 ms; next paint ≤ 200 ms | Select 4.29 / 6.60 ms; lens switch 4.09 / 10.00 ms; command 3.80 / 5.00 ms; scrub 153.00 / 206.00 ms: **missed** | perf-m1c.json `interaction` |
| Engine state to screen, 1× | ≤ 100 ms | not yet measured (M1d) | — |
| Time to interactive, desktop | ≤ 3 s | 195 ms (time to the first frame, a proxy) | perf-m1c.json `timeToFirstFrameMs` |
| Laptop and phone rows; LCP and CLS | as §8.2 | not yet measured (M1d) | — |
| WASM size, gzipped | ≤ 1.5 MB | 209,493 bytes (M1b: 193,503) | `gzip -c web/dist/assets/*.wasm \| wc -c` |
| Terrain tile | ≤ 5 MB | 2,097,152 bytes | `ls -l scenarios/tiles/valley-of-fire/height.u16` |
| Seek within simulated time | ≤ 500 ms | 77.50 ms (10,920 → 55) | perf-m1c.json `seeks` |
| Seek ahead of simulated time | ≤ 500 ms | 5,831.90 ms (1,416 → 4,440); 13,164.79 ms (4,440 → 10,920); 2,253.00 ms (55 → 12,000): **missed** | perf-m1c.json `seeks` |

The browser figures come from `PERF=1 npx playwright test --grep @perf --headed` at `da2e3a6`
(`web/captures/perf/`, measured 2026-09-27 at 20:00 local time). The probe opens Valley Watch,
seed 1, at 1600 × 900, seeks to tick 3,000 and selects a custodian (the panel and its footprint),
with the labels on the default map. Its throttle check passed: playback's median frame interval
(2.79 ms) matched the page's own at rest (2.80 ms before playback, 2.79 ms after the interactions),
and the page's visibility never changed.

The frame interval is the time between `requestAnimationFrame` callbacks during 10 s of 16×
playback. With vertical sync it cannot fall below the display's refresh interval (2.78 ms at
359 Hz), so a p95 at that interval means at least 95 % of frames kept up with the display; the worst
frame took 8.30 ms, about three refresh intervals. The uncapped run
(`--disable-gpu-vsync --disable-frame-rate-limit`) gives the frame's own cost. M1b's 2.90 ms came
from a different run and is not comparable.

Interaction response is timed in the page, from the input event's time stamp to the first paint
showing its effect. The five scrubs land 50 to 99 ticks past a snapshot (one every 100 ticks), so
each re-simulates up to 99 ticks: 115.20, 196.89, 153.00, 95.10 and 206.00 ms, four of five over
100 ms and the worst 6.00 ms over 200 ms. The probe's high-priority commands, sent after the
scrubs had moved the playhead back behind the simulated horizon, branch the timeline, so the seeks
ahead re-simulate from about tick 1,416.

## Behaviour checks (spec §8.1, §13), unchanged from M1b
- Ridge Handoff, 150 m, seeds 1–100: 100 successes, 49 handoffs, 49 in time (`skein handoff`,
  0.446 s wall).
- Tall-ridge diagnostic, 350 m: 97 successes; 27 handoffs, 27 in time; 3 failed crossings, all
  with a missed tick; lost ticks 0 infeasible, 140 missed (0.409 s wall; reported, not gated).
- Valley Watch custody, seeds 1–20: mean 0.828374652777778, threshold 0.80 (owner decision),
  `"passed": true` (`skein check-custody`, 21.636 s wall).
- Duplicate custody and custody links on Valley Watch (M1), seeds 1–3, print as in the M1b release
  note: 1,247 of 462,857 link-ticks on a neighbouring vehicle, 1,232 of them with the two vehicles
  within 50 m (`custody_quality`, reported, not gated).

## Scale probe (reported, not gated)
| Drones | Native mean tick, Valley Watch (M1) | M1b | Source |
|---|---|---|---|
| 50 | 1,267.10 µs | 799.36 µs | `skein bench --ticks 12000` |
| 200 | 8,103.15 µs | 5,402.32 µs | `skein bench --ticks 1000 --drones 200` |
| 500 | 30,524.13 µs | 26,146.57 µs | `skein bench --ticks 500 --drones 500` |

Valley Watch (M0) patrol, whose code M1c does not change: 333.35 µs natively (M1b: 333.98 µs);
0.4161 ms in Node's WASM (0.6488 ms in the slowest 100-tick window). Snapshot at the end of Valley
Watch (M1): 1,114,015 bytes (M1b: 1,111,624); Valley Watch (M0): 109,321 bytes (M1b: 109,218)
(`tools/perf/wasm-tick.mjs`). Parity over the six cases took 133.100 s wall
(`time bash tools/parity/parity.sh`).

## Honest limits
- **Scrub response misses its budget:** 153.00 ms median and 206.00 ms worst over five scrubs,
  against 100 ms to a visible response and 200 ms to the next paint. A scrub restores the snapshot
  at or before the tick sought and re-simulates up to 99 ticks. Seeking ahead of simulated time
  still misses 500 ms (5,831.90 ms from 1,416 to 4,440; 13,164.79 ms from 4,440 to 10,920). The
  owner chose to ship M1c with the scrub over budget; both are M1d's.
- **Unpruned alternatives cost tick time.** The plan predicted +58 % in native tick time from
  recording the passed-over options every allocation round. Task 16 measured it: it built each
  engine commit from a clean export and benched it twice, alternating, on this machine, and the
  native tick rose from 790.61 and 818.51 µs at `0c12847` to 1,275.05 and 1,277.05 µs at `6ffb50f`,
  the commit that adds the options (+61 % in the first round, +56 % in the second); no later engine
  commit moved it beyond the spread between rounds. This release measures 1,267.10 µs against M1b's
  799.36 µs (+58 % on the first run). The same engine code runs every seek: the headed seek from
  4,440 to 10,920 took 13,164.79 ms, against M1b's 9,000.10 ms. The owner chose to compute the
  options every round, so the record explains a decision with the knowledge the drone had when it
  made it; the WASM tick stays under its 3 ms budget.
- **Drone state in the Picture and Truth lenses** (plan departure 5). The tracks and the fleet
  positions are the ground station's own. The station receives the drones' allocation gossip but
  does not keep it, so each drone's symbol state and its link are read from the drone. On M1c's
  ideal channel the two agree; under M2's losses they will not. M2 makes activity station
  knowledge, an engine change. The slot count in `custodians N of M` is the station's own, from its
  intent and its estimate of the track.
- **The selected drone's footprint, in the Picture lens, centres on the drone's own position** from
  its query, not on the symbol at the station's dead-reckoned position. The query is asked twice a
  second of wall time, so the ring can trail the symbol by the flight since the last answer, more at
  high playback rates. A second named exception to the Picture rule.
- **High priority depends on drones naming the vehicle as the station does.** Drones match a
  high-priority track by identity, and one vehicle can carry different identities at different
  nodes (M1b's identity-collision limit). A drone whose identity for the vehicle differs from the
  station's keeps the vehicle's area priority, so for that drone high priority adds no second slot
  (`a_drone_raises_a_high_priority_track_that_carries_the_stations_identity`); in the Crossing
  parity case, high priority on (2, 5) changes no drone's behaviour for that reason, and the test
  asserts it. The same matching can also go the other way, giving two slots to a different vehicle
  that a drone knows under the station's identity. M1c makes the missing custodian
  visible: the track panel shows `custodians N of M` in amber whenever a track has fewer custodians
  than slots, as a natural run shows for a two-slot track in Junction watch
  (`m1c/valley-watch-two-slot-track.png`: T12.28, `custodians 1 of 2`). The identity-collision
  design is M2's.
- **After a station rename, a high-priority track can count as ordinary for one allocation round.**
  A drone applies its own rename a tick before the station's renamed intent reaches it, so a second
  custodian can retire its slot and bid again (M2, with the identity work).
- **Pending ends when the station applies an input.** The engine refuses up front an input the
  station would drop. One silent case remains: a track the picture drops on the very tick the input
  applies, which follows the stated rule that high priority ends when the picture drops the track.
  The drones' receipt ("applied at the station, not yet acknowledged by the drones", from each
  drone's `intent_version`) is a separate state, for M2.
- **Intent is broadcast only when it changes.** On M1c's ideal channel every drone hears it the
  next tick. On M2's lossy channel a drone that misses the one broadcast keeps an old version, so
  M2 needs a rebroadcast or version gossip.
- **A watch area cannot be removed or changed once placed** (final review). The workaround is to
  seek back before it and branch, which discards everything simulated since. Removal needs a way to
  select an area and a new input (M1d).
- **The track panel shows the custodian's current NIS, not an NIS history** (spec §7.4): the ground
  station keeps no history per track (M1d or M3).
- **The custody history lists custody wins; releases are not logged,** so it can name more drones
  than hold the track now. The panel says so.
- **No coverage-staleness tint in the Picture lens.** Spec §7.1 sketches one, but the ground station
  keeps no coverage grid; View as Dnn shows one drone's. M1d decides between merging coverage at
  the station and dropping the tint from the spec.
- **The viewed drone's position is its navigation solution,** which M1 fills from truth (spec
  §6.9). It becomes an estimate in M4.
- **Worker memory.** A full session keeps 120 snapshots after tick 0 at up to 1,114,015 bytes each:
  133,681,800 bytes (127.4 MiB) at the end-of-run size, which puts the phone budget at risk (M1d).
- **Not measured yet:** the laptop and phone rows, engine state to screen, largest contentful paint
  and layout shift (M1d). The desktop display refreshes at 359 Hz, so each interaction figure
  includes a wait for the next frame of up to 2.78 ms; at 60 Hz it would be up to 16.66 ms. Two
  costs the desktop hides are for M1d's laptop measurement: the store copies the event list on each
  frame that brings events, and the label layer measures each new text in the DOM.
- **No axe check on the running app** (spec §8.1). Adding `@axe-core/playwright`, which spec §10
  lists but the repository does not install, is deferred to M1d: the owner decided on 2026-09-27
  to add it there. Contrast is computed from the palette tokens; on rendered pixels only the
  auditor's spot measurements checked it.
- **Fonts.** No font is bundled (owner decision). Where Inter is not installed, the app renders in
  the system UI font; the readability checks measure what renders.
- **Not built from the design direction:** the ring pulse on a custody change, `F` framing,
  double-click framing, the right-click track menu, the panel's content fade and the pending dot's
  pulse (plan departure 7).
- **The five-second scene still has a trap.** The `T12.26` and `T12.28 unheld` labels flank one
  visible symbol, because T12.26's lies under T12.28's and custody links meet there, so at a glance
  the unheld track can look held (both audits, `readability/one-unheld.png`).
- **Smaller open items from the reviews**, each with its milestone:
  - some drones go unlabelled at the middle tier: crowded custodians lose their labels to higher
    priorities, and drones in a 96 px bucket of fewer than three get no badge (M1d, with badge
    hysteresis);
  - count badges have no hysteresis, so a small pan can regroup a cluster (M1d, world-anchored
    buckets);
  - label obstacles are the marks the layer passes in: stalk feet, and symbols whose centre is off
    screen, are not avoided, and obstacle boxes are rectangles round rounded frames, so a leader is
    sometimes refused where the ink would clear (M1d);
  - the Truth ghosts draw above the line layers (M1d);
  - the 3D camera has no terrain collision, keeps a focus hidden behind a ridge as its pivot, and
    jumps slightly at its clamp limits (M1d, judged by the cold-visitor run);
  - the global shortcuts (`1`, `2`, `3`, `M`, `P`) still work while the keys dialog is open (M1d);
  - the timeline thumb's alignment with the marks was verified in Chromium only (M1d);
  - the branch notice is not stage chrome, so a label can touch it
    (`m1c/valley-watch-branch-toast.png`, re-audit) (M1d);
  - an area label's leader ends at the area's centroid, which can be empty ground beside an
    unrelated track (first audit) (M1d);
  - the refusal notice for a track no longer in the picture carries the engine's
    "invalid operator input:" prefix, unlike the others (M1d polish);
  - the HUD shows playback running at the end of the run with nothing moving; this predates M1c
    (M1d);
  - the test hooks (`window.__skein*`) ship in production builds: gate them before a public URL
    (M1d);
  - the draw tool's end-of-run check misfires if the run ends while an outline is open, since
    drawing does not pause playback: `W` pressed again says the area is refused while the tool
    stays open, and placing the outline gets the engine's refusal, worded in ticks, after the whole
    outline is drawn (M1d; fix-wave review);
  - the Truth ghost in 3D was not audited (M1d re-audit);
  - the fixture guard is advisory: a new enum variant must be given a match arm beside the samples,
    which prompts a sample, but nothing enforces the sample itself (M2, which adds message types);
  - the evaluator's in-area weighting counts only the scenario's areas, not the operator's (M5);
  - a snapshot's pending inputs are not validated when it is loaded; every snapshot comes from the
    engine itself in M1 (M3, whose share links load sessions);
  - `skein run --ticks` can run past a scenario's duration, while an input log is checked against
    the duration, so an input for those extra ticks is refused (a debug affordance; nothing
    committed uses it).
- **Still open from M1b:** identity swaps between close vehicles (JPDA or MHT), cross-node identity
  collisions and the custody-link residual (M2), maneuvering NEES (IMM), and transit-aware
  positioning for tall ridges (M5 or later).

Screenshot paths are relative to `web/captures/`, which git ignores; `@capture` and `@readability`
regenerate them. Later runs wrote to the same paths, so those files now show the code at
`da2e3a6`, and the audits' evidence survives as their reports describe it.

## Carried forward
- **M1d** (outline in the roadmap):
  - look-ahead snapshots, thinned with distance from the playhead, and a scrub that shows the
    nearest snapshot at once; smaller snapshots;
  - the §8.2 probes on the laptop and the phone, engine state to screen, LCP and CLS; axe on the
    running app (the owner's decision, 2026-09-27);
  - removing a watch area;
  - the "About the model" panel, the README with a GIF, and the architecture diagram;
  - Vercel preview configuration and a documented local preview command, with the test hooks gated;
  - the cold-visitor run and its five-second test, then a readability re-audit; the font decision;
    mission-area prominence together with the area fill; the coverage tint in the Picture lens;
  - badge hysteresis, the branch notice as chrome, the draw tool's end-of-run check while an
    outline is open, and the smaller review items above;
  - the M1 release note and study note.
- **M2:**
  - identity collisions and the custody-link residual, with high priority resolved across
    identities and the one-round lag after a rename;
  - the Picture lens from what the station received: activity as station knowledge (departure 5);
  - intent under loss and partitions (rebroadcast or version gossip), and the drones' receipt of
    it: "applied at the station, not yet acknowledged by the drones" (their `intent_version`);
  - an enforced fixture guard, as the message types grow.
- **M1d or M3:** a per-track NIS history for the track panel.
- **M3:** the command layer builds on `OperatorInput::validate`, `checkInput`, the draw tool and
  the timeline's branch rule; a loaded snapshot's pending inputs validated before share links load
  sessions.
- **M4:** the drone query's position from the drone's own navigation state; per-class symbols.
- **M5:** the central baseline; the evaluator's in-area weighting for operator areas;
  transit-aware positioning (M5 or later).
- **M7:** airframe models at the near tier, lighting and atmosphere.
