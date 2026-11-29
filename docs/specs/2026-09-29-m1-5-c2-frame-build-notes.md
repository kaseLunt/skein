# Skein — M1.5 C2 Frame: build notes

Status: companion to the [design spec](2026-09-29-m1-5-c2-frame-design.md) ("design §n"), approved with it
2026-09-29. These notes carry what the plan needs
and the owner does not: the engine and frame contract, data sources, the alert event rules, coordinate
and asset details, measurement methods, tests, slice exit criteria, risks and the amendment texts.
Where they state a choice, it is the design spec's F-number. **(est.)** marks an estimate; every other
figure names its source.

## 1. What the plan builds on

M1d's close-out (Task 6c-1, design §1.1) ships M1d's F1–F8, D1, D2, D3 and D5 on this branch
(`9176433` … `25e6679`). The plan starts from the branch head after 6c-1
and Task 6c, and never re-implements those fixes. In particular:
- `reasonText.ts` `speedText` (`AT_GOAL_M = 1`) is the drone card's speed fact.
- `ui/priority.ts` is the one mapping of area weights to P1/P2.
- `ui/nis.ts` holds the 5.99 bound.
- `refusal.ts` holds the refusal wording.
- `--control` in `app.css` is the control accent, with `readability.test.ts`'s `FRIENDLY_SELECTORS`
  test.
- D3's dimmed-label rule (`DIM_LABEL_TEXT` = 0.65, `--pill-dim`) stands; its pinned 4.17:1 limit for a
  dimmed ghost's name closes in M1.5c, because a ghost's name no longer dims (design §4.5).

## 2. The engine and frame contract (TR3; F38, F39)

### 2.1 Station bookkeeping

`StationBrain` (`skein-autonomy`) gains four records. No decision reads any of them.

| Record | Rule |
|---|---|
| Track numbers | A counter from 1, and a number for each track in the operator picture. Tracks entering the picture in one tick take numbers in identity order. A rename carries its number; a merge keeps the smaller (older) number and retires the other; a drop retires its number. Numbers are never reused. Shown as `T` and at least three digits (`T007`, `T039`, `T1204`) |
| Number by identity | The map from `TrackId` to number, updated from `picture_renames()` each step |
| Last measured position | Keyed by number, like the trail. For each track, its estimated position (e, n) and tick at the end of the step in which its `meas_tick` last advanced: 16 B plus the tick. A rename carries it; a merge keeps the more recent of the two records under the kept number. This is what a drop reports (§3.1), not the coasted estimate, which after 30 s without a measurement can lie 240–600 m further on |
| Trail history | Keyed **by number**, so the kept number keeps its own history through a merge, and a merge-retired number's history is discarded. Up to 60 samples of the estimated position (e, n), taken at the end of the station step on every tick where `tick % 10 == 0`, stored as `f32` (a conversion only), with the newest sample's tick. A drop discards it. The view breaks the kept number's line at the merge tick (from `TrackRenamed`'s `retired`), so no segment joins the old samples to the merged track's new position |

**The alternative (F39).** The same records could live beside the `Evaluator`, as presentation state
in `SimState` (`skein-engine`), fed from `picture()` and `picture_renames()`. That keeps
`StationBrain` decision-only and narrows the `autonomy-reviewer`'s scope. The writer prefers
`StationBrain`, because the crate boundary then guarantees that only station knowledge can reach them.
Both are deterministic and inside the boundary; the plan confirms one.

### 2.2 State, digest and snapshots

- **In the digest.** The records live in `SimState`, so the digest, snapshots, seek and parity cover
  them. `SNAPSHOT_FORMAT` steps from 5 to 6 (7 after M2a's engine merged, OD25).
- **The committed summaries.** Each `docs/metrics` summary's `final_digest` changes once. *As built
  (M1.5b):* no Rust test asserts that every other value is unchanged. The gate is the grep of the
  summaries, `summaries.sh --check` and `tools/metrics/unchanged.mjs` (`6b9a44f`).
- **Size.** About 516 B per track (480 B of samples, 16 B of last position, and the number and ticks).
  At 16 tracks that is about 8.3 KB (est.; M1.5b measures the station's track count on Valley Watch).
  That is about 3.7 % of the mean Valley Watch snapshot: 225,621 B, from 121 snapshots totaling
  27,300,109 B at `897b3cc` (`docs/perf/m1/desktop.json`). Over a full run it is about 1 MB, against
  M1d's 64 MiB budget.

### 2.3 The frame

| Change | Layout | Size |
|---|---|---|
| Track layer | `TRACK_STRIDE` 13 → 14: `number` appended (exact in f32) | 4 B per track per frame |
| New `trail` layer | Stride 121: `number, e0, n0, …, e59, n59`, newest first, NaN where there is no sample; rows in the track layer's order | 484 B per track; about 7.7 KB per send at 16 tracks (est.) |
| `Frame.trail?` | *As built (M1.5b):* optional `{tick, rows, data}`: the newest sample's tick, the row count and the layer; absent when the layer was not sent this frame (`6b9a44f`) | — |

**When the trail layer travels.**
- It is sent whole on a frame whose `trail.tick` differs from the last one posted.
- It is also sent on every start, seek and branch frame (`ticksStepped` 0, previews included), and the
  view applies it on every such snap frame.
- Otherwise `trail` is absent and the view keeps its copy. `trail.rows` 0 with a new `tick` means
  the picture really is empty.

That makes at most one send per simulated second: sixteen a second at 16×, about 124 KB/s of
transferred buffers (est.). `frameStrides` gains `trail`, and the stride check and the web fixtures
cover it.

**Trails survive seeks.** A seek restores a snapshot that holds the history. A smoke test compares a
trail at a tick reached by playing with the trail reached by a seek.

**Order of work.** This change lands first in M1.5b, as its own reviewed step, before any list or card
work. The `autonomy-reviewer` and a cross-model review check it (main §11).

## 3. Display events and the alert derivation (M1.5c; F25–F29, F40, F44)

### 3.1 Engine: transition events

The engine adds events that are presentation only: outside the state and the digest (main §4.3).
- Each compares this tick with the previous one only. After a restore, the "before" state is recomputed
  from the restored state, so the events are the same as a straight run's. A Rust test compares the
  events in (S, T] from a straight run with those from a run restored at S.
- Every event that names an operator track carries its `number`.

| Event | Emitted when | Carries |
|---|---|---|
| `CustodyShort` | A track's custody falls below its slots, to unheld (no custody link reaches it) or short (at least one custodian, fewer than its slots), or a track enters the picture below them | `track`, `number`, `held` (its custodians; 0 when unheld), `slots` (1, or 2 from HIGH or a P1 area) |
| `CustodyMet` | It is no longer below its slots | `track`, `number` |
| `TrackStale` | The track's age reaches 10 s | `track`, `number` |
| `TrackFresh` | A measurement brings it back under 10 s | `track`, `number` |
| `TrackDropped` (extended) | As today | Adds `number`, `last_measured` `{ e, n, tick }` (§2.1; its tick is t_m) and `neighbor`, `{ number, distance_m }` or null: the nearest other operator track that lay within 100 m (`LINK_MATCH_M`) of the dropped track **at t_m**, with the distance (the duplicate rule, below) |
| `TrackRenamed` (extended) | As today | Adds `number` (the survivor's) and `retired` (the number a merge retires, if any) |
| `Custody` (extended) | As today | Adds `number`, or none when the drone's track links to no operator track. Then the jump notice and the lane's tooltip name the drone's own identity in the `D12·#26` form, never a `T` name |

The new events are neither timeline marks nor `[`/`]` jump targets.

**The custody count.** The custody conditions count the drones of the custody-link rule, the LINK
layer's (one function, `Sim::custody_holders`), so the alert agrees with the map; the M2a UI part
moves that function to the station's heard fleet. A track's custodians are the distinct drones that
hold it in custody. A drone handing it over is left out of the count, as the track card leaves it out,
but its link still holds the track (make-before-break): a track only handovers reach is met, and one
custodian with a handover on a two-slot track is short. The rule is written once on each side,
`custody_class` and `custody_counts` in the engine and `custodyClassOf` in `scene/trackState.ts`, and
each side's unit test checks the same cases
(`the_custody_class_counts_custodians_against_slots_and_a_handover_holds_without_counting`,
`custodians_are_counted_per_track_and_a_drone_handing_over_links_without_counting`,
`trackState.test.ts`).

**The duplicate rule (I-A; F26).** Both tracks are compared at the same moment, the dropped track's
last measurement t_m:
- The dropped track's position is its last measured position.
- The other track's position is its trail sample at the last whole second at or before t_m. That is at
  most 1 s earlier (under 20 m at 20 m/s), and the trail history exists for exactly this: t_m is at
  most 30 s before the drop, and the history holds 60 s.
- Only if the other track has no such sample (it is younger than t_m) are both compared at the drop
  tick, the dropped track's coasted estimate against the other's current estimate.
- The tolerance is 100 m, the custody links' own match radius. A lost track's square stays at its last
  measured position either way.

### 3.2 Web: the derivation

**Inputs.** Alerts are a pure function of three things: the event log up to the **landed** tick, the
frame at that tick, and the view configuration. A seek's preview frames are never an input, so nothing
flickers while a seek settles.

**The entries.** Each is keyed by station number, which a rename keeps. A number's *end* is a drop, or
a merge that retires it.

| Entry | Opens | Resolves | Closes |
|---|---|---|---|
| Custody (attention) | 10 s after a `CustodyShort`, held 0 or short, unless a `CustodyMet` or the number's end comes first; one entry through both; a fall to unheld re-annunciates. The card's amber "1 of 2" therefore always has an entry once it has lasted 10 s | At `CustodyMet` | At the number's end |
| Stale (attention) | 10 s after a `TrackStale`, unless a `TrackFresh` or the number's end comes first: ISA-18.2's on-delay, as custody's. The symbol's stale ink, its triangle, its `STALE 0:12` and its dotted tail show from the `TrackStale` itself; only the entry waits | At `TrackFresh` | At the number's end |
| Clearance (attention) | At `ClearanceGuard` | — (a one-off; acknowledged or aged into *Earlier* after 60 s) | — |
| Lost (alert) | At a `TrackDropped` whose `neighbor` is empty | — | On acknowledgment |
| Likely duplicate (info) | At a `TrackDropped` with a `neighbor` | — | — |
| Run complete (info) | At the run's last tick | — | — |

A custody or stale condition that returns within 30 s of its entry's clearing reopens that entry at
once, counted (`×2`) and unacknowledged; one that returns later, or after a spell the on-delay voided,
starts afresh with its own on-delay (`ui/alerts.ts`'s `ON_DELAY_S` and `REOPEN_S`; `alerts.test.ts`).

**Acknowledgments** are view state, keyed on one annunciation, `key@annunciated`: its onset, a reopen
or a fall to unheld. A reopened or re-annunciated entry is therefore unacknowledged again.
- They survive seeks.
- When a branch discards the event log after tick b, any acknowledgment annunciated after b is
  cleared: a new future can reproduce the same key for a different event.

**A lost mark's card is its entry (C7).** A click on the lost square or its label opens the Alerts panel
at that entry, whose two lines give the last measured position and time, the last custodian and the
drop's time.

**Under View as** the queue names tracks by identity (`D12·#3`), never by station number, and keeps
every entry, its count and its toast (design §5).

**Toasts.**
- A red toast fires only when playback, running forward, crosses a lost entry's onset tick.
- A seek, a seek's preview, a branch or a restore never toasts.
- Drops whose onsets lie within 5 s of each other share one toast.

**The track's attention mark** (F44) shows at once while the track is unheld (as in M1), while it is
stale, and while its custody entry is open: short of its slots for 10 s (`scene/trackState.ts`'s
`needsMark`). A stale track's mark therefore comes from its age at 10 s, with its stale ink and dotted
tail, 10 s before its stale entry opens; no open stale entry is needed for it.

### 3.3 The alert count (reported at M1.5c)

A vitest file (vitest is approved; no loader or dependency) runs the WASM Node build over Valley Watch
seeds 1–20 at full length, which takes minutes. So it runs only under `ALERTS=1`, as the perf and
readability suites run under `PERF=1` and `READABILITY=1`, never in the default `npm test`. It
applies the web's derivation module and reports:
- the entries per level;
- the red toasts;
- the drops downgraded to "likely duplicate" that the evaluator shows were real losses: the dropped
  track was associated with a vehicle that no other track held within the following 30 s.

F25 and F26 are revisited before M1.5c closes if seed 1 shows any of these:
- more than one red toast in any two minutes;
- above 2 annunciated entries per 10 minutes, or any 10-minute window above 10 (ISA-18.2's maximum
  manageable rate and its flood line, over Attention and Alert entries);
- more than one in five of all seeds' downgraded drops was a real loss.

*As built (M1.5c):* `web/src/alertCount.test.ts` runs seeds 1–20 of every committed world under
`ALERTS=1` and writes `docs/perf/m1-5/c-alerts.json`, which its always-run tests check. An
annunciation is an entry's opening, a reopen within 30 s, or a fall from short to unheld (one rule
with the queue's, `alerts.ts`'s `annunciations`). ISA-18.2's lines gate the custody worlds, whose
fleets take custody as tasked: each world's mean at most 2 per 10 minutes, and no run's 10-minute
window above 10. The patrol worlds are measured and reported apart (§11). On every tick of every run
the harness also checks that the transition events agree with the frame's layers.
- The first run (`0dc4e43`) found staleness, then without an on-delay, carrying three custody worlds
  past both lines: Valley Watch 2.375 per 10 minutes with a window of 11, Valley Watch (radio) 2.525
  with 14, Cut Off 4.417 with 11. Stale spells are short, so staleness took custody's 10 s on-delay
  and its reopen rule, one rule for both (`alerts.ts`'s `arise`, `e8da7be`; §3.2). That supersedes
  the M1.5c plan's C6, under which a stale entry opened at the `TrackStale` itself.
- With it, every custody world is inside both lines (`docs/perf/m1-5/c-alerts.json`, `0fc3197`;
  seeds 1–20 at full length):

  | World | Annunciated over 20 runs | Per 10 minutes | Busiest 10-minute window |
  |---|---|---|---|
  | Valley Watch | 17 | 0.425 | 4 |
  | Valley Watch (radio) | 23 | 0.575 | 6 |
  | Cut Off | 38 | 1.583 | 5 |
  | Ridge Handoff | 0 | 0 | 0 |
  | Crossing | 0 | 0 | 0 |

- For seed 1 every revisit trigger above is false, and on every tick of every run the events agree
  with the frames (the file's `revisit` and `mismatches`).
- The patrol worlds, reported and not gated (§11): Valley Watch (M0) 13.375 per 10 minutes with a
  busiest window of 28, Test Ridges 8.6 with 15, Straight Road 2.25 with 10.
- At T+05:10 of Valley Watch seed 1 (tick 3,100, the five-second test's scene, nothing acknowledged)
  the queue holds nothing: `{"counted":0,"worst":null,"nothingFlagged":true,"active":[]}`
  (`queueAt0510`). The bell reads "Alerts: nothing flagged" (`Hud.tsx`).

## 4. What each piece reads

| Piece | Reads | Today | Change |
|---|---|---|---|
| Clock, time chip | The frame's tick; the timeline's horizon (the head) and the run's length | Exists | Web only |
| Custody figure, fleet, message rate | Track, link and drone layers; frame stats | Exists (M1d F1, F5) | None |
| Cursor readout, coordinates | The tile's heights; `tile.json` `provenance` (EPSG, origin) | The web does not read `provenance` yet | Web reads it |
| Context terrain, imagery | `context.json`, `context.u16`; four drapes | New assets | `build_tile.py`; main thread only |
| Tracks panel, labels | The track layer and links; station numbers | No numbers | Frame (§2.3) |
| Drones panel | Drone layer (activity), fleet layer (heartbeat age), links | Exists; activity is drone state until M2a (M1c departure 5) | Web only |
| Areas panel | Scenario areas; `OperatorInput` events; drone positions | Exists | Web only |
| Drone card | The `drone` query; the fleet layer; M1d's `speedText`, WHY and NIS code | Exists | Restyled |
| Track card | The track layer (position, velocity, covariance for the COVARIANCE section); `Custody` and `TrackRenamed` events; the custodian's NIS through the `drone` query, with `ui/nis.ts`'s 5.99 bound | Exists (M1d F7 in both panels) | Numbers and origin from the frame |
| Trails | The station's history | Missing | Engine and frame (§2) |
| Alerts | The event log and the landed frame | Events missing | Engine (§3.1); web (§3.2) |
| Orders | The input log, `send` results, `OperatorInput` events, the `high` flag | Exists | Web only |
| Layers, legend | The symbol atlas and line styles | Exists | Web only |
| Footprint outline | The `drone` query's footprint cells | Exists | Web only (marching squares, then two Chaikin passes) |
| Event-jump highlight | `Custody` and track events | Exists | Web only |

**The summary sentences** fill fixed templates from the decision record, the track layer and the event
log, and nothing else. Each template has a unit test on recorded fixtures.

*As built (M1.5d, OD43).*
- **The track summary's time** reads the event log's custody transitions for the track's number up to
  the tick shown (`heldSince`, `ui/cardText.ts`): `CustodyShort` with none held breaks its custody, the
  next `CustodyShort` or `CustodyMet` brings it back, and a gap shorter than the alarms' onset
  (`ON_DELAY_S` × the run's tick rate, as `ui/alerts.ts` counts it) keeps the time. Its unit test runs on a
  track's own log from Valley Watch seed 1, both sides of the boundary checked against the alarms' own
  log.
- **The area figures have one owner** (`ui/areaFigures.ts`). The label layer steps it on every canvas
  frame; it reads `dronesInside` on the display frame for every area in the list, labelled or not, at the
  layer's figure tick (`FIGURE_MS`) and at once on a new list of areas, on the first frame drawn for
  another lens or viewed drone, and on the first frame that shows a landing, and publishes a version only
  when a figure, the areas or the lens change. The labels' words and the Areas list's rows both read that
  publication, the list through `useSyncExternalStore` in the microtask after the canvas frame that
  published, before it is painted; the labels' rank still follows the frame's own count. Under View as,
  after a switch (`lens !== f.lens`: the lens or the viewed drone changes), it reads none yet while the
  frame cannot give the figures (`figuresReady`: the frame holds the viewed drone, from its query; Task
  12e). Since the review's fix round (`5d76622`, `aac56d4`), within the lens a frame that cannot give
  them is due for nothing (`figuresDue`: `ready && readDue(...)`), so the figures last read stand, never
  none yet and never zeros; a figure tick on such a frame stays on the reading clock (`readAt = now`,
  nothing read); and the answer is read as a landing is, so after a switch the figures show at the first
  tick after the answer (up to about 1.2 s;
  [record](../perf/m1-5/d-measurements.md#figures-from-tasks-12c-to-12f)), and during a fast drag under
  View as only when a tick finds an answer standing.
  `stepAreaFiguresFrom(f, tick, shown, lens, landing, now, frameCache)` reads the fleet and its readiness
  from the one display frame. Under View as a new list of areas between readings keeps each area's figure
  as of the last reading (`keptCounts` from `AreaFigures.kept`, keyed by name, priority and outline),
  since the drone's own copy of the intent leaves and returns with its answer. `kept` is apart from the
  list published, which a returning watch area was missing from until the final review's I-1 (`2bba4b1`);
  a new area's figure is made from the frame at once, or none yet where the frame cannot give it, and
  kept with them until the next reading; each reading replaces `kept`, so a switch clears it. In the
  operator's lenses a new list reads every figure at once, as Task 12d made it. A landing is read at once
  only when the last reading (`AreaFigures.readAt`, set by every reading, a tick that finds the same
  figures included) is the figure clock's period or more behind (`figureClock.ms`, `FIGURE_MS` in the
  app); otherwise the figure tick, which the layer already owes itself (`labelFrameDue`), reads it and
  takes the landing as read (`figuresDue`, which now takes the frame's time; Task 12f, `259136e`). The
  tick, a new list of areas, a lens and a change of readiness stay due at once. `areaFigures.test.ts`
  pins the quiet second (a landing a quiet second on reads at once, not 1 ms sooner; a drag's next
  landing 400 ms on waits for the tick), and the swarm smoke test's two drag windows time each label's
  figure change by a mutation observer. At the shipped 1 s Task 13's run read changes 1,139 and 1,148 ms
  apart, against 232 to 461 ms with every landing read at once
  ([record](../perf/m1-5/d-measurements.md#figures-from-tasks-12c-to-12f)). Since PR #10's CI fix the
  windows run the clock at 4 s, so that a runner drawing in software, whose landings come 1.45 s apart,
  still lands faster than it, and assert changes at least the period less 50 ms apart: 4,107, 4,102 and
  4,124 ms in the Picture here. The clock is a test hook (`web/src/ui/figureClock.ts`,
  `{ ms: FIGURE_MS, ticks: 0 }`, `window.__skeinFigureClock`): its period times the text refresh
  (`collectLabels`), the owed frame (`labelFrameDue`), the furniture read (`readsFurniture`) and the
  quiet period (`readDue`), and each refresh counts a tick. No app code writes it; it ships unset, as the
  other `window.__skein*` hooks do, until M7 gates them out of production. The jump test holds it
  (`Infinity`) across its jump back and asserts no tick struck, so only the landing can rename a track
  ([record](../perf/m1-5/d-measurements.md#pr-10s-ci-fix)). The cost: after a paused seek the area
  figures can show the previous reading for up to a second while the Tracks list and the track labels'
  names show the landed tick (their ages wait for the tick); and before the camera rig has framed the
  stage the layer owes no frame, so a landing deferred then waits for the next reading (the first moments
  of a load).
- **The lists under View as** (Task 12f). `frameGivesRows` (pure, `ListPanel.tsx`): the display frame
  is drawn for the lens and the viewed drone and, under View as, holds the drone's answer
  (`figuresReady`). Every list but Areas reads its rows only from such a frame, and reads again on the
  first one after a switch and after a landing (`frameGivesLanding`: `frameShows` and
  `frameGivesRows`, since under View as the store drops the answer with the old tick).
- **Names at a landing** (Task 12e). `collectLabels` caches each label's text under its identity and
  state, and remakes it at the figure tick or a lens switch; a track's station number is in neither key.
  So on the first frame that shows a landing (`landingShown`, once a landing), a track whose cached text
  names a number it no longer holds is named again by the landed number, line 1 only, its line 2 kept to
  the tick. A dragged timeline lands its seeks (119 of 120 steps in Task 12e's measure;
  [record](../perf/m1-5/d-measurements.md#figures-from-tasks-12c-to-12f)), so remaking every text at a
  landing would change the figures at each one.
- **A paused track card** draws only its custodian's answer for the tick shown (`cardInfo`,
  `standsStill`, `state/queryRule.ts`). Standing still, its re-read key adds the landed tick, so the
  pause, a frame landing after it and the paused tick's answer each read the card at once. The
  selection watch adds the play state, and the poller asks again as soon as a query that was out when
  the watch changed returns.

**The origin fact.** It reads `origin D12 · #26`, from the identity (origin, seq).
- View-as labels use the compact `D12·#26`.
- Search accepts `T12.26`, `12.26` and `D12 #26`, and matches them to the station number.

### 4.1 Interface details carried from round 1

These are plan-level details the design spec no longer spells out. The plan keeps each of them.

| Where | Detail |
|---|---|
| Timeline | In replay, a 2 px mark on the slider shows the head. The keys list names the lanes, top to bottom |
| Lists | The selected row scrolls into view when the selection changes on the map |
| Panels | A 40 px header (the uppercase 12 px title and count, actions at right), an optional 32 px search, the body, and a sticky footer for actions |
| Type | Line heights of 16, 18, 20 and 24 px for the 12, 13, 15 and 20 px sizes |
| Alerts | Two sections, *Active* (newest first) and *Earlier*. A row: severity icon · `T+05:10` · the name · the message · Go to · acknowledge. A condition that returns within 30 s reopens its entry and counts it (`×3`). The messages: "lost: no measurement for 30 s; last measured at 11S QA …"; "unheld for 0:12"; "held by 1 of 2 for 0:10"; "not measured for 0:20" (as a stale entry opens: 10 s to stale, then the 10 s on-delay); "terrain clearance guard intervened"; "dropped: likely duplicate of T039, 40 m away" |
| Red toast | `role="alert"`; it closes after 8 s, on Go to, or on acknowledgment |
| Lost mark | A click opens a small card: the last measured position and its time, the last custodian, and the drop's time. *As built (M1.5c):* the card is the mark's entry in the Alerts panel (C7, §3.2) |
| Orders | Orders after the playhead appear muted, marked "ahead". A branch discards the orders after it and says so in the notice line. Go to a watch area frames the area |
| Chips | `CUSTODY` filled friendly; `SEARCH` and `HANDOVER` outlined friendly; `HIGH` outlined in text ink; `UNHELD`, `SHORT 1 OF 2` and `STALE` outlined attention; `REFUSED` outlined attention; order states neutral (`--panel-raised`); M2's `OUT OF CONTACT`, `DEGRADED` and `RELAY` neutral |
| Cursor readout | Over the context ring it reads the ring's heights; off the map it reads `—` |
| Trails | Each trail is joined to the track's current interpolated position; its opacity falls from 1.0 to 0.15 with sample age |

## 5. Coordinates

**MGRS**, with no library.
- The ENU frame is the UTM grid offset by the tile's origin (`build_tile.py` crops in EPSG:32611). So
  `easting = 717195 + e` and `northing = 4029385 + n`.
- Zone 11 is 100 km set 5: its columns run J–R, so easting 7xx,xxx is Q. Odd sets start their rows at
  A, so northing 40xx,xxx is A. The latitude band is S (32°–40° N).
- Digits are truncated, not rounded. The ground station at (5115, 5115) reads `11S QA 2231 3450`.
- The whole context ring lies in zone 11 and the square QA: its east edge is near 114.35° W, west of
  zone 12's boundary at 114° W.

**Latitude and longitude** come from the inverse transverse Mercator series (about 60 lines). It is
tested against reference points that `build_tile.py` writes with `rasterio.warp.transform` (GDAL): no
new dependency.

**Grid convergence** is (λ − λ₀)·sin φ = 2.48° × sin 36.43° ≈ 1.47°. The readouts say "grid".

*As built (M1.5d).* The grid draws these lines: since ENU is the UTM grid less the tile's origin, each
kilometer line is a straight line in the map's frame (`scene/grid.ts`). Go to reads a typed reference
as the inverse of `mgrs` within the map's own 100 km square, which the whole exercise area lies in
(`ui/gridRef.ts`; its test checks every committed tile with a UTM frame).

## 6. Assets

**Fonts (OD11; F8).**
- **The files.** WOFF2 from IBM's Plex release, under `web/public/fonts/` with the OFL text. They are
  the Latin-1 split of each face, plus the symbol and Greek splits that the code-point list needs,
  declared with `unicode-range`.
- **Preloading.** Three faces are preloaded: Sans 400 (body), Sans 600 (the wordmark and the custody
  figure) and Mono 400 (the clock and IDs).
- **No layout shift.** Metric-matched fallback faces (`size-adjust`, `ascent-override`,
  `descent-override`; no dependency) keep the swap from moving anything. The label layer measures text
  after `document.fonts.ready`, and measures again when a face loads.
- **The coverage test (I-5)**, a vitest in Node:
  - It decompresses each committed WOFF2 with `node:zlib`'s Brotli, reads the table directory, and
    parses `cmap` (formats 4 and 12). WOFF2 does not transform `cmap`.
  - It checks **each face** against its own role's list, never the union: the Sans faces against the
    Sans list (Latin-1, plus — – − … → σ χ ≥ ’), and the Mono faces against the Mono list (the
    characters of identifiers, clocks, coordinates and the timeline readout: ASCII, · × ° and −).
  - It scans every place the UI puts text: string and template literals, JSX text, and CSS
    `content:` values in `web/src/**` (excluding comments and tests). Each non-ASCII character must be
    in the list of the face that renders it.
  - Operator-typed text: the draw form's area name accepts only the Sans list's characters, and
    refuses any other inline, with the reason. So no text the UI shows ever falls back to a system
    font.
  - It asserts that Plex Sans's `GSUB` still carries `tnum` after IBM's split, since the tabular
    figures depend on it.
- **At runtime,** a Playwright check calls CDP's `CSS.getPlatformFontsForNode` on every text node in
  the reference scenes, and expects only the Plex families.

**Context terrain (TR6; F13).**

| Aspect | Value |
|---|---|
| Asset | A 30.72 km square centered on the tile: 768 × 768 `u16` heights at 40 m (1,179,648 B). `context.u16` with a `context.json` header, beside `tile.json` (which never names it), built by `build_tile.py --context` from the 3DEP service |
| Why this extent | At the fit zoom, the visible stage at 1600 × 900 with the panels closed spans about 21.4 km (1,552 px at about 13.8 m/px, est.), so the ring allows 30.72 / 21.4 ≈ 1.43× of zoom-out; at 1920 × 1080, about 1.48×. Zoom-out stops at the ring's edge. On viewports wider than about 2.8:1 the fit itself would be wider than the ring, so the fit is clamped to the ring's extent too |
| Why 40 m | About 3 px per cell at the fit zoom; dimmed, contour-free context needs nothing finer |
| Why ≤ 1.2 MB | About 0.3 s at 30 Mbit/s, after the first frame; the default cold load stays near 4.0 MB (§8) |
| Drawing | One mesh of at most 150,000 vertices, shaded per pixel from the 40 m heights, with the exercise area cut out. The seam takes the tile's own edge heights, so 40 m cells never crack or step against 10 m cells; a skirt backs it in 3D. It fades to the background over its outer 2 km in 3D |
| Measurement | The file's size; its fetch in resource timing against the first frame; frame work with the ring on and off; captures at fit and at the farthest zoom-out, at 1600 × 900 and 1920 × 1080 |

**Imagery (OD12; F14), as built in M1.5d.**
- **Fetching.** `build_tile.py --imagery` fetches USDA NAIP 2022 from the USGS `USGSNAIPPlus`
  ImageServer, one 2048 px quadrant a request, with retry on a server error or a dropped connection (a
  2,000 px request returned 502 in the gap study's probe). The request is pinned (`naip_params`:
  program year 2022's source rasters), and a catalog query names the scenes: six USDA scenes, all
  acquired 12 June 2022 at 0.6 m, exported at 2.5 m (E4). A quadrant with a missing pixel refuses the
  build.
- **Conversion.** Plain Rec. 709 luma of the 8-bit RGB bands, rounded to a byte; nothing else is baked
  in. The tone lives in the shader (E1, D2): the build records `{ lo, hi, gamma }`, the mosaic's 0.5th
  and 99.5th luma percentiles and a 1.5 gamma (106.0, 186.0 and 1.5 over Valley of Fire), and the
  terrain's shader draws `mix(terrainBase, terrainLit, pow(clamp((luma − lo) / (hi − lo)), gamma))`,
  so no ground is darker or brighter than Relief's. A stretch baked into the JPEGs measured 1,814,870 B
  even at quality 40, over the 1.6 MB budget (D2).
- **Output.** Four 2048 × 2048 single-band JPEGs, `imagery-sw.jpg` to `imagery-ne.jpg`, at 2.5 m from
  the tile's pixel corner, written with `rasterio` (GDAL's JPEG driver). The quality is the highest from
  95 down whose four tiles total at most 1,500,000 B, never over 1,600,000 B (E3): 73, 1,473,124 B. The
  header is `imagery.json` beside `tile.json`, which never names it, so the engine's inputs stay
  byte-identical (E2); it records the request, the scenes and their date, the tone, the quality and
  each tile's bytes and SHA-256.
- **In the browser.** Fetched only on the first switch to Imagery, and uploaded as four R8 mipmapped
  textures: about 22 MB of GPU memory. The decoded bitmaps stay referenced for a context restore, 64 MiB
  (about 67 MB) more of main memory. The renderer uploads them again only in a frame drawn, so a restore
  asks one (`RenderPacer`'s `webglcontextrestored` listener; the final review's m-4).
- **The gray test.** `budgets.test.ts` reads each JPEG's frame header and asserts one gray component at
  2048 × 2048, its bytes and its SHA-256 against `imagery.json`, and that `tile.json` never names the
  imagery; `test_build_tile.py` checks the build offline, the network mocked.

## 7. Determinism and the boundaries

**Determinism.**
- The station records are an integer counter and copies. `tick % 10` is integer arithmetic; float `%`
  stays banned.
- The maps are `BTreeMap`s. The f64 → f32 conversion rounds identically on both targets.
- Parity runs every scenario at full length with snapshot resume, and is never loosened.

**The information boundary.**
- Numbers, last positions and trails come only from `picture()` and `picture_renames()`: station
  knowledge.
- The unheld and short conditions read the custody-link layer, which in M1 is drone state (M1c
  departure 5), as the held count already does. When M2a rebuilds the links from heartbeats, the
  alerts follow with no change.
- The Truth group and the ghost styling read truth, and only in the Truth lens.
- The M1c poison tests extend: under Picture, poisoning the vehicle truth layer changes no trail, alert
  or list row.

**The content boundary.**
- Sensing, tracking and supervision views only.
- Vehicles stay of unknown affiliation.
- "Lost" means a track the station dropped.
- There is no crosshair, reticle or target box drawn as a symbol, an icon or a glyph: the Fly-to icon is
  a navigation arrow. The system pointer the draw tool sets while a vertex is placed is the platform's
  cursor, not a drawn mark (design §4.1, F7). Go to drops no marker.
- Imagery at 2.5 m shows no identifiable vehicle or person.

## 8. Budgets: how they are measured

| Budget | Measured by |
|---|---|
| Frame p95 and long animation frames (desktop) | `perf.spec.ts`, with the probe gaining a Long Animation Frames count during 16× playback, with the panels open, a track selected and trails on, in Relief and in Imagery |
| Label and panel updates (desktop) | The probe's `labelUpdateMs`, and a new `panelUpdateMs` around the panels' rate-limited updates |
| Interaction | The probe's `interaction`, with new kinds: list select, alert Go to, panel switch, basemap switch (the first Imagery load reported apart) |
| TTI, LCP, CLS | The probe, with fonts preloaded and the context after the first frame |
| Fonts, context, imagery | `ls -l`, and resource timing |
| Main bundle | `gzip -c dist/assets/index-*`. The base is 351,673 B of JS and 3,059 B of CSS (the review's measurement of today's dist); the ceiling is the base + 50 KB |
| WASM | `gzip -c`; 216,323 B at M1d (Task 6a) |
| Engine tick; snapshots | `wasm-tick.mjs`: the mean tick, and `snapshotBytes` |
| Laptop | The owner's checklist run at M1.5a and M1.5d, if the owner chooses to run it; otherwise "not measured", as under OD5. Never gated. The layout is gated through emulated captures at 1366 × 768 and 1366 × 630 |

*As built (M1.5d), the probe `m1-5d-1`* (`web/src/probe/`; `tools/perf/probe-table.mjs` prints each
figure beside its design §7 target):
- **Playback** runs at 16× from tick 3,000 with the Tracks list open and a held track's card shown, in
  Relief (`playback`) and again from the same tick with the drape in (`playbackImagery`). The probe
  fails a Relief window that draws the drape, or an Imagery window that does not.
- **Long animation frames:** the `long-animation-frame` entries in each playback window, buffered and
  flushed before the window is read, counted over 50 ms (`costs.longAnimationFrames`).
- **Frames:** held to the display, the budget is judged by dropped frames at 60 Hz; the uncapped run
  gives the frame's own cost, which design §7's p95 judges.
- **Panel updates** (`panelUpdateMs`): the read of a rate-limited panel value and React's render that
  shows it, through its commit.
- **The basemap:** the first switch to Imagery, the drape fetched, decoded and drawn (`basemapFirst`,
  reported apart), and five later switches each to its next frame (`basemapSwitch`).
- **The cold load** (`load.transferredBytes`, E15): the page's resource entries and the worker's own,
  which it answers through a `resources` query, summed by kind up to 2 s of network rest after the
  context ring's load settles, the probe's own chunk left out; `fromCache` must be 0 for a cold
  figure. At M1.5d's close: 3,689,342 B (`docs/perf/m1-5/d-desktop.json`).
- **Interactions** begin from the card view the playback leaves, so they do not compare with M1.5c's,
  which began at the fit.

**The default cold load (est.),** about 4.0 MB in all:

| Item | Bytes |
|---|---|
| WASM, gzipped | 216,323 |
| JS and CSS, gzipped | 354,732 |
| Worker | 8,505 |
| Tile | 2,097,152 |
| Roads | 17,822 |
| Context | 1,179,648 |
| Fonts | about 120,000 |

## 9. Tests and evidence

**The readability suite** gains:
1. **The slot maps** for drones, tracks and ghosts. No slot value is owned by two conditions. No symbol
   owns the dashed stroke; only previews and pending geometry are dashed. Rendered sprites differ inside
   the slot that tells each pair of conditions apart. M2's conditions are reserved.
2. **The banner** at both edges: the exact text, `#007a33`, 20 px, never covered (`elementFromPoint`),
   with its tooltip.
3. **Font coverage** (§6): the cmap unit test and the CDP runtime check.
4. **Label bounds.** Every label lies inside the visible stage and clear of the furniture and the
   off-screen chevrons. Zero overlaps. In Truth, over the whole run, every untracked ghost is labeled
   or counted in the lens bar (extending the existing hidden-alerts test, with the cover fallback).
5. **Contrast.**
   - `contrast.test.ts` over the new tokens.
   - D2's `FRIENDLY_SELECTORS` test, extended to the new selectors.
   - D3's dimmed-text check, with its pinned ghost-name limit raised from 4.17:1 to ≥ 4.5:1.
   - axe in the new states: the list, a card with its factors open, Alerts, Orders, Layers, the replay
     chip, Imagery, and the 1366 layout.
6. **The imagery header** (§6).
7. **Reference scenes** at 1366 × 768 and 1366 × 630, and in Imagery. *As built (M1.5d):* 27 Imagery
   scenes, Valley Watch seed 1 at ticks 600, 3,100 and 6,000, each at the fit, at 3× and in 3D, at
   1366 × 630, 1366 × 768 and 1600 × 900, the drape drawn and the grid on in each (three tests). Each
   keeps the reference scenes' counts at zero and its most isolated drone at 40 friendly pixels or
   more, reads every drone's edge off the canvas against the halo beside it (3:1 or more, on-ink
   readings only), and counts the grid's figures against a floor that guards against their collapse,
   not against every figure.
8. **An honest legend.** Each swatch comes from its map element's code.
9. **Density.** In the reference scenes, a card has at least three `[data-fact]` elements per 100 px of
   its height.
10. **The MIL-STD-1472H block** (M1.5d), reported and never gated but for one pair: a character's
    visual angle at 70 cm on three displays, by §3.2.28's height and by a capital's; text contrast
    against 6:1 over every ground a label's pill stands on; ΔE(Yu′v′) and ΔE L\*u\*v\*; held against
    hollow (§5.17.26.2); Table V from the probe's results; the figures' rates. The attention words on a
    label's pill are gated at 6:1 (design §4.1).

**The focus audit** (M1.5d, a smoke test tagged `@heavy`; R1) walks every path where content changes
under a focused control: a lens switch that removes Layers' Truth group, View as with no drone and
while drawing, a seek that voids a focused alert row, the priority button while its order pends, a
branch that discards a focused order card, and a lane jump. The focus lands on its container's heading
or stays on the control, never on `<body>`.

**Smoke tests.**
- **Lists:** a row selects, and centers the entity within 400 ms; searching `T12.26` finds its number;
  hover doesn't select. *As built (M1.5b):* the capture's search example is `T01`, not `T0`, because
  at T+05:10 every number starts with `T0` (`capture-m1-5.spec.ts`).
- **The card:** the chosen option first; Show factors opens and closes.
- **Alerts:**
  - a seek to a recorded drop tick shows the red entry and the lost mark, with no toast;
  - playing across a drop raises one toast;
  - acknowledging dims the entry and lowers the badge;
  - a seek before the drop hides it, and a seek after shows it acknowledged;
  - a branch before it clears the acknowledgment.
- **Orders:** `SENT` → `AT STATION`; M1d's refusal wording; `ENDED`.
- **Layers and basemaps:** toggles; `B` fetches the imagery once; the context loads after the first
  frame.
- **The time chip:** REPLAY, back to the head, and RUN COMPLETE.
- **The cursor:** hovering the ground station reads `11S QA 2231 3450`.
- **Trails:** equal after a seek and after playing.
- **Keys:** every new key does what it says.
- **The laptop:** below 1500 px, the card takes the list slot, and ↑/↓ step through entities.

**Rust tests:**
- numbers: never reused; a merge keeps the smaller; the kept number keeps its history;
- the history: 60 whole-second samples; a drop removes it;
- the last measured position updates only with a measurement;
- the events are restore-invariant;
- the summaries are unchanged except `final_digest`;
- parity with resume, and `check_boundary.py`.

**Web unit tests:**
- MGRS, and lat/long;
- the summary templates;
- the alert derivation over synthetic logs: thresholds, merging, resolution, landed-tick only, preview
  frames ignored, branch clears, no toast on a seek;
- the orders reducer;
- marching squares and Chaikin;
- decoding the trail layer.

**The five-second test's answers** are recorded before the visit. The controller reads them from the
seed-1 run at T+01:00 and T+05:10 (the frame, and the Needs-attention derivation) into the M1.5d plan.
*As built (M1.5b, OD26):* under keep-station unheld tracks are rare, so the T+05:10 answers record
"all held" (`11/12 held · 1 untracked`). The readability scene for one unheld track pins tick 2,600,
and the contested trouble scene moves to the M2a UI part (`cb58c90`). *As built (M1.5d):* the answers
are committed as `docs/perf/m1-5/d-five-seconds.json` (`191bbac`), and the capture spec's two
five-second shots read the same three answers off the screen and list the areas named. The smoke
suite's swarm gate holds the "where" answer: at both ticks, at the 1600 × 900 fit, every area with
three or more drones inside has its label on screen, reading the Areas list's count (OD42 1, OD43 1).
*As built (2026-11-28, v0.3.2; and later that day, after the slice's review):* the record the gate reads is the
solver's own word, so the gate now holds the record too, for every area's label on both frames: it has the places
the candidate rule gives, eight about the vertex mean and a near and a far one on each side of each point along the
outline, and each reason it gives is one the frame bears out, by arithmetic in the test: a place "in a neighbour" has
its centre or a corner inside another area's outline, one "not wholly inside its outline" has its centre outside its
own or a side within a pixel of its box, and one refused by a symbol overlaps a symbol where it is drawn. A place the
layer's mask refuses for none of those reads "not allowed", and is not excused. The rest of this paragraph is as it
was written. The gate holds what rule 4 promises and no more. At both ticks every such
area has its label on screen reading the list's count, or the solver's record of that frame
(`window.__skeinLabelPlaces`, a reading for the tests that replays the solver's rules against what stood
when the label's turn came) shows the label written with that count and every place it could have stood
in refused, the far places with their leaders among them, each as the rule allows: in a neighbour, just
inside where its box does not fit, over a symbol, or by a label or a leader placed at a higher rank. An
area with a free place in the record is missing, as before. Since a claim is read by position the default
run has one such area: at T+05:10 Junction watch, P1 with three drones inside, is unnamed. Its outline is
70 px across at that fit and its label is wider, so none of the 24 places just inside it is one; of the
32 others, 8 stand in a neighbour, 21 over a symbol (three held tracks', T010, T013 and T015, the ground
station's, and a searching drone's, D2), and 3 are held by custody drones' labels (D37's, and D14's
leader), which outrank an area's. The gate held on the run before by that run's geometry.
Three fresh visitors took the test; each answered five of six, each missing a different "where", so
criterion 2 is recorded as not met (the M1.5d release note). The committed key holds the answers
alone; the capture's `d-five-seconds.json` also writes the areas named and each fit's reading (`named`,
`fits`), the answers identical (the re-audit's N4; the key is unchanged).

**The capture suite** runs with `--workers=1` (`npx playwright test --grep @capture --workers=1`): with
three workers it times out on long seeks.

**The design review** is a fresh general-purpose agent at M1.5d.
- It gets design Appendix A, the M1.5 capture list and design §4.13.
- It may view the private reference images in the session scratchpad, but never copies them or cites them
  as repository files.
- It scores every trait met, partial or missing, with a capture path for each verdict.

**At the close,** M1.5 records:
- a release note per slice (`docs/releases/m1-5a.md` to `m1-5d.md`);
- one study note, `docs/study/m1-5-c2-frame.md`, covering:
  - transverse Mercator and MGRS;
  - marching squares and Chaikin;
  - alert derivation as a pure function of the log;
  - label placement under insets and obstacles;
  - luminance and contrast math;
  - font subsetting and layout shift;

  with interview questions and answers;
- the review agents' prompts, pointed at `web/captures/m1-5/`.

## 10. Slice exit criteria

Every slice must pass the standing gates:
- Valley Watch custody ≥ 0.80;
- parity;
- the WASM tick;
- `cargo test`, clippy and `check_boundary.py`;
- the web tests and smoke;
- the metrics check;
- the automated readability checks.

**M1.5a, Canvas and chrome.**
- The banner, font-coverage, label-bounds and coordinate tests pass.
- The fonts and the context are within budget.
- TTI, LCP and CLS are within budget on the desktop.
- The 1366 × 768 and 1366 × 630 captures show the layout rules held.
- The captures in design §8 exist, including `a-truth-3d` (after M1d's D5) and `a-boundary-truth` (the
  boundary against `--truth` and the contours).

**M1.5b, Lists and cards.** The engine step lands first, with:
- the §9 Rust tests;
- parity and resume;
- the summaries unchanged except `final_digest`;
- an `autonomy-reviewer` pass.

Then smoke passes for the lists, the card, trails after a seek, event jumps and the laptop's list-card
turn-taking.

**M1.5c, Alerts, orders and legend.**
- The display events are restore-invariant.
- The derivation, orders and slot-map tests pass.
- Smoke passes for alerts, orders and layers.
- The alert count (§3.3) is reported, with the custody worlds inside ISA-18.2's lines, and F25 and
  F26 are revisited if seed 1 trips a trigger.

**M1.5d, Imagery and close.**
- The imagery header test passes, and the imagery is within budget and fetched only on a switch.
- The Imagery reference scenes pass.
- The §8 budgets are met, or recorded under OD5.
- The five-second test, the audit and the design review pass (design §1).

## 11. Risks and honest limits

| Risk | Mitigation |
|---|---|
| The frame drifts into open-ended polish | Gaps 1–8 only; fixed capture lists; M7 owns polish (TR7) |
| It reads as a copy of the reference console, or a generic dashboard | Design §4.13; the design review; Skein's own palette, type and words |
| Alert fatigue, or a real loss downgraded | The alert count and its revisit rules (§3.3); red for drops only |
| Imagery looks busy | Remapped into Relief's range; Relief is the default; the audit on Imagery scenes. It can stay off |
| A NAIP or 3DEP service fails | Tiled fetches with retry; the assets are committed |
| Fonts fall back, shift layout, or change label widths | The cmap test; preloading; metric-matched fallbacks; CLS gated |
| The engine change breaks determinism | Bookkeeping only; the behavior-unchanged test; parity with resume; reviewers |
| M2b's identity rework breaks the numbers | The M2 §11 amendment; M2b's tests keep the numbering rules |
| The laptop is unmeasured | Emulated layout gates; the owner's optional run (OD5) |

**Honest limits.**
- **Departure 5 is inherited.** M1's links and drone activity are drone state, so the held count, the
  unheld alerts and the Drones panel inherit it until M2a.
- **"Likely duplicate" is a station heuristic.** The evaluator's figures in Truth remain the arbiter,
  and §3.3 counts its misses.
- **The lost mark is not where the symbol vanished.** It sits at the last measured position, while the
  track's symbol coasted on before the drop. The label gives the time of the last measurement.
- **A number follows a station track, not a vehicle.** When the station splits one track into two, the
  new one gets a new number. A merge shows as a break in the kept number's trail.
- **A rename and a drop in one station step raise no lost entry.** The engine then logs the
  `TrackRenamed` alone, its survivor numbered 0, and no `TrackDropped`, so there is no last measured
  position to report. The queue still ends the old number's entries at the rename (`alerts.test.ts`,
  "a rename then a drop in one step"). The engine fix, a `TrackDropped` for that survivor outside the
  digest, is M2d's, with identity, merges and renames.
- **The patrol worlds flood the queue.** A patrol fleet takes no custody, yet the engine asks custody
  of every track it confirms, so each track opens an Unheld entry 10 s after it enters and holds it
  until its number ends. The queue reports that demand truthfully (`c-alerts.json`'s `reported`,
  §3.3). Valley Watch (M0) and Test Ridges exceed both of ISA-18.2's lines, with means of 13.375 and
  8.6 per 10 minutes and busiest windows of 28 and 15. Straight Road exceeds the mean line only: 2.25
  per 10 minutes, with a busiest window of 10, at the flood line but not over it. The fix, custody demand
  from tasking (an untasked fleet asks none), is M3's. The app opens Valley Watch, a custody world; the
  patrol worlds open by URL only.
- **Custody flaps.** A spell below a track's slots often lasts a tick or a few: in Valley Watch seed 1,
  T009 is unheld for one tick, from 3,306 to 3,307, and all 29 of that run's custody spells end inside
  the on-delay (`web/src/ui/fixtures/alert-logs.json`, `alerts.test.ts`). The on-delay keeps them out
  of the queue, but the map shows the state at once, so an `UNHELD` and its triangle, or a `1 OF 2`,
  can flash for one tick (0.1 s at 1×). Truth's untracked ghost flaps too, most visibly at 16×: the
  evaluator holds a vehicle only while its track's last measurement is under 5 s old (`CUSTODY_RULE`),
  so a track measured every few seconds moves its vehicle between the bold cell and the thin one. The
  engine fix is M2d's; M1.5 adds no display dwell (OD41 D7), and M1.5d's design review recorded the
  flapping as a known limit until then.
- **The faded trail is faint on lit terrain.** A stale track's solid trail is drawn in the stale ink
  and fades with age, down to 1.19:1 on lit terrain at the trail's 0.15 floor (recorded, not gated:
  `readability.test.ts`, "a stale trail at its 0.15 floor"). Since M1.5d its dotted tail is drawn at
  the stale ink's full value, 3.16:1 there, never faded for age (design §4.6, Q4).
- **Declared vehicles are exercise metadata.** Their count is worded "at least n", as in M1.
- **Bearings are grid bearings,** within about 1.5° of true north.
- **The context ring is scenery.** Nothing moves there.
- **The imagery is a 2022 grayscale still** at 2.5 m.
- **The banner is a convention of the genre,** not a claim of status; its tooltip says so.
- **M1.5 adds no autonomy.**

## 12. Amendment texts (applied after the owner approves)

M1d's Task 6c lands main §1, §3 (the M1.5 row, M7 and M8), L755, and the roadmap's M1.5, M7 and M8
rows with its north star (its mandate). These texts do not repeat them. Everything below is the M1.5
plan's docs task, applied after the owner approves. *Applied:* M1.5b applied the texts its slice owned,
and M1.5c the rest, in the words of what was built (design §10.1, §10.2); the M2 spec's slice letters
follow its demo-first order (M2 §14).

**The main spec.**
1. **§4.3, frame layers.** The Operator picture gains "station track numbers, and each track's last
   60 s at 1 Hz (M1.5 notes §2)". Events gain "transition events for alerts, and a dropped track's last
   measured position (M1.5 notes §3)".
2. **§5.6** adds: "Display-only context terrain and imagery sit beside the tile; the engine never reads
   them."
3. **§7.1** keeps its diagram as M1's, and adds: "From M1.5 the screen is the C2 frame (M1.5 design
   §3)." The "staleness heat map (subtle tint)" line becomes "search coverage by age: M2".
4. **§7.2.**
   - "A frame's stroke keeps its 2525 meaning: solid is present, dashed is planned or proposed. No
     symbol is dashed; drones, tracks and Truth ghosts use the slot maps of M1.5 design §4.5."
   - The M2 bullet's "dashed stays handover" becomes "handover is the north-west role modifier".
   - Add trails, the lost mark, the boundary, context terrain, the two basemaps, and the footprint
     outline.
5. **§7.3 to §7.6:** the lens bar, and lenses drive the lists; the card; lanes, the time chip, the
   orders chips and jumps; §7.6 becomes "Status strip".
6. **§8.1:** the slot-map, banner, font-coverage, label-bounds, imagery-header and restore-invariance
   checks. **§8.2:** the rows of design §7, and the 1366 × 768 layout gated by emulated captures.
7. **§9.**
   - Rule 1 adds: "Imagery is luminance only; the banner's green is a marking, not a state; controls
     use the neutral `--control`."
   - Rule 7: "One type family, IBM Plex: Sans, with Mono for identifiers, clocks and coordinates;
     non-letter marks are icons, not text."
   - Rule 8 adds: "and an operator-requested camera move of at most 400 ms".
   - Validation: the slot maps for every symbol from M1.5, and the five-second test gains "where the
     swarm is".
8. **§10.** The data line adds USDA NAIP imagery (public domain) and IBM Plex (OFL, self-hosted
   files).
9. **§2, principle 6,** adds: "A professional C2 presentation at the reference console's bar is the main goal (OD8)."

**The roadmap and `CLAUDE.md`** (outside 6c's mandate):
1. "M1d or M7: the station's coverage tint" becomes M2 (the controller's ruling).
2. The font is decided (OD11), no longer "at M7".
3. The M3 items that F9 brings forward (the end-of-run playback state) are marked as moved to M1.5.
4. `CLAUDE.md` gains the M1.5 capture command, at M1.5a once captures exist.

**The M2 spec.**
1. **D15, and §9's drone-contact row:** "Handover is the north-west role modifier (M1.5 TR1); dashed
   marks no symbol."
2. **D25, and §9's Comms and Truth rows**, refined by the controller's ruling on F41:
   - three independent cues: the pattern shows weakness (dotted, else solid), a chevron shows a one-way
     link, and the width shows a bridge (3 px, else 1.5 px); a weak one-way link is dotted with its
     chevron;
   - Picture draws station-known links in `--link` (6.3:1 on lit terrain), and Truth draws true links
     in `--truth` (3.3:1), never both at once.
3. **§9's placements,** as design §6 gives them, plus:
   - the M2 alert rows of design §4.9;
   - a Search coverage (age) row, fed by the station's merged coverage grid once a simulated second
     (10,609 `u16` cells: 21,218 B per send).
4. **§8, presentation:** the white-cell panel floats at the visible stage's bottom left, with its
   hatched frame, its lens-bar tag, its own log and the Exercise lane. It never appears in Alerts or
   Orders.
5. **§4.2** and the pending readout become the chips `AT STATION → RECEIVED N/M → DONE`.
6. **§10's poison tests** extend to trails, alerts and list rows.
7. **§11.**
   - "5 after M1d" becomes "6 after M1.5". *Applied in M1.5b as "7 after M1.5b and the M2a engine"
     (OD25).*
   - The station's state gains the numbers, the last measured positions and the trail history.
   - M2b's identity changes keep the numbers: a merge keeps the older one, with its history.
8. **§12:** the budgets are as met at M1.5.
9. **§14:** M2a, M2c and M2d each move their conditions from reserved to live in the slot-map test.
10. **§17, item 7:** `C` and `X` stay reserved.

## 13. Sources

- **Symbology:** MIL-STD-2525D: solid is present, dashed is planned or anticipated
  (http://www.mapsymbs.com/MilStd2525D.pdf).
- **Grids:** NGA.SIG.0012, *Universal Grids and Grid Reference Systems*†.
- **Markings and status:**
  - Astro UXDS, Classification & Control Markings, https://www.astrouxds.com/components/classification-markings/
  - Astro UXDS, the Status System, https://www.astrouxds.com/patterns/status-system/
- **Fonts:** IBM Plex under the OFL, https://github.com/IBM/plex†.
- **Imagery and elevation:** the USGS `USGSNAIPPlus` and 3DEP Elevation ImageServers (public domain).
- **APIs and patterns:** the Long Animation Frames API†; CDP's `CSS.getPlatformFontsForNode`†; the WOFF2
  format†; the WAI-ARIA tabs pattern†.
- **Repository and branch:**
  - `docs/perf/m1/desktop.json` (`897b3cc`);
  - M1d Task 6a (WASM, 216,323 B);
  - `scenarios/tiles/valley-of-fire/tile.json`;
  - `docs/metrics/valley-watch.json` (`clearance_interventions: 0`);
  - M1d's commits `9176433`–`25e6679`;
  - the independent review of this spec, whose measurement of the dist is used in §8.

† Details are from memory or search; the link was not opened.
