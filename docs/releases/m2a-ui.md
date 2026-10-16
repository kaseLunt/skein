# M2a Radio, UI part — release note

M2a's UI part is done on branch `m2a-ui`: the station's contact knowledge on the map, the Mesh
readout, the station's card for a drone it does not hear, Truth's true links and ghosts, and Far
Valleys, where the mast brings a shadowed team back. With the [engine part](m2a-radio-engine.md),
M2a is done. The UI builds into the slots the M1.5 frame reserved (M1.5 design §6). **Every gate
passes.** This page is the summary; the evidence follows it.

## Summary

**Raise the mast and the station's direct reach grows from 54.0 % to 90.8 % of the tile at 250 m AGL
([`bench-links.json`](../perf/m2a/bench-links.json)); in Far Valleys the group in its radio shadow is
heard again within 1.0 s of the raise on all 20 seeds, and after it the station hears 99.8 % of the
team's drone-seconds against none with the mast down
([`check-mast.json`](../perf/m2a-ui/check-mast.json)).** Far Valleys keeps Valley Watch's station
site, so the 54.0 → 90.8 % is its own reach too
([`coverage-far-valleys.json`](../perf/m2a-ui/coverage-far-valleys.json) prints 53.6 → 90.4 % at the
design margin of 2 dB). The figures are set by the heartbeat and link-refresh schedule, so they are
the same on every seed; what the 20 seeds test is that the team is out before the raise and that
nobody is still out 5 s after it.

| What | Result | Source |
|---|---|---|
| Far Valleys, 20 seeds: before the raise; heard after it; out at 5 s | 6 drones out in 1 group; 1.0 s; 0, on every seed | [`check-mast.json`](../perf/m2a-ui/check-mast.json) (gated in CI) |
| Same, from the raise to the end: mesh contact with the mast, without it | 0.9984 and 0.0 on every seed (gate: a gain of at least 0.9) | same |
| Far Valleys with the mast off, the whole run | mesh contact 0.026 and custody 0.0 on seed 1 (0.0 on seeds 1–3): the station hears nobody, so the picture holds no track | [`far-valleys-mast-off.json`](../perf/m2a-ui/far-valleys-mast-off.json), [design record](../perf/m2a-ui/far-valleys-design.md) |
| OD26's five-second scene, Cut Off seed 1 at T+06:00 | `10/12 held · 2 untracked`; one silent group, `15 OUT` over `LAST 1:00`, `Mesh 35/50 · 1 group out` in amber; T006 lost beside it | [`five-seconds-cut-off.md`](../perf/m2a-ui/five-seconds-cut-off.md) |
| Departure 5 retired: Picture's links, activity and custody alerts from heartbeats | LINK equals CONTACT's held rows on every tick of the cut world; Valley Watch seeds 1–3: 440,692 link-ticks, none to a drone the station does not hear; against truth, 2,022 (0.46 %) join a neighbouring vehicle, reported | `the_custody_links_are_the_stations_and_match_contacts_held_columns_on_every_tick`; `custody_quality` (c) (`#[ignore]`d, run in release at the close-out; its gated figure is a consistency check); [measurements](../perf/m2a-ui/measurements.md#the-stations-custody-links-against-truth-custody_quality-c) |
| The operator's log names a custody take only from the station's data (Task 15) | Cut Off seeds 1–3: 7, 5 and 6 takes that no heartbeat ever reported were logged before, none after; Valley Watch seed 1: each of 178 wins logged a tick after it, but one re-win the station cannot see | `cut_offs_cut_drones_are_never_named_for_takes_no_heartbeat_reported` (in CI); [measurements](../perf/m2a-ui/measurements.md#task-15-the-operators-log-names-custody-from-the-stations-data) |
| The alert rates, seeds 1–20, counted as the queue counts, its silence rows among them (ISA-18.2: ≤ 2 per 10 min, no window over 10) | The gated custody worlds inside both lines: Valley Watch 0.425 → 0.375 per 10 min, Valley Watch (radio) 0.575 → 0.55, Ridge Handoff and Crossing 0. Cut Off, its silence rows counted, reads 2.458 (the log's 38 annunciations and 21 silence alarms; busiest window 5), past the 2.0 line where the log alone read 1.583: by the owner's ruling it is reported, not gated, a contested world beside Far Valleys (3.563), its one silence alarm a run the scripted cut's designed alarm, not a nuisance alarm. The queue at T+05:10 nothing flagged | [`alerts.json`](../perf/m2a-ui/alerts.json), [measurements](../perf/m2a-ui/measurements.md#the-alert-count-with-the-silence-rows-the-final-reviews-f-1) |
| WASM tick, Valley Watch (radio) (gate ≤ 3 ms) | 1.6545 ms [1.6358–1.6547], 55 % of the budget; the base, `bced299`, 1.6430 ms [1.6337–1.6459] in the same rounds: +0.0115 ms, within the noise | [`wasm-tick.json`](../perf/m2a-ui/wasm-tick.json) |
| The new frame layers at 51 nodes, largest over the run | RADIO_LINK 25,500 B (all 1,275 pairs had a direction up at some sampled tick); CONTACT 1,400 B; MESH 20 B | same |
| Render frame, Cut Off at the cut, every layer on (design §7: p95 ≤ 16.7 ms at 16×) | Truth with Comms: p95 0.9 ms in Relief, 1.19 ms in Imagery; Picture: 1.09 and 1 ms; no long animation frame over 50 ms; labels p95 0.19 ms | [`ui-desktop.json`](../perf/m2a-ui/ui-desktop.json), [`ui-desktop-picture.json`](../perf/m2a-ui/ui-desktop-picture.json), [measurements](../perf/m2a-ui/measurements.md#step-2-the-render-frame-with-every-layer-on) |
| Tests | At Task 17's fix round (`82799e0`): 1,344 web unit tests. At Task 17's head before it (`e5d557c`): 1,340 web unit tests; smoke 78 of 78; `@capture` 61 of 61; `@readability` 11 of 11, every gated count 0. After the final review's fix wave: smoke 74 of 74; parity 9 of 9, every digest as before. The web at Task 16's head (its gates): 1,328 unit tests; smoke 74 of 74; `@capture` 61 of 61; `@readability` 11 of 11, every gated count 0. The Rust, parity and CLI gates: Task 15's, parity 9 of 9. At the close-out: 518 Rust tests; 1,313 web unit tests; smoke 72 of 72; `@capture` 57 of 60, then 60 of 60 after three re-pins | [Gates](#gates) |

**The limits that matter most:** with the mast off, Far Valleys' team holds no custody, since the
station hears nobody; a heard drone's state lags its record by up to the contact time; a silent
group's alert can re-annunciate as its members come back, since the frame carries no group lineage;
"n inside" under View as still counts the viewed drone alone; the out-of-contact outlines are drawn
only on the top-down tactical map, hidden in 3D and on a tilted map alike.
[Honest limits](#honest-limits) lists them all.

Sections below: [What a reviewer sees](#what-a-reviewer-sees) · [What landed](#what-landed) ·
[Departure 5 retired](#departure-5-retired) ·
[The operator's log from the station's data](#the-operators-log-from-the-stations-data) ·
[OD39: NEES and position error](#od39-nees-and-position-error-over-the-full-association) ·
[Decisions](#decisions) · [Budgets](#budgets) · [Gates](#gates) · [Honest limits](#honest-limits) ·
[Carried forward](#carried-forward).

## What a reviewer sees

**Moment 3, "jammed and cut off, still working": Cut Off at the cut** (OD26's scene,
`/?scenario=/cut-off.json&seed=1&at=360`, which opens paused at T+06:00 until Space plays on).
- **Out.** D36–D50 are silent a minute into the scripted cut. Each stays where the station last heard
  it, in the friendly blue a tone darker, with the broken-ring badge; no custody link reaches any.
- **Outlined.** Each member and its badge sits in a 16 px bead of the group's outline, in the neutral
  link ink. The beads join where members are close and never cross open ground, so the ground
  station, 51.7 px outside the outline at 1600 × 900, is not in it (X1).
- **Counted.** The map's label reads `15 OUT` over `LAST 1:00`. The strip reads
  `Mesh 35/50 · 1 group out` in amber with the attention triangle, its tooltip
  `35 of 50 drones heard · 1 group out of contact · longest silent 1:01`. A click opens the Drones list
  at `Out of contact 15`. The queue holds the silence row,
  `D36-D50 · out of contact for 1:00 · 15 drones`, beside T006's loss.
- **Frozen.** D36's card reads `Out of contact · last 1:00 — as last heard at the station`, every field
  from its last heartbeat; its live record shows only in View as.
- **Truth shows it working.** `?lens=truth&comms=1`: a grey ghost at each silent drone's true
  position, joined to its held symbol by an error line; with D36 selected, its cut links broken at the
  midpoint and its fan from the ghost. The lens bar reads `COMMS · 316 weak · 533 cut by script`.

**Moment 4's mast half: Far Valleys** (`/?scenario=/far-valleys.json&seed=1&at=471`, paused there; Space plays on). Ten seconds
before the raise the whole team, D1–D6, is silent near its launch island, one outline,
`6 OUT LAST 7:29`, `Mesh 0/6 · 1 group out`. Five seconds after it all six are heard, the ground
station carries the mast badge and `MAST 90 M`, and no group label is left. The climb, moment 4's
other half, is M2c's.

**The captures**, written to `web/captures/m2a/` (git-ignored, none committed) by
`cd web && npm run build && CAPTURE=1 npx playwright test e2e/capture-m2a.spec.ts --workers=1`; each
checks its scene before the shot:

| Capture | Scene |
|---|---|
| `m2a-five-seconds-cut-off-1600`, `-1366`, `-1366x630` | OD26's scene at three viewports, nothing selected; X1 measured and no badge reading `OUT`; its answers in `m2a-five-seconds.json` |
| `m2a-far-valleys-before`, `-after` | Far Valleys 10 s before the raise and 5 s after |
| `m2a-station-card` | D36 selected: the banner and the footprint at the station's position |
| `m2a-truth-comms`, `-near` | Truth with Comms, D36 selected: the words exact, no outline, the cut fan, `D36 TRUE POSITION` at the near tier |
| `m2a-comms-chevron` | T+08:10: the station's one-way link to D43, dotted with its chevron |
| `m2a-comms-dimmed` | T+07:16 (tick 4360), D16 selected: its fan at full ink, and beside it the station's four weak one-way links to D5, D7, D43 and D47, dimmed, the four faint by design (1.66:1 on lit terrain, `radioLinks.test.ts`), their count read from the scene stats |
| `m2a-group-label-d1-mid` | The group label placed with a heard drone selected |
| `m2a-truth-near`, `-near-d1` | Ghost labels beside `15 OUT` at the near tier |
| `m2a-group-3d` | The silent group in 3D: no outline drawn, `15 OUT` placed clear of every member, each member's no-contact badge visible; the top-down map's outline beside it as the control. A tilted map hides the outline too ([Honest limits](#honest-limits)) |
| `m2a-lens-bar-1095`, `-1143`, `-picture` | The lens bar's words at its narrowest |

## What landed

- **Fleet groups** (Task 1, D23): a scenario's fleet may list groups, each with its own launch area
  and policy; ids run in group order, and no digest moves. No committed scenario uses two (OD38).
- **Far Valleys** (Tasks 2 and 3; OD18, OD38): `skein coverage-map`, the station's reach before and
  after the mast by the model's own loss; `scenarios/far-valleys.json`, one 6-drone team alone in
  Valley Watch's radio shadow, designed from it ([design record](../perf/m2a-ui/far-valleys-design.md));
  `skein check-mast`, gated in CI on a runner of its own; a parity case resuming at 480 s, a second
  before the raise.
- **Contact events and the operator's log** (Task 4, U10; restated by Task 15): `ContactLost` and
  `ContactRegained`; the log names a custody take only from the station's data, and a guard only of a
  drone the station hears, while the churn count still sees every transfer
  ([below](#the-operators-log-from-the-stations-data)).
- **The contract** (Task 4): CONTACT, RADIO_LINK and MESH join `frameStrides` and the web's
  `STRIDES`; the fixtures pin the contact, held-kind, link-kind and radio-flag tables and the station
  card's 13 keys.
- **Departure 5 retired** (Task 5, U6): the custody links and custody alerts are the station's, and
  Picture draws drones from heartbeats ([below](#departure-5-retired)).
- **Silent drones** (Tasks 6 and 7, U3, U4): the silent tone, the no-contact badge and `LAST 0:42`;
  the out-of-contact outline and its `n OUT` label.
- **The Mesh readout and the mast** (Task 8, U9, U12): `Mesh 35/50 · 1 group out`, amber after 30 s,
  its compact and icon forms measured into the strip's crowding rule; the mast badge and `MAST 90 M`.
- **The Drones list and the cards** (Task 9, U2, U8; OD28, D12): the Out of contact group, silent
  drones by group, then `NO REPORT` rows with roster cards; a silent drone's card frozen at its last
  heartbeat; a heard drone's RADIO section.
- **Truth's unheard drones** (Task 10, U1, OD27): a ghost at the true position, an error line to the
  held symbol.
- **The Comms layer** (Task 11, U5, U7; OD29): `C`, off by default, the true links in Truth; its
  Layers row.
- **The silence alerts and the Layers rows** (Task 12): a group out of contact for 30 s (Attention)
  and drones back in contact (Info), in every lens; rows for silent drones, groups, the mast and
  ghosts.
- **The design batch** (Tasks 12b and 12c; [Decisions](#decisions)).
- **The contested scenes** (Task 13): Cut Off at the cut and Far Valleys across the raise in smoke,
  with axe and the laptop's slot inside them; the captures; three contested scenes in the
  readability suite; OD26's five-second record.
- **Budgets and close-out** (Task 14): the frame layers' bytes in `wasm-tick.mjs`; the probe plays
  from `?at=` (U14), so `perf.spec.ts` times Cut Off at the cut; the contested smoke test tilts the map
  a few px and finds the outline gone, then back once untilted (a rig reporting no tilt fails it);
  under `?at=` the probe waits for the start seek to land and the canvas to rest before it measures the
  page at rest; three capture scenes re-pinned where the station's links moved them; this note, the
  study note's §11, the spec amendments and the roadmap.
- **The operator's log from the station's data** (Task 15, after the close-out's autonomy review): the
  log's custody takes come from the station's custody picture, not the drones' records
  ([below](#the-operators-log-from-the-stations-data)).
- **The group label never covers its own members** (Task 16, the close-out's design review, STOP 2):
  each member's cell box is a hard obstacle for its group's `n OUT` in both placement passes, the
  cover pass's too, and before covering anything the label stands by another member on the stage,
  Task 12c's first, then by screen top; with no place clear of them it hides and counts as a hidden
  alert. Every capture scene that places the label checks that it covers no member.
- **The legend says where the outline is drawn** (Task 16, the design review's answer (a)): the Layers
  legend's out-of-contact group row reads the outline layer's own gate. On the top-down map it says
  the group is ringed and labeled `N OUT`; in 3D, on a tilted map and in Truth with Comms on, that the
  outline is not drawn and the badges and `N OUT` mark the group. Each caption is whole in its row at
  1280 px (the smoke test).
- **The dimmed mesh shown, and measured** (Task 16, the design review's answer (b)): `m2a-comms-dimmed`
  is re-pinned at T+07:16, where the station's four weak one-way links draw with nothing selected,
  dimmed beside D16's fan; the dimmed ink reads 1.66:1 on lit terrain beside the full ink's 3.28:1
  (`radioLinks.test.ts`), the ink unchanged.
- **NEES and position error over the full association** (out of the plan, the owner's ruling OD39): the evaluator pairs
  every vehicle it can with a track whose nearest vehicle it is, not only the held ones, and splits position error fresh
  and stale. It moved
  every committed digest, summary and paired arm once, and the snapshot format from 7 to 8
  ([below](#od39-nees-and-position-error-over-the-full-association)).
- **`skein export-run`** (out of the plan, the owner's decision OD36): one run written as JSON lines, a header, a record
  per exported tick and an end record, for an evaluator written apart from the engine. Observation only: it adds nothing
  to the simulation's state, and the run's digest is the same with it as without
  (`an_export_leaves_the_runs_digest_as_it_was`). Its format, `skein-run-export-v1`, is kept outside this repository by
  design (OD36), so the evaluator that reads it is written from the spec, not from this code.
- **The final review's fix wave** (2026-10-15): the Out of contact rows read `1:00 · searching`, whole at 1280 and
  1600 px, where they read `last 1:00 · was s…`; the Comms layer counts the segments its buffers refuse
  (`sceneStats.commsCut`), as the outlines count theirs; and this note's carried items: OD39 and `export-run` above, the
  take counts reconciled, the honest limits, and the design review's polish list in the roadmap
  ([its gates](#gates)).
- **Task 17, the deep link and three UI fixes** (2026-10-15, owner-approved; [its gates](#gates)):
  - **`?at=<s>` lands paused** (U14 as the owner changed it): the app seeks to that second and stays there, so OD26's
    scene still reads T+06:00 seconds later; Space or the Play control plays on. The §8.2 probe still plays from `?at=`
    (`startFlags`' `play`; `startParams.test.ts` and the smoke test that opens the scene's URL).
  - **Space plays and pauses after a pointer click on a button.** The key handler sampled the input's modality only when
    the focus moved, and a click on a button the keyboard had already focused moves none, so Space pressed the button
    again (a Layers click, then Space, closed the panel). A pointer press on the focused control now counts as the
    latest input (`pointerWent`); a button the keyboard reaches still takes Space and Enter as its press (WAI-ARIA APG),
    and a text field keeps Space (`keys.test.ts`, a smoke test).
  - **After a seek the selected track's card names the selected track.** Cut Off seed 1's T014 takes T006's identity,
    D1·#13, at 4,204, and a selection keyed by identity read `T006` back at T+06:00, "not in the operator picture",
    beside T006's lost square. The rule predates M2a (M1.5b's naming rule over M1c's identity-keyed selection); a dropped
    identity's reuse in Cut Off exposed it. A track selection is now the operator track it was made on, keyed by its
    station number ([Decisions](#decisions)). Every reader of it reads one rule (`showsTrack`), so the card and the map
    never name two tracks. Each reader is pinned where the number and the identity part (T014 as D25·#5, or not yet in
    the picture):
    - the card, the ring, the focus dim and the follow rule: `selection.test.ts` and the restated follow tests in
      `store.test.ts`;
    - the list row: `ListPanel.test.ts`;
    - the custodian query: `useSelectionQuery.test.ts`;
    - the HUD's next unheld: `Hud.test.ts`;
    - H: `keys.test.ts`;
    - F's fly, the selected label, the off-screen chevron and the focus a closed card hands back: the seek's smoke test
      (the focus also by `store.test.ts`). A closed card whose number the picture does not hold hands the focus to its
      opener or the rail, never to the row of the track that shares its identity (the review's I-1).
  - **The watch-area drawing hint covers no chrome:** it stands centred in the furniture's second row, where View as's
    legend stands, clear of the lens bar (Truth's with its counts reached past a hint centred in the top row at 1280 px)
    and Map · 3D at 1280, 1600 and 1920 px; the notices step below it (a smoke test).

## Departure 5 retired

M1c's departure 5 drew drone activity and custody links in the Picture lens from the drones' own
state: world truth in the operator's picture. Now:
- **One engine function.** `Sim::custody_holders` reads the station's heard fleet whose last
  heartbeat matched an operator track (U6). The LINK layer and the custody events come from it, so
  M1.5c's custody alerts are the station's too, and the web reads them unchanged. Picture holds no
  drone layer: each fleet row's activity, silence and group come from CONTACT
  (`web/src/scene/contact.ts`).
- **What a link promises:** "the station heard this drone report holding this track in its last
  heartbeat" (the controller's H-2 ruling), not the drone's duty now. The match is made at the
  report's tick: each operator track is moved back along its own velocity to when the slot was
  reported (`held_track_at`), so a passing vehicle no longer takes the link between heartbeats.
- **The tests:** the Picture poison tests and their positive controls in `viewLens.test.ts` (drone
  truth, the selected silent drone's query, the roster card, the true links); the Rust equality test,
  `the_custody_links_are_the_stations_and_match_contacts_held_columns_on_every_tick`, a silent
  custodian linked to nothing; and the two link tests restated against the heartbeat's slot,
  `custody_links_join_custodians_to_operator_tracks` and `custody_quality`'s (c) (`#[ignore]`d, run in release at the
  close-out; its gated figure is a consistency check). On Valley Watch
  seeds 1–3, (c) finds 440,692 link-ticks, none more than 100 m from the slot the drone's last
  heartbeat reported at its tick, and none to a drone the station does not hear. The first of those is
  a consistency check: (c) copies the match's own gate, so it is 0 unless the copy drifts from the
  code (the Step 6 autonomy review's m-3). The figure measured against truth is reported, not gated:
  2,022 link-ticks (0.46 %) join a neighbouring vehicle, 2,014 of them while the two vehicles are
  within 50 m of each other
  ([measurements](../perf/m2a-ui/measurements.md#the-stations-custody-links-against-truth-custody_quality-c)).
- **The figures that moved.** Unheld tracks under the station's links fall on other ticks, so Task 5
  re-pinned the scenes that needed one, each to the first sampled tick where its condition holds
  ([`unheld-scan.md`](../perf/m2a-ui/unheld-scan.md)): the smoke reference scene and the readability
  suite's `ONE_UNHELD_TICK`, 2,600 → 760 (T1.22 → T1.13, on its confirmation tick); the smoke's unheld
  track card, 2,598 → 2,450; the laptop's strip keeps T+04:20 and injects its breakdown. The alert
  rates moved as the table above gives ([`alerts.json`](../perf/m2a-ui/alerts.json); M1.5c's in
  `c-alerts.json`'s history, `a40ac7a`). Three capture scenes pinned under the drones' own
  duties moved too, found only at this close-out's full capture run, and are re-pinned by a scan on
  their own seeds: Cut Off seed 3's custody entry is `custody:5:1968` (was `:1966`), Valley Watch seed
  3's handover sits at 3884 (was 3879), and Valley Watch seed 1's unheld T010 at 2604 (was 2600)
  ([measurements](../perf/m2a-ui/measurements.md#the-captures-063823070119)).
- **OD26's Valley Watch scenes, re-measured.** At T+01:00 (600) and T+05:10 (3,100) the scan finds no
  unheld track and no handover (5 and 11 tracks), and the five-second capture reads M1.5d's answers
  unchanged: `5/12 held · 7 untracked` and `11/12 held · 1 untracked`, nothing flagged at either, the
  same areas named ([`d-five-seconds.json`](../perf/m1-5/d-five-seconds.json)). The queue at T+05:10,
  `alerts.json`'s `queueAt0510`, reads `counted` 0, `worst` null, `nothingFlagged` true and no
  `active` row, as M1.5c's did: nothing flagged.

## The operator's log from the station's data

**The leak** (the Step 6 autonomy review's I-1). Task 4 built each custody entry from the drone's own decision record,
at the drone's own estimate, and dropped it only when the station's 5 s contact rule no longer heard the drone.
- In Cut Off the 5 s custody lease equals the 5 s contact time. So the cut drones saw their teammates' leases lapse on
  the very tick the station last counted them heard.
- The log named their takeovers at ticks 3,040–3,048: 7, 5 and 6 on seeds 1–3. No heartbeat ever reported them, and
  the station lost each drone the next tick.
- Every other entry came a tick before the heartbeat that reported it.

**The rule as built** (Task 15, `71374a9`, `d403f32`, `1a84451`, `ba05ec6`; U10 restated). The log names a custody take
only from the station's own data: the fleet entries (each drone's last heartbeat), the operator picture and the ledger.
- **A take.** A drone is logged taking a track on the tick the station's custody picture first shows it holding that
  track's number, unless the change is a link move (below). The picture is `custody_holders`, the same function the
  custody links and alerts read.
- **The usual causes.** The drone's own win, once a heartbeat reports it; its custody carried onto a renumbered track
  (a merge, so the track's history and a later loss's "last held by" continue); and a drone heard again. A few takes
  have another cause: a drone re-linked after the station's match lost it, or a slot change no win reported (Cut Off
  seeds 2 and 3: 1 and 2, the table's "other").
- **Left out: the station's own link moves.** A report of the same slot re-matched onto another track still in the
  picture is no take, whether or not a new heartbeat brought it. The D48/T010 case is one. So is D23's re-win at 11,107
  on Valley Watch seed 1: its new report named the slot its last one did, and it moved the station's match onto
  another live track, so the move was dropped. Had the match not moved, the station would have seen no change at all. A
  loss and a win again of the same slot between two heartbeats is never a take; a re-win onto another track's slot shows
  as a normal take.
- **The previous holder.** It is the lowest drone the picture showed on the tick before on the taker's very slot,
  still holding it (make-before-break) or let go. A drone on another slot of the track is never the previous holder. A
  drone heard again, or reporting for the first time, names none: such a report says it holds the slot, not whom it
  took it from. A renumber names none too: the drone's custody carried onto the successor is continuity, not a
  handover. That keeps Valley Watch seed 1's handover of T027 from D23 to D11, at 11,100, from being named again on
  T004 a tick later.
- **The evaluator still reads the drones' own wins** (H-1), so Task 15 moved no digest, summary or gate. (OD39's
  evaluator change, earlier on the branch, had moved each of them once:
  [below](#od39-nees-and-position-error-over-the-full-association).)
- **No new state.** The take's "before" is a cache that `load_snapshot` rebuilds, so the snapshot format stays at 8,
  where OD39 set it.

**What it names** ([measurements](../perf/m2a-ui/measurements.md#task-15-the-operators-log-names-custody-from-the-stations-data)).

The last column compares each drone transfer's take with the previous holder the drone's own record names: the same
drone, none, or a different drone.

| Run | Takes (transfers) | Their causes | Drone transfers: same / none / a different drone |
|---|---|---|---|
| Valley Watch s1 | 219 (84) | 177 wins, 42 renumbers | 71 / 1 / 12 of 84 |
| Valley Watch (radio) s1 | 214 (73) | 175 wins, 39 renumbers | 60 / 0 / 12 of 72 |
| Cut Off s1 | 119 (48) | 111 wins, 4 renumbers, 4 regains | 41 / 5 / 7 of 53 |
| Cut Off s2 | 110 (32) | 93 wins, 14 renumbers, 2 regains, 1 other | 23 / 9 / 6 of 38 |
| Cut Off s3 | 104 (43) | 91 wins, 9 renumbers, 2 regains, 2 other | 32 / 18 / 9 of 59 |

The logged transfers are the drones' own, less those whose take names none (the middle column: a first report, a regain
or, for most of Cut Off's, a cut drone's take that no report showed), plus the wins whose take names a holder the drone's
record does not, where two drones reported the one slot: Valley Watch (radio) s1's 73rd is D11's win of T022 at 9,789,
taken from D5, which had reported that slot at 9,785 and still held it while D11's record names no one (and Cut Off s3
adds one slot change no win reported; [the traced cases](../perf/m2a-ui/measurements.md#the-previous-holder-against-the-drones-record)).

- **Cut Off seeds 1–3: 119, 110 and 104 takes, from 115, 100 and 91 entries.** None is a take no heartbeat reported,
  and none comes before its report.
- **Valley Watch (ideal) seed 1** logs each of its 178 wins exactly one tick after it, but one: D23's at 11,107 won the
  very slot its last heartbeat already reported.
- **"None" is an honest reading:** a first report, a regain, or a cut drone's take no report showed.
- **"A different drone" was traced in 15 cases, three per run:** each is real double custody, two drones in custody of
  the one slot. The station names the lower id; the record names the holder in the winner's claims. None is an identity
  collision or a defect.

**The tests.**
- `cut_offs_cut_drones_are_never_named_for_takes_no_heartbeat_reported` runs in plain `cargo test`. It is Cut Off seed
  1 with its cut moved to 60 s, the same drones and mechanism. It is 8.1 s in a debug build, and red against the old
  rule with 10 such takes.
- The full-length runs are `#[ignore]`d release measurements, not CI gates:
  `the_log_names_no_take_the_station_never_heard_at_cut_off_or_on_valley_watch_radio` (Cut Off seeds 1–3 and Valley
  Watch (radio) seed 1) and `every_win_on_valley_watch_is_logged_within_a_heartbeat_period` (Valley Watch seed 1).
- The pure `custody_takes` cases pin each arm, and a restore on a take's tick, or the tick before one, logs what a
  straight run logs.
- The full-length figures from `check_log` (no take unshown, no wrong previous holder) are a consistency check of the
  code's own rule, not independent evidence. The independent checks are the red runs, the pure cases and the traces.

**The pins that moved.** A take is logged a tick after Task 4's entry for the same win, on the tick the taker's
heartbeat reaches the station. Task 15 moved no digest, metrics summary, paired arm or CLI gate
([measurements](../perf/m2a-ui/measurements.md#task-15s-gates)).
- **The alert logs' fixture** (`alert-logs.json`, its lost-track excerpt): Cut Off seed 1's T006 takes move from
  3,045 D15, 3,045 D25 and 3,047 D33 (from D25) to 3,046 D15, 3,046 D25 and 3,048 D33 (from D15).
- **The web contract's custody example** (`events.json`) is a numbered take with no previous holder, the shape the log
  emits.
- **The `]` jump** (the smoke test, M1.5's `b-jump` capture and the readability jump scene). Seed 1's handoff of T004
  from D7 to D38 moves from 1,012 to 1,013, and the marked tick before it from 969 to 970. The next two, D14 → D26 and
  D12 → D2, move from 1,044 to 1,045 and from 1,068 to 1,069, and keep their clocks, T+01:44 and T+01:46.
- **The strip's lane click** (the smoke test's Task 10 review m-3 check). Seed 1 no longer has a tick with marks in two
  lanes in any of its 12,000 ticks: T012's handoff from D32 to D21, which shared 3,329 with T012's confirmation, comes
  at 3,330.
  - **The new setup.** The test makes the shared tick with a patrol order sent paused at 3,329. The station applies it
    at 3,330, and its mark is the tick's first.
  - **What it still checks.** A click on the Custody lane must name the handoff and select T012. An order selects no
    track, so the selection now tells the two lanes apart too; at 3,329 both marks were T012's.
  - **What it checks now as well.** A click on the Orders lane's mark at 3,330 must name the order (`Patrol area`).
  - **The mutants.** A click that ignores its lane names the order on the Custody click and fails. A click wired to the
    Custody lane, or to the tick's last mark, names the handoff on the Orders click and fails.
- **The track card's caption** reads "Custody takes, newest first", not "Custody wins": its history lists the log's
  takes, renumber carries and regains among them.

## OD39: NEES and position error over the full association

Out of the plan, by the owner's ruling OD39, the branch changed what the evaluator's NEES and position error measure.
The definitions are the main spec's §6.8 (its Custody fraction, NEES and Operator-picture error rows), in `c1e551b`,
`5702210` and `e3d8e46`; the evaluator follows them in `e269c96`, `0238ae1` and `ca0fddd` (`evaluator.rs`). The same
ruling restated other metrics' definitions in both specs (`c1e551b`), where no figure moved: `e269c96` moved only the
digests, the two NEES classes and the three position-error summaries.
- **The full association.** Each vehicle is paired, one-to-one, with an operator track whose 2 × 2 position covariance
  is positive definite and whose nearest true vehicle it is (horizontal distance, ties to the lower id), with no age or
  gate condition: the most pairs, then the least total d². NEES and position error read it. M1 sampled only the held
  vehicles, the pairs inside the track's 3σ gate, which cut off the overconfident tail and biased NEES low. Custody,
  breaks, identity changes and swaps stay on the custody association.
- **Why the nearest vehicle.** Without that condition, "the most pairs first" forces a complete matching, and a
  duplicate track's displacement passes along a chain of neighbouring vehicles: on Valley Watch (M0) seed 1 it paired
  fresh tracks with vehicles up to 10 km away (`evaluator.rs`;
  `a_duplicate_track_does_not_push_pairs_along_a_chain_of_neighbors` pins the mechanism). The condition is geometry,
  free of the covariance, so it conditions nothing on consistency.
- **Fresh and stale.** Position error is reported over all pairs, over the fresh ones (the track's newest measurement at
  most 5 s old) and over the stale ones, each with a p95, the nearest rank over its bins.
- **One tie rule** for both associations: of two sets equal on both counts, at the first vehicle by id that they treat
  differently, the set that pairs it comes first, and if both pair it, the one whose track for it has the lower identity.
- **The non-finite skip.** A NEES sample whose covariance is not positive definite, or whose ε or ε_pos is not finite, is
  skipped and counted per class; the Straight Road gate fails on any skipped steady sample.

**What it moved.** Every committed `final_digest`, since the evaluator is part of the simulation state the digest covers;
the NEES and position-error figures in all nine metrics summaries (`docs/metrics/`), in the paired arms
(`docs/perf/m2a/arms.json`) and in the mast-off run; and `SNAPSHOT_FORMAT`, from 7 to 8 (`e269c96`). Custody did not move:
`check-custody`, `check-mast` and the handoff gate printed byte-identical output. The owner's M2b branch merges onto format
8. Task 15's "no digest moved" ([above](#the-operators-log-from-the-stations-data)) is Task 15's alone.

**The gate, on the new definition.** Straight Road's steady NEES, seeds 1–10 pooled, reads 1.974 over 1,106 samples,
none skipped, under its upper bound of 4.168, and its position NEES 1.471 under 2.120
(`operator_tracks_are_not_overconfident_on_straight_steady_road`, which prints them with `--nocapture`). Both sit below
their lower 95 % bounds too, 3.835 and 1.884: the filter is conservative, its covariance larger than its errors, while the
vehicle holds its speed exactly, since its process noise allows for road-vehicle maneuvers. By OD39's ruling the lower side
is reported, not gated (`straight_road.rs`, `steady_gate` and its test). M1's 1.969 over 1,102 ([M1 release note](m1.md))
read the held pairs alone, so the two figures are not one measure.

**The maneuvering class, reported, not gated:** 13.397 over 86 samples against bounds of 3.425–4.620, and position 3.898
against 1.600–2.444 (the same test's print), both above. The constant-velocity filter lags the vehicle after each
reversal: the failure at turns that spec §13 records as the IMM upgrade case (`evaluator.rs`'s module comment).

**Three known limits**, each in [Honest limits](#honest-limits):
- **The nearest-vehicle condition drops some true pairs.** Where two vehicles pass close, a track nearer the other
  vehicle may pair only with it. On Crossing seed 1 the condition drops 115 of the pairs the association without it
  makes; 78 vehicle-ticks lose their pair (0.33 % of 24,000), 69 of them the vehicle's own custody track (0.29 %), each
  within 25.9 m of the vehicle its track went to
  ([measurements](../perf/m2a-ui/measurements.md#od39-what-the-nearest-vehicle-condition-drops-on-crossing)).
- **A p95 at bin resolution is an upper bound.** It is the upper edge of the bin where the running count reaches 95 %, so
  the 95th percentile lies at or below it, by up to the bin's width (§6.8): Valley Watch seed 1's 10 m p95 says only that
  it lies between 5 and 10 m. A p95 in the last bin, past 200 m, reads none.
- **Coincident vehicles' tracks all pair to the lower id.** Every track near two vehicles at one position has the lower id
  as its nearest (the tie rule; `a_track_midway_between_two_vehicles_is_the_lower_ids` pins it), so the higher id is left
  unpaired while they coincide.

## Decisions

**The plan's choices** (M2 spec §16(b) now lists them):

| # | Choice | Status |
|---|---|---|
| U1 | Truth draws a ghost for each drone the station does not hear | Owner decision, OD27 |
| U2 | A drone never heard is a `NO REPORT` row with a roster card, with no symbol | Owner decision, OD28, which overrode the draft |
| U3 | Two tones at constant hue and a badge, not a ramp | Built (OD22, the M1.5c age ruling) |
| U4 | The out-of-contact outline in `--link` with `n OUT` over `LAST 0:42` | Built as amended by X1 (below) |
| U5 | RADIO_LINK posted with every frame; the stop rule; no far-tier filter in Truth | Built; the stop rule not triggered (the frame's p95 met with Comms on); the filter to M2b |
| U6 | The custody links and alerts are the station's | Built (H-2) |
| U7 | Scripted cuts drawn only at the selection, counted in the lens bar | Owner decision, OD29 |
| U8 | A silent drone's card is the station's; a heard drone's gains a RADIO section | Built; WHY's "not yet received" note to M2c |
| U9 | The Mesh readout and its forms | Built; its widths measured (below) |
| U10 | Contact display events; the operator's log keeps to what the station heard | Built, its custody takes restated from the station's data by Task 15 (the Step 6 autonomy review's I-1); guards from heartbeats to M2c |
| U11 | The fleet bar from last-heard activity | Built |
| U12 | The mast badge and `MAST 90 M` | Built |
| U13 | Far Valleys on Valley Watch's site, one team | Built (OD38) |
| U14 | `?lens=truth`, `?comms=1`, `?at=<s>` | Built; the probe reads `?at=` (Task 14); the app stays paused at `?at=`, the probe excepted, by the owner's change (Task 17) |
| U15 | "n inside" from heartbeats | The controller's ruling: from heartbeats in Picture and Truth; under View as the viewed drone alone (OD43), an honest limit |

**The owner's choices of 2026-10-12.**
- **D25 amended (choice (B)).** A weak true link is drawn whole only where one of its ends has no
  healthy two-way link, and otherwise only at the selection; the lens bar counts the rest
  (`COMMS · 316 weak · 533 cut by script`). The M2 spec's D25 and §9 Comms row say so as built.
- **X1, merged-disc outlines (choice (a)).** An out-of-contact group is outlined as the union of discs
  round each member and its no-contact badge, never a convex hull, so it never encloses the station; a
  heard drone stands inside it only within one 16 px pad of a member (D7, 13.7 m from D38, 14.9 px
  inside at 1600 × 900; seven at 1366 × 630; [`five-seconds-cut-off.md`](../perf/m2a-ui/five-seconds-cut-off.md)).
  Cut Off's group spans 6.5 × 7.2 km, and the hull Task 7 first drew took in the station and most of
  the heard fleet ([measurements](../perf/m2a-ui/measurements.md#figures-from-tasks-12c-to-13)).

**A track selection is its station number** (the controller's ruling on Task 17, option A, from the M1.5 design's "the
station number, the operator's only track name" and the main spec §7.4). `select` pins the number the selected identity
holds at the tick shown; a merge that retires it, or a renumber, moves it to its successor going forward only, as the
identity followed before. At the time shown one rule finds the track holding that number, under whatever identity it
holds then, or none, and every reader of the selection reads it. So M1d's rule that a seek back "keeps the identity"
becomes "keeps the number": a seek's preview still follows no rename, and a seek back still never jumps the selection.
View as, a numberless selection (a drone's own track) and drones go by their identity, as before.

**The design-lead's rulings, and one of the controller's.**
- **(c), F41's two inks** (Task 11): in Truth, while the Comms layer is on, the out-of-contact outlines
  are not drawn; `--link` and `--truth` are 1.9:1 apart.
- **Outlines only on the top-down map** (the controller's ruling on Task 13's review, I-2, widened):
  the out-of-contact outlines are drawn only on the top-down tactical map, hidden in 3D and on a
  tilted map alike. An outline is ground geometry. Under 3D's 55° perspective it flattened and crossed
  the members' symbols. At 30° tilt (Cut Off seed 1, T+06:00, near tier) the discs cross members'
  frames by up to 1.7 px and badges by up to 5.1 px, from the squash plus the height offset; top-down
  they clear frames by 3.2 px and badges by 10 px. Both break the rule that no outline crosses a
  member's frame or badge. 3D and the tilted map keep the no-contact badges, the group label
  (`n OUT`) and the lists. Screen-space outlines, which would bring the outlines back to both, are
  later work.
- **(d), the Comms row's group** (Task 11): design §6's "a Layers group" was built as a row in the
  Truth group; the group of its own lands with the slice that puts station-known links beside true
  links.
- **The icon-only Mesh's glyph** (Task 8): the mesh glyph in the readout's ink, with the count of
  groups out and no triangle beside it (R2 leaves room for one glyph); the design batch redrew it as
  the radio glyph (Q8).
- **Q2, wording:** the plan's "attention words (`LAST 0:42`, `n OUT`)" becomes "`LAST 0:42`": `n OUT`
  is a line-1 name in plain ink, and line 2 carries the amber. The plan's Readability constraint is
  amended to say so.

**The design batch's changes** (Tasks 12b and 12c, `d677343`, `3ee9a4b` and their fix rounds):
- grouped silent drones leave the cluster badges (their group's label speaks for them);
- the group label keeps its rank under a selection and anchors on stage, above its topmost member
  inside the visible stage;
- a ghost's label follows its drone's tier rule;
- the silent drone's 3D foot is in the silent tone;
- the radio-glyph Mesh icon;
- true links at full ink (3.28:1 on lit terrain), with unrelated links dimmed under a selection;
- the selected drone's error line in the selection ink;
- the lens bar's Comms words before the untracked count;
- at the near tier a grouped silent drone's own label ranks just below its group's label
  (`PRIORITY.grouped`, 5.5, `5d45350`): the group's `n OUT` carries the alert and is placed first; a
  member's own label yields to crowding rather than cover a fellow member's symbol, and it does not
  count as a hidden alert. Far Valleys' near-tier scene, tick 4,710 at 1920 × 1080, was the case.

**The Mesh's measured widths in the strip** (Task 8, `6f6282c`), which replace the stand-ins M1.5d's
design §3.2 and `stripLayout.test.ts` carried (148.0, 70.7 and about 31 px): amber,
`Mesh 46/50 · 1 group out` 169.97 px, `Mesh 46/50` 92.66 px, the icon form 29.81 px; quiet, 147.97, 70.66 and
29.81 px; each with a 24 px gap. At R2's reference widths the amber Mesh compacts below 1,507.3 px in
the full layout; in the compact one it compacts below 1,447.6 px and takes its icon form below
1,370.3 px, and the exercise name leaves below 1,307.4 px, so at 1280 px the name is gone beside the
icon form (`stripLayout.test.ts`). Design §3.2 gives every breakpoint and test width.

## Budgets

Every timing below ran under the interference guard of
[`docs/perf/m1-5/measurements.md`](../perf/m1-5/measurements.md), each Node process opted out of
Windows' execution-speed throttling as the QoS watcher opts out the browsers
([measurements](../perf/m2a-ui/measurements.md)).

**The WASM tick** (`node tools/perf/wasm-tick.mjs`, three guarded runs each, round-robin;
[`wasm-tick.json`](../perf/m2a-ui/wasm-tick.json)):

| Scenario | Mean tick, median of 3 [range] | Snapshot at the end |
|---|---|---|
| Valley Watch (radio), this branch | 1.6545 ms [1.6358–1.6547] | 297,810 B |
| Valley Watch (radio), the base `bced299` (M1.5c's engine) | 1.6430 ms [1.6337–1.6459] | 297,783 B |
| Cut Off | 1.5981 ms [1.5973–1.6089] | 290,856 B |
| Far Valleys (6 drones) | 0.1128 ms [0.1124–0.1130] | 29,828 B |
| Valley Watch (ideal channel) | 1.3909 ms [1.3805–1.3944] | 254,049 B |

This branch's median is 0.0115 ms over the base's and 0.0086 ms over the base's slowest run, under the
0.05 ms the brief sets for an investigation, and its fastest run is under the base's slowest. Its engine
differs from the base by more than the events and the log filter: fleet groups, OD39's metric
definitions and the station's custody links too, about 0.01 ms in all. M2a's engine part read 1.544 ms
before M1.5b's and M1.5c's engine changes and without the throttling opt-out, so it is context, not a
baseline.

**The frame's new layers** (sampled every 100 ticks, outside the timed mean): RADIO_LINK carries a row
for each pair with a direction up, 20 B a row, so at 51 nodes at most 1,275 rows, 25,500 B a frame,
which Valley Watch (radio) and Cut Off both reached; CONTACT 28 B a heard drone, 1,400 B at 50; MESH
one 20 B row. Far Valleys, 7 nodes: 420 B, 168 B and 20 B. The ideal channel posts no RADIO_LINK.

**The render frame with every layer on** (`PERF=1 npx playwright test --grep @perf --headed`; Cut Off
seed 1, 16× playback from T+06:00 through the heal, the Tracks list and a held track's card open,
frames not held to the display, so an interval is the frame's own cost):

| Budget (design §7) | Target | Truth, Comms on | Picture | Verdict |
|---|---|---|---|---|
| Render frame at 16×, Relief; Imagery (p95, worst) | p95 ≤ 16.7 ms | 0.9 ms (17.19); 1.19 ms (8) | 1.09 ms (6.29); 1 ms (5.7) | Met |
| Long animation frames during 16× playback | none over 50 ms | 0 | 0 | Met |
| Label updates; panel updates (p95) | ≤ 1 ms; ≤ 2 ms | 0.19; 0.6 ms | 0.19; 0.4 ms | Met |

So U5's stop rule is not triggered: RADIO_LINK stays posted with every frame. Valley Watch, the same
probes as M1.5d's close, reads as M1.5d did: held, no frame dropped at 60 Hz in either basemap; not held,
p95 1 ms against M1.5d's 0.89 and 0.9 ms. All four results are committed, from one clean build,
`af9efa7`, in the third headed run. The two runs before it are not used: their Cut Off rest baselines were
invalid, measured while Cut Off's start seek was still landing, so each failed its throttle check. The probe
fixes for that (`6df9b60`, `af9efa7`) act only under `?at=`
([measurements](../perf/m2a-ui/measurements.md#step-2-the-render-frame-with-every-layer-on)).

**D10's headed-Chromium tick**, the worker's step in the same runs (`playback.stepMs`, mean WASM time a
tick in each frame of 16× playback): Cut Off in Truth with Comms, mean 2.17 ms, p95 2.47 ms, slowest
frame 2.93 ms in Relief (2.29, 2.77 and 3.10 ms in Imagery); in Picture 2.32, 2.83 and 3.25 ms; beside
Node's 1.5981 ms for Cut Off. Headed Chromium runs 1.26–1.45× Node across the four runs. The gate is
Node's mean (D10). The slowest single frame's step, reported, passes 3 ms in three of Cut Off's four
playbacks.

**As the fleet grows** (from the formulas, not a run): RADIO_LINK holds N(N + 1)/2 rows at most for N
drones and the station, 20 B a row: 1,275 rows, 25.5 KB a frame at 50 drones; 20,100 rows, 402 KB at
200; 125,250 rows, 2.5 MB at 500. The outline is a union of discs per group: a sweep along x, sorted
(O(S log S)), with each disc tested against its neighbors, its centres first thinned to a pixel cell;
a scratch probe timed a Cut Off-like group at 0.09 ms a frame and 512 drones in 300 m at 1.8 ms
(`ab1c8a6`). 200 drones or more already miss the 3 ms tick (M2a's engine part, routed to M4), so the
UI's own cost there is M4's to measure with the engine's fix, the Drones list's render at 200 rows
among it.

**CI.** Tasks 3 and 13 add, against the shards as `ci.yml` sets them at the PR (five web runners;
the CI-only PR's first run, `38205462460`, is the baseline). No CI run of this lane has measured them
yet, so each is projected from local runs ([measurements](../perf/m2a-ui/measurements.md#ci-the-minutes-tasks-3-and-13-add)):
- **the parity job** (16 min 28 s there): Far Valleys' case, 7.6 and 7.9 s locally, about 18 s on CI
  by the parity job's own ratio (Task 3, `bbaa308`);
- **the gates job:** `check-mast` on a third runner, 2.8 s locally against `check-contact`'s 14.4 s,
  so its runner is mostly checkout and release build, about the contact gate's 5 min 25 s;
- **the web shards:** the contested test, 50.0 s alone locally (61.9, 59.3 and 63.4 s loaded), about
  311 s on CI at the frame-bound ratio 6.22, tagged `@heavy`, so in shard 5: 11 min 59 s + about
  5.2 min, about 17.2 min; the Far Valleys test, 10.5 s alone (11.9, 11.6 and 11.1 s loaded), about
  65 s on CI, untagged, in shard 3: 9 min 52 s + about 1.1 min, about 10.9 min (Task 13's runs).
  Task 14's tilt check extends the contested test with no page load, 52.6 s alone, about 16 s more on
  CI. The fix round's second probe spec (`?at=360` on Test Ridges, about 30 s locally, wall-clock
  bound) adds about 40–60 s to shard 2, which runs the `after` project. How to balance the shards is
  the owner's call; nothing here changes `ci.yml`.

**The bundle**, JS and CSS gzipped at start (the loop of `d-measurements.md`), at `af9efa7`, the build the
kept probe ran on: 376,750 B (369,525 B of JS, 7,225 B of CSS), 10,055 B over M1.5d's 366,695 B and
27,982 B under the 404,732 B ceiling (OD31); 376,752 B at `e62ee2a`, where the gates ran, and 376,749 B
at `db8cc76`, the fix round's.
The WASM is 287,043 B gzipped, 747,894 B raw.

## Gates

On 2026-10-13, after Task 13 was final at `0c92739`. The Rust, web and browser gates ran on `e62ee2a` (Task 14's first
three code commits). The three after it change only the capture scenes (`5239825`) and the probe's wait for rest under
`?at=` (`6df9b60`, `af9efa7`). Each was checked on its own tree: the re-pinned captures re-run; the unit tests, lint,
typecheck and the probe spec again at `af9efa7`; and the headed probe on its build. The documents' commit changes no
code. Every output is in [measurements](../perf/m2a-ui/measurements.md#step-6-the-standing-gates).
- `cargo fmt --all -- --check` and `cargo clippy --workspace --all-targets -- -D warnings`: clean. `cargo test --workspace`:
  518 passed, 2 ignored. `python tools/check_boundary.py`: `information boundary ok`.
- `bash tools/parity/parity.sh`: 9 `parity ok`, Far Valleys resuming a second before its raise among them.
  `bash tools/metrics/summaries.sh --check`: exit 0. `node tools/fixtures/alert-logs.mjs --check`: up to date.
- `skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80`: 0.8329614583333333, passed,
  byte-identical to `custody-keep.json`. `skein check-contact` on Cut Off and `skein check-mast` on Far Valleys, 20 seeds
  each: passed, byte-identical to `check-contact.json` and `check-mast.json`. `skein handoff` on Ridge Handoff: 100 of 100.
- `node tools/metrics/arms.mjs --check`: current. `node --test 'tools/metrics/*.test.mjs'`: 6 passed.
- **Web.** `npm run wasm` (byte-identical), `npm run lint` and `npm run typecheck`: clean. `npm test`: 1,313 passed and 10
  skipped in 113 files. `npm run build`: built, the bundle as above.
- **The smoke suite** on one worker, both projects, through the lane's scratch config on port 5299 (never 5190): 72
  passed in 19.5 min, the contested test with its tilt check (50.3 s), Far Valleys (10.2 s), axe (every state 0
  violations) and the probe spec (its pin `m2a-1`) among them.
- **`@capture`:** 57 of 60 on the first run; the 3 that failed were scenes the station's links had moved, re-pinned on
  their own seeds by a scan (above) and passing on re-run, with the HUD capture that had passed on the wrong state.
- **`@readability`:** 11 of 11. The 120 reference scenes hold every gated count at 0, the most isolated drone at 48
  friendly pixels (floor 40); the Imagery scenes at 76, 78 and 56; the 1472H block's gated pair passes.
- **`@perf`, headed:** 4 of 4 on `af9efa7`, under the interference guard (no interfering process, the background
  0.25 cores on average), after two runs whose Cut Off rest baselines were invalid ([Budgets](#budgets)).
- The QoS watcher kept the headless browsers unthrottled through every run.
- **The review's fix round** (`1c9d618`, `db8cc76`): the re-pinned HUD and labels captures now assert their scene's
  point, red at the old tick 2600 and green at 2604. The probe records the tick it was asked to play from
  (`playback.target`) and its wait for the start seek (`restAfterStartSeek`), as probe `m2a-2`. `probe.spec.ts` runs it
  with and without `?at=`, so a call site that plays from the wrong tick, or a rest wait that never runs, fails
  headless (both mutants red; the two tests green in 56.4 s). The committed perf results are `m2a-1`, from `af9efa7`.

**Task 15's gates** (the Rust, tool, parity and CLI gates on its engine change) are in
[measurements](../perf/m2a-ui/measurements.md#task-15s-gates): Task 15 moved no digest, metrics summary, paired arm or CLI
gate. OD39 had moved the digests, summaries and arms once, before it
([above](#od39-nees-and-position-error-over-the-full-association)).

**Task 16's gates**, 2026-10-15, 01:31–02:38, on `a4468ec`: Task 16's commits on Task 15's fix round (`b58b91f`). Task
15's last two commits add engine unit tests and documents only. So after the rebase onto them, at `08cc184`, only lint,
typecheck, the unit tests and the build ran again, all green. The browser suites ran through the lane's scratch config
on port 5294, one worker, the QoS watcher on ([measurements](../perf/m2a-ui/measurements.md#task-16s-gates)).
- **Web.** `npm run wasm`, `npm run lint` and `npm run typecheck`: clean. `npm test`: 1,328 passed and 10 skipped in 114
  files. `npm run build`: exit 0.
- **The smoke suite:** chromium 71 passed (19.3 min), Task 16's legend test among them; `after` 3 passed (1.7 min), axe
  with every state at 0 violations. 74 in all.
- **`@capture`:** 61 of 61 (20.0 min). The 10 scenes that place the group label all read `covered: []`.
- **`@readability`:** 11 of 11 (24.2 min), with Step 6's figures: every gated count 0 in the 120 reference scenes,
  `hiddenHigh` among them, and the most isolated drone at 48 friendly pixels; the Imagery scenes at 76, 78 and 56; the
  1472H block's gated pair passes.

**The final fix wave's gates**, 2026-10-15, from `ec9cfce`
([measurements](../perf/m2a-ui/measurements.md#the-final-fix-waves-gates)). No engine runtime changed.
- `bash tools/parity/parity.sh`: 9 `parity ok`, every final digest as before the wave. `summaries.sh --check` and
  `alert-logs.mjs --check`: current. Straight Road's gate re-read: 1.974 over 1,106 under 4.168.
- **Web.** `npm run wasm`, lint and typecheck: clean. `npm test`: 1,329 passed and 10 skipped in 114 files. The build:
  exit 0.
- **The smoke suite** on port 5297, one worker: chromium 71 passed (19.5 min), the contested test reading the Out of
  contact rows whole at 1280 and 1600 px; `after` 3 passed, axe with every state at 0 violations. 74 in all. The two
  captures the wave touches, the five-second scene and the dimmed comms (`commsCut` 0), passed.

**Task 17's gates**, 2026-10-15, 08:58–10:33, on `e5d557c`: Task 17's code and test commits, rebased onto the fix wave's
head (`693477e`). No engine change; `npm run wasm` ran once. The browser suites ran through the lane's scratch config on
port 5294, one worker, the QoS watcher on.
- **Web.** Lint and typecheck: clean. `npm test`: 1,340 passed and 10 skipped in 115 files. The build: exit 0.
- **The smoke suite:** 78 of 78 in 22.5 min. Chromium's 75 include Task 17's four tests: the paused deep link (14.2 s),
  the seek's card (28.7 s), Space after a click (0.6 s) and the drawing hint (12.1 s). `after`'s 3 are axe and both probe
  specs, the `?at=` one still playing from its second. A first full run read 73 passed, 2 failed and 3 not run behind
  them: two older tests compared a selection object without its pinned number, restated in `9450380`.
- **`@capture`:** 61 of 61 (20.6 min).
- **`@readability`:** 11 of 11 (25.4 min). It reads the track card, so it ran in full. Every gated count is 0 in the 120
  reference scenes, `hiddenHigh` among them; the card's facts read 3.96 per 100 px for a track and 5.08 for a drone.
- **Eight mutants, all red, each restored with git:** `?at=` playing again (the smoke test); the probe paused
  (`startParams.test.ts`); the Space fix reverted, and keyboard Space blocked (`keys.test.ts` and the smoke test); the
  card resolving by identity again (`selection.test.ts` and the seek's smoke test); the hint back in the top row (the
  smoke test); the one rule keyed by identity again (`selection.test.ts`, `ListPanel.test.ts` and the seek's smoke test);
  and `follow` undoing a merge on a seek back (`store.test.ts`). No mutant built a capture.

**Task 17's fix round**, 2026-10-15, on `82799e0` (the review's I-1, m-1 and m-3; port 5294, one worker, the QoS
watcher on):
- **Web.** Lint and typecheck: clean. `npm test`: 1,344 passed and 10 skipped in 115 files, the four new unit tests
  among them. The build: exit 0.
- **The smoke tests that close a card, return its focus or move a list's focus,** with the seek's: 6 of 6. They are the
  laptop's card and back control, Esc after a paused selection, the contested scene's focus across the station card,
  the lists and instruments, the focus that never falls to the page, and the seek's (31.4 s). The a11y spec: 1 of 1.
  The change reaches no further than the card's focus return and the tests, so no full smoke, `@capture` or
  `@readability` ran.
- **Seven mutants, all red, each restored with git:**
  - the focus return by the selection's identity again (`store.test.ts` and the seek's smoke test);
  - the custodian query by identity (`useSelectionQuery.test.ts`);
  - the HUD's next unheld by identity (`Hud.test.ts`);
  - H by identity (`keys.test.ts`);
  - F's fly by identity, the selected label by identity, and the chevron by identity (the seek's smoke test, each on
    its own build).

## Honest limits

- **With the mast off, Far Valleys' team holds no custody** (`custody_fraction` 0.0 on seeds 1 to 3,
  [`far-valleys-mast-off.json`](../perf/m2a-ui/far-valleys-mast-off.json) for seed 1, the
  [design record](../perf/m2a-ui/far-valleys-design.md) for all three), because the station hears
  nobody and the operator picture holds no track.
- **A heard drone's state lags its record** by up to the contact time: one heartbeat on the ideal
  channel; on the radio up to 5 s, the default `radio.contact_s` that Valley Watch (radio) and Cut Off
  keep. A handover shorter than that may never show.
- **The log's custody takes wait for the station** (Task 15).
  - **When a take is logged.** On the tick its heartbeat reaches the station: one tick after the win on the ideal
    channel, a heartbeat period or more later when the radio loses one.
  - **What is never logged.** A take the station never hears of: a cut drone's takeover, or a loss and a win again of
    the same slot between two heartbeats, as D23's at 11,107 on Valley Watch seed 1, whose new report moved the match
    onto another live track and was dropped as a link move. A re-win onto another track's slot shows as a normal take.
  - **The previous holder is the station's reading.** Where two drones reported one slot it names the lower id. That
    disagrees with the record on 12 of Valley Watch seed 1's 84 drone transfers, each traced case a real double custody.
    A drone heard again names none.
  - **A renumbered track's custodian is logged as a take** on the successor number, so its history continues. It names
    no previous holder.
  - **A handover on the tick its track's number merges names no previous holder.** The log shows two plain takes
    where a handover happened, since the tick before held the retired number. Once each on Valley Watch seed 1 and
    Valley Watch (radio) seed 1, never on Cut Off seeds 1–3
    (`a_limit_a_handover_on_the_tick_its_tracks_number_merges_logs_two_plain_takes`;
    [measurements](../perf/m2a-ui/measurements.md#two-limits-of-the-keyed-rule)).
  - **A re-match onto a neighbour as the drone's number merges away is logged as a renumber take.** The log shows the
    drone taking the neighbour, though it reported nothing new. It never happens in the five full runs measured
    (`a_limit_a_re_match_onto_a_neighbour_as_its_number_merges_away_is_logged_as_a_renumber_take`; same).
- **Guards from heartbeats.** A heard drone's clearance guard in the log is world truth that no heartbeat carries: the
  station never learns of a guard until M2c's heartbeat guard flag, so the entry is no report "up to a heartbeat
  early". View as shows none until then.
- **A drone never heard** has no place on the map, only its `NO REPORT` row and roster card (OD28),
  listed once the run passes the contact time. No shipped radio scenario has a never-heard drone after
  its first contact time (Task 13 scanned Cut Off, Far Valleys and Valley Watch (radio), seeds 1–3,
  every second), so the `NO REPORT` row's click and step, and the card's disabled Center on and
  Footprint, are covered by unit tests, not by a browser run.
- **The silence alert's keys** (Task 12) need a group lineage the landed frame does not carry: when a
  silent group's anchor (the member with the newest heartbeat) is heard while the others stay out,
  the row re-annunciates; a split fragment without the anchor opens a new row; and a freshly silent
  drone whose last report links into a long-silent group hides that group's row for up to 30 s.
- **The station's time-aligned link match still mislinks** when a track is re-estimated between
  heartbeats: Valley Watch seed 1, D48 and T010, ticks 3,148–3,152, is the measured case. This is a limit of the
  method, not a leak: the match reads the station's data alone (the Step 6 autonomy review's m-2).
  - **How long it lasts.** Until the next heartbeat the station receives: a heartbeat period on the ideal channel, up to
    the contact time on the radio.
  - **The alerts.** It stays under the alerts' 10 s on-delay only while `radio.contact_s` is under 10 s, a scenario
    parameter nothing ties to the on-delay.
  - **The log.** It names no take for such a move.
  - **The method.** The match moves only the track's mean back to the report's tick, gated at a fixed 100 m.
    Bar-Shalom's out-of-sequence retrodiction would move its covariance too and allow a chi-square gate (n-1).
  - A trail-sample match is parked to M2d.
- **OD39's full association has three known limits**
  ([above](#od39-nees-and-position-error-over-the-full-association)).
  - **Its nearest-vehicle condition drops some true pairs** where vehicles pass close: on Crossing seed 1, 78
    vehicle-ticks (0.33 %) lose their pair, 69 of them (0.29 %) the vehicle's own custody track.
  - **A p95 at bin resolution is an upper bound**, by up to its bin's width.
  - **Coincident vehicles' tracks all pair to the lower id**, so the higher id is unpaired while they coincide.
- **A heard drone can draw under a silent holder.** A heard drone that takes over custody from a silent holder flies to
  the same vehicle, so its symbol can lie on the silent one's. In OD26's scene D7, heard and holding T002, draws under
  silent D38, 13.7 m away, under a pixel at the middle tier (`m2a-five-seconds-cut-off-1600`;
  [five-second record](../perf/m2a-ui/five-seconds-cut-off.md)). It recurs in every contested world; a stacking rule for
  coincident symbols is carried to M7.
- **The strip's message rate counts what the drones send** (`Sim::drone_messages_sent`), not what the station hears, as
  its tooltip says ("messages each drone sends per second"). So in every lens it is a faint truth channel: through Cut
  Off's cut it keeps counting the 15 silent drones' sends, and a silent drone that stopped sending would lower it. It
  predates M2a, which makes it visible. A rate of what the station receives, or the figure moved out of Picture, is
  carried to M2c.
- **The scripted cut draws only at the selection**, and Truth's links keep no far-tier filter (to
  M2b). The Comms and Exercise lanes wait for M2b. Stalks keep the identity tint.
- **"n inside" under View as** still counts the viewed drone alone (OD43), as M1.5d left it: the
  controller's ruling on U15 builds no drone-side record of teammates' heartbeats.
- **The strip in a real run.** Cut Off reaches every Mesh form in replay from 1180 px. The 1280 px icon
  form with a group out is not reachable in Cut Off (there the icon form comes below about
  1,267.5 px); `stripLayout.test.ts` pins it at R2's reference widths.
- **The lens bar meets Map · 3D** below about 1,100 px wide (measured at 1,095 px, Truth with Comms on
  and the Drones list open); R2's range starts at 1280 px.
- **The out-of-contact outlines are drawn only on the top-down tactical map, hidden in 3D and on a
  tilted map alike** (the controller's ruling on Task 13's review). Ground geometry under 3D's
  perspective flattened into ellipses about 34 × 12 px that crossed the members' symbols. At 30° tilt
  (Cut Off seed 1, T+06:00, near tier) the discs cross members' frames by up to 1.7 px and badges by
  up to 5.1 px (the squash plus the height offset), where top-down they clear frames by 3.2 px and
  badges by 10 px. In 3D and on a tilted map a silent group is read from its badges, its `n OUT` label
  and the lists. Screen-space outlines (the disc union run in screen pixels over the projected marks),
  exact in every mode, would bring the outlines back to both, and are later work
  ([measurements](../perf/m2a-ui/measurements.md#figures-from-tasks-12c-to-13)).
- **No shipped world draws a dense dimmed mesh** under the amended D25: Cut Off peaks at 4 weak one-way
  links drawn with nothing selected, at T+07:16
  ([measurements](../perf/m2a-ui/measurements.md#figures-from-tasks-12c-to-13)). So the selected drone's
  full fan over a dimmed mesh (the design batch's Q13) is pinned by a unit test (`radioLinks.test.ts`),
  not by a scene. The `m2a-comms-dimmed` capture shows those four at T+07:16, dimmed beside D16's fan
  (Task 16), faint by design: the dimmed ink reads 1.66:1 on lit terrain against the full ink's 3.28:1
  (`radioLinks.test.ts`), so at 1× the four are hard to see; the capture's test counts them from the
  scene stats.
- **Two worlds' alert rates are reported, not gated.** The alert count counts what the queue counts:
  the silence rows, which come from outside the log, with the log's annunciations (`alertCount.test.ts`,
  through `commsEntries` and `alertsAt`). So counted, Cut Off reads 2.458 per 10 min, past ISA-18.2's
  manageable 2, where the log alone reads 1.583: its scripted cut raises one designed silence alarm a run
  (`silent:42:3298` on every seed). By the owner's ruling (2026-10-15) it is a contested world, reported
  and never gated, beside Far Valleys (3.563 counted, 2.313 from the log): its silence is a scripted
  contingency, as Far Valleys' mast outage is. The custody worlds stay gated, each inside both lines.
  ISA-18.2's designed suppression, a silent group's alarm suppressing its members' consequential
  per-track entries, could bring Cut Off back under the gate, and is carried to M2c
  ([`alerts.json`](../perf/m2a-ui/alerts.json); [measurements](../perf/m2a-ui/measurements.md#the-alert-count-with-the-silence-rows-the-final-reviews-f-1)).
- **For the owner's inventory:** M1's error lines measure 2.59:1 on lit terrain, under design §4.1's
  3:1 for non-text marks (the design batch's probe). Not changed here.
- No claim rests on the cold visitor's run: its record is private (OD20, OD30).

## Carried forward

- **To M2b:** the Comms and Exercise timeline lanes; the watch on the timeline's mark buttons over
  long contested runs; station-known links, which need the neighbor tables, and the far-tier link
  filter both lenses share; the lens bar's words saying its comms counts are the links drawn only at a
  selection (for example `COMMS · at a selection: 316 weak · 533 cut`).
- **To M2c:** guards from heartbeats (a heartbeat guard flag); WHY's "not yet received" note under
  intent loss; two watch items, outlines for two groups out at once (no seed-1 run has more than one)
  and a ghost's error line beside a solid one-way link (every one-way row seen so far is weak); the
  strip's message rate from what the station receives, or moved out of Picture.
- **To M2c or M2d:** a stable silent-group id (group lineage) in the engine and the contract, for the
  silence alert's keys.
- **To M2d:** the display-event checker; the trail-sample match. The custody takes' timing, carried here at the
  close-out, is the station's since Task 15. With crossings and identity, whether OD39's nearest-vehicle condition should
  admit a close vehicle where two pass.
- **To M4:** the RADIO_LINK bytes at scale; the Drones list's render at 200 rows.
- **To M7:** a lighter friendly blue, the M1.5c ruling's tier-3 proposal. The close-out design review's polish, ranked: a
  stacking rule for coincident symbols (D7 under D38); the group label's plate given a mark of its own, a 2 px rule in
  the outline's ink, and its leader ending at the member's cell edge; the out-of-contact bead's ring beside the selection
  ring (changed only if visitors misread the two); one badge for a knot of overlapping members (Far Valleys before the
  raise); the one-way chevron's size, 8–10 px arms with a dark halo, and the fan's dashes starting clear of the selected
  symbol; a brief pulse at the mast's raise (spec §9 rule 8); and a minimum gap in the stage chrome, below 1,095 px, where
  the lens bar's words should compact rather than meet Map · 3D.
- **Not yet scheduled:** screen-space outlines, the disc union run in screen pixels over the projected
  marks, exact in every mode, which would bring the outlines back to 3D and the tilted map.
