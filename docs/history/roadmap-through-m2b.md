# Skein roadmap

## North star

> **Skein is a professional-grade C2 over a decentralized drone team that keeps working while the mesh
> is jammed and partitioned, and explains every decision.**

That is the sentence an evaluator should repeat after the M7 demo. The demo must show five moments:

| # | Moment | What the evaluator sees | Built in |
|---|---|---|---|
| 1 | Held at a glance | A professional C2 screen: a full-bleed map on real terrain. From the first screenshot, a newcomer can say how many vehicles are held, which one is in trouble and where the swarm is working | M1, M1.5; its "where" with M2's coverage layer (M1.5's five-second test was not met) |
| 2 | Handoff before the ridge | A drone hands a vehicle over before a ridge hides it: make-before-break, never a gap. Since M2a's keep-station, a custodian that can follow its vehicle over the ridge does: "hand off when you must, not whenever you can" (OD17a). Its demo treatment is M7's (OD20) | M1 |
| 3 | Jammed and cut off, still working | A jammer switches on, links fail and drones fall silent and age. The mesh splits, and the cut-off drones carry on with the last intent they received | M2 |
| 4 | Relay and heal | A drone climbs to relay, the mesh heals, and the operator's pending order lands | M2, M3: its mast half in M2a's Far Valleys; the climb in M2c (Cut Off's scripted cut cannot show it) |
| 5 | Why, and against what | Any drone, and any escalation, says why it chose what it did, from its own knowledge. Truth checks it, and the team is measured against a central controller with fallback | M1, M2, M3, M5 |

Every milestone plan is checked against the sentence and the five moments (owner decision OD6,
2026-09-28).

Status: **M1 Custody closed. Its exit criteria are met except two: the laptop's §8.2 rows (not
measured, OD5) and the five-second test (a partial pass). M1.5 C2 Frame closed 2026-10-09 with
M1.5d: three of its four checks pass (the nine readability rules, the cold visitors' items and the
design review); the extended five-second test is not met, five of six answers at each of three visits
(the [M1.5d release note](releases/m1-5d.md)). M2 Contested's M2a is done, engine and UI: its UI
part closed on 2026-10-13 (the [M2a UI release note](releases/m2a-ui.md)). M2b Jamming
is reconciled in [PR #13](https://github.com/kaseLunt/skein/pull/13), open for review. Engine/docs
review fixes are locally validated; the separate web review lane delivers the web fixes, each with its
test, and a 150-scene readability run ([measurements](perf/m2b/measurements.md#readability)). Headed performance is
the named post-merge follow-up M2B-PERF, not a merge blocker
(owner, 2026-10-16). M2c Heal follows M2b.** M2a's engine part (2026-10-01): keep-station custody, the radio channel, partitions and the
station's contact knowledge. Its UI part (2026-10-13): silent drones and their groups on the map, the
Mesh readout, the station's card for a drone it does not hear, Truth's true links and ghosts, and
Far Valleys, where raising the mast brings a shadowed team back.

M2b's original checkpoint is preserved; reconciliation onto the merged M2a UI base is
complete in the reviewed integration commit `27efb11`. Its [release note](releases/m2b-jamming.md) records the gates,
the measured-region expiry clarification and the scope left to later slices. The integrated
correctness suites, full alarm report, shared UI, region legend, rendered lens-isolation checks
and formal boundary review passed at that checkpoint. [Hosted CI on `27efb11`](https://github.com/kaseLunt/skein/actions/runs/38939525395)
passed all twelve jobs and all 85 browser cases; both packed-checkpoint memory cases also passed
three loaded local runs each. Source-on WASM averages 1.997 ms, below the 3 ms gate; accepted
200/500-drone scale figures remain report-only. M2B-PERF requires
a new headed measurement that passes the process/CPU guard after the web cost fixes. Fresh full
and uncapped probes passed their tests, but the guards rejected their captures; all prior misses
and rejected runs remain recorded in the [archive index](perf/m2b/measurements.md#archived-rejected-captures).
The owner explicitly deferred performance acceptance until after merge; no timing limit was relaxed
and no rejected run became accepted. Engine review fix `c912b41` passes 610 Rust tests, ten parity
cases and five 20-seed gates; generated summaries and paired arms remain unchanged. The full
200-run alarm recount reduces Far Valleys from 228 to 114 annunciations and Cut Off from 65 to 59,
with zero event/frame disagreements. The [current PR checks](https://github.com/kaseLunt/skein/pull/13/checks)
record hosted results for the follow-up commits; the web review lane's fixes are validated by the tests
its [release note](releases/m2b-jamming.md#reconciliation-acceptance) cites and that readability run.
The generic OD36 delivery log belongs to M2c Heal; M2b keeps its
existing per-class counters.

Links:
- [System design](specs/2026-09-24-skein-design.md)
- M0: [plan](plans/2026-09-24-m0-foundations.md) · [release note](releases/m0.md)
- M1a: [plan](plans/2026-09-24-m1a-sense-and-track.md) · [release note](releases/m1a.md) ·
  [study note](study/m1a-sense-and-track.md)
- M1b: [plan](plans/2026-09-24-m1b-search-and-custody.md) · [release note](releases/m1b.md) ·
  [study note](study/m1b-search-and-custody.md)
- M1c: [plan](plans/2026-09-26-m1c-operator-view.md) · [release note](releases/m1c.md) ·
  [study note](study/m1c-operator-view.md)
- M1d: [plan](plans/2026-09-27-m1d-release.md) · [M1 release note](releases/m1.md) ·
  [M1 study note](study/m1-custody.md)
- M1.5: [design](specs/2026-09-29-m1-5-c2-frame-design.md) ·
  [build notes](specs/2026-09-29-m1-5-c2-frame-build-notes.md) ·
  M1.5a: [plan](plans/2026-09-29-m1-5a-canvas-and-chrome.md) · [release note](releases/m1-5a.md) ·
  M1.5b: [plan](plans/2026-09-30-m1-5b-lists-and-cards.md) · [release note](releases/m1-5b.md) ·
  M1.5c: [plan](plans/2026-10-01-m1-5c-alerts-orders-and-legend.md) · [release note](releases/m1-5c.md) ·
  M1.5d: [plan](plans/2026-10-05-m1-5d-imagery-and-close.md) · [release note](releases/m1-5d.md) ·
  [study note](study/m1-5-c2-frame.md)
- M2: [spec](specs/2026-09-28-m2-contested-design.md)
- M2a, engine part: [plan](plans/2026-09-30-m2a-radio-engine.md) ·
  [release note](releases/m2a-radio-engine.md) · [study note](study/m2a-radio.md)
- M2a, UI part: [plan](plans/2026-10-02-m2a-ui-contact-mesh-mast.md) ·
  [release note](releases/m2a-ui.md) · [study note](study/m2a-radio.md#11-what-the-operator-sees) §11
- M2b, jamming: [plan](plans/2026-10-02-m2b-jamming.md) ·
  [release note](releases/m2b-jamming.md) · [study note](study/m2b-jamming.md)

Every milestone ships a working local demo, a one-page release note and a study note that
explains its mechanisms for interview preparation. Each later milestone gets its own short spec
when the previous one is nearly done; this table keeps all of them in view until then.

| # | Milestone | Headline visible result | Status | Foundations already laid for it |
|---|---|---|---|---|
| M0 | Foundations | Real terrain, 50 drones and 12 vehicles from the Rust engine in the browser; native and WASM produce identical results | Complete | — |
| M1 | Custody | Search, detect and hold moving vehicles; uncertainty ellipses; anticipatory handoff before ridges; operator picture vs truth | Closed 2026-09-29: exit criteria met except the laptop's §8.2 rows (not measured, OD5) and the five-second test (a partial pass). See the [M1 release note](releases/m1.md) | M0: autonomy trait and `LocalView`, terrain line of sight, public road graph, heartbeat-built fleet picture |
| M1.5 | C2 Frame | A professional C2 console. A full-bleed map on real terrain, with the exercise boundary and context terrain; a list rail; a card inspector; an alerts queue; an orders log; a Layers panel that is also the legend. Banner, `T+` clock, track trails, greyscale imagery ([design](specs/2026-09-29-m1-5-c2-frame-design.md)) | Closed 2026-10-09: M1.5a–d done; readability, the cold visitors' items and the design review pass; the five-second test not met (5 of 6 at each of three visits; its "where" carried to M2's coverage layer); design §7's budgets met on the desktop; CI's shards measured on M1.5d's PR #10, its green run at 16 min 43 s, 15 min 50 s, 19 min 4 s and 18 min 27 s, so the owner's ruling's condition for a fifth runner (a real shard over about 15 min) is met; M1.5d merges on four shards, and a CI-only PR right after the merge adds the fifth runner (owner decision, 2026-10-11). See the [M1.5d release note](releases/m1-5d.md) | M1c: screen-space symbols, the label solver, lenses, palette tokens. M1d: preview-then-settle seeks, the look-ahead, the in-page probe, axe, the neutral control accent |
| M2 | Contested | RF mesh with terrain blocking and jamming; partitions; relays form, including a tethered relay mast over the ground station; tracks age; operator orders pend. Its UI builds into the M1.5 frame | M2a engine and UI done (UI closed 2026-10-13). M2b reconciled in [PR #13](https://github.com/kaseLunt/skein/pull/13), open for review: baseline correctness and boundary review complete, hosted CI green on `27efb11`; engine/docs review fixes locally validated; the web review lane delivers the web fixes, each with its test, and a 150-scene readability run. M2B-PERF is a post-merge follow-up. M2c Heal follows M2b. See the [M2a engine](releases/m2a-radio-engine.md), [M2a UI](releases/m2a-ui.md) and [M2b](releases/m2b-jamming.md) release notes | M0: all information travels as messages through a swappable channel; the ground station is a node; line-of-sight cost measured. M1c: operator intent is a versioned message the station broadcasts whole; position-matched custody links and events. M1.5: the frame's reserved slots for Mesh, Comms and exercise control |
| M3 | Command | Operator draws intent, sets the autonomy dial and answers escalations; guided opening; share links | — (after M2) | M0: typed, tick-stamped, replayable operator inputs; exact seek; timeline branch rule. M1c: engine-validated inputs (`checkInput`), the draw tool, the timeline's branch notice. M1.5: escalation cards and order chips placed in the frame |
| M4 | Attrition | A realistic unarmed fleet — quadcopters, nano multirotors, hand-launched and catapult-launched fixed-wing, VTOL hybrids and small helicopters (spec §5.3) — with drone loss, GPS-denied drift, scouts vs relays, energy and return, allocation repair | — (narrowing to 2–3 airframe classes: decided at M4 planning) | M0: navigation state separate from truth; per-scenario drone parameters; clearance metric; `DroneBrain` enum for per-type policies. M1c: symbol frames built by affiliation; the drone query reports the navigation solution |
| M5 | Evidence | Monte Carlo, fair baselines (central with fallback, independent), disruption sweep with crossover, fleet-mix comparison, replay verification, tamper demonstration | — | M0: counter-based randomness for matched worlds, headless CLI summaries, state digests, brain enum for swappable policies. M2: the central-with-fallback comparison arm |
| M6 | Voice | Plain-language tasking produces a typed task the operator confirms | — (placement, possibly after M7: decided at M4 planning) | M0: operator inputs as a JSON contract across the engine boundary. M1c: generated contract fixtures and strict decoders |
| M7 | Polish and release | The reference-class polish pass: imagery tuning, motion, per-entity history, 3D. **Application-ready release**: public URL, README, "About the model" panel, spec §1 reworded. No trailer (OD8; TR7) | — | M0: renderer isolated in `web/src/scene`; display-rate interpolation. M1c: one display frame per render, screen-space sprites, pure camera poses, palette tokens. M1.5: the frame and its design language |
| M8 | Optional | Wildfire scenario; multi-operator server mode; standard C2 export | — | M0: `SimTransport` seam; versioned scenario format |
| M9 | Cinematic (optional) | Lighting, atmosphere, an airframe model per platform class, effects. Only at the very end, and never at the main line's expense (OD8) | — | M1c: the renderer's 3D camera and palette tokens |

## Owner decisions

### M2b review decisions, 2026-10-16

- **Valley Watch (contested)** remains reported rather than gated against the steady-state alarm-rate
  limits. Its source demonstrates observed jammed/deaf drones and a measured region. It does not
  promise a group losing station contact: one-way receptions can keep all 50 drones heard even
  when the two-way routing graph splits. The quiet radio arm stays gated. The repeated seed-15
  degraded-custodian episodes are investigated with received reports and custody transitions.
- **D24 retention** is reaffirmed from the oldest contributing measurement. The clarification was
  made after two seeds missed the 60 s quiet-region check by 0.8–0.9 s. A filtered report can arrive
  after shutdown while still incorporating earlier elevated measurements; receipt/send time must
  not renew their lifetime. This decision adds neither source knowledge to the station nor grace
  time to the gate. True-footprint overlap remains measured and reported, not a pass/fail threshold.
- **Exercise control** stays in the list slot, with a hatched frame and an EXERCISE lens-bar tag;
  the web review fixes add those cues. **View-as map Comms** is deferred to M2c Heal. M2b retains
  the drone's own RADIO card and neighbor table; only map links are deferred.
- **M2B-PERF** is a post-merge follow-up after the web cost fixes: capture a clean guarded headed
  full probe and uncapped probe, preserving the existing budgets. The accepted Node source-on
  tick figure and report-only scale figures remain historical evidence. Failed/rejected captures
  are preserved privately with a committed SHA-256/reason index. This is a scheduling decision,
  not performance acceptance or authorization to merge PR #13.
- **Review fixes** use new commits above the reviewed integration commit. Engine/docs and web
  fixes run in separate lanes; merging remains a separate owner action.

Open:
- **The laptop and phone probe rows** (spec §8.2). Skipped for M1 (OD5, 2026-09-28): the M1
  release note says "not measured". The M2 plan asks again. The probe runs on any machine
  (`?probe=1`, `?probe=light`), and the phone is reported, never gated.
- **M4's narrowing** to 2–3 airframe classes, and **M6's placement** after M7: decided at M4
  planning (2026-09-28).
- **First public URL:** at M7, with the application-ready release (owner decision, 2026-09-27;
  no showing before M7, OD6).
- **The card's held-since boundary:** a custody gap shorter than the alarms' 10 s on-delay keeps the
  track card's held-since time, a controller's ruling the owner may change to the strict time, a gap
  of one tick restarting it (the [M1.5d release note](releases/m1-5d.md#honest-limits)).

Decided during M1.5d (2026-10-08 to 2026-10-11; details in the
[M1.5d release note](releases/m1-5d.md)):
- ~~The checks' first findings~~ — OD42: area labels by their own outline, busiest first; furniture
  yields its ground, never its words; the exercise name to `SKEIN`'s tooltip below its floor, and the
  Keys button at the tool rail's foot (deciding the M2a UI part's strip task); the polish left to the
  controller, but for the Alerts panel's own group for cleared and ended entries, moved to the M2
  slices.
- ~~The second visit's findings~~ — OD43: area labels carry the drones inside, the Areas list's
  figure; the second cold visitor's four small defects fixed at once (the card summary's held-since
  time, a paused pending order's words, the run's end shown ended, a value that moved while paused);
  then a third fresh visitor.
- ~~Space~~ — OD44: Space plays and pauses everywhere outside text fields, list rows included; a row
  selects with Enter or a click. As built and kept by the owner (2026-10-09): a native control the
  keyboard reached (a button, link, checkbox or radio) keeps Space as its press, since Space is the
  only key that toggles a native checkbox.
- ~~A fifth web runner in CI~~ (2026-10-11): measured on M1.5d's PR #10, whose green fifth run took
  16 min 43 s, 15 min 50 s, 19 min 4 s and 18 min 27 s, every shard above about 15 min, so the ruling's
  condition (2026-10-04) was met. M1.5d merges on four shards, since no job time limit is set and a slow
  shard is slow, not failing; a small CI-only PR right after the merge adds the fifth web runner,
  rebalances the `@heavy` tests and measures itself on its own PR (the
  [M1.5d release note](releases/m1-5d.md#ci)).
- ~~The held watch area's blink under View as~~ (2026-10-11): carried to M2, to its intent under loss,
  how a drone's copy of the operator's orders is shown.

Decided during M1.5c and the planning of M2a's UI part and M1.5d (2026-10-01 to 2026-10-03; details
in the [M1.5c release note](releases/m1-5c.md) and the plans):
- ~~Truth's unheard drones~~ — OD27: in Truth a drone the station has not heard is drawn as a ghost at
  its true position, with an error line to its held symbol (the M2a UI part's U1).
- ~~Drones never heard~~ — OD28: a drone the station has never heard is a `NO REPORT` row in the
  Drones list's Out of contact group, in its identity hue with the no-contact badge, with no position
  to fly to and a card of roster facts only (U2; it overrode the draft's choice).
- ~~Cut links~~ — OD29: cut links are drawn only at the selected drone, with a count in the lens bar
  (U7).
- ~~The contested scene's cold visitor~~ — OD30: the cold-visitor run on OD26's contested scene
  happens at the M2a UI part's close-out.
- ~~The bundle~~ — OD31: the 404,732 B ceiling stays through M1.5 (if it tightens, code only the
  test hooks reach leaves the main chunk first); from M3 each milestone budgets what the first screen
  needs, the rest loaded lazily, gated on the laptop's time to interactive once measured.
- ~~Scale~~ — OD32: the 3 ms tick stays the gate on the 50-drone demo scenarios; 200 and 500 drones
  stay reported, not gated (spec §8.2); M4 makes the exact, digest-preserving optimization.
- ~~Keep-out zones~~ — OD33: in M3, as convex polygons; routes are recomputed when a zone changes,
  and autonomy never enters one.
- ~~The public release~~ — OD34: the repository goes public at M7; vendor names leave the documents
  and the one code comment then, beside the README; commit messages stay, so cited hashes stay
  valid; no new vendor name is written meanwhile.
- ~~The reference laptop~~ — OD35: spec §8.2's reference laptop is a mid-to-high-end 2026 laptop;
  the budgets still gate on the desktop, and the laptop's rows stay reported (OD5).
- ~~Independence~~ — OD36: an independent evaluator, written by a different model family from the
  spec text alone, checks the engine's reported metrics; provenance hooks go into M2's slices, a
  provenance auditor and a tamper demonstration into M5, the "Why?" chain into M7; and every review
  mutation-checks its task's key claims.
- ~~M2b's interference model~~ — OD37: the owner implements M2b's interference model.
- ~~Far Valleys~~ — OD38: design F3, a six-drone team alone in a far valley that only the raised
  mast reaches.
- ~~The metric definitions~~ — OD39: settled after the independent comparison: a custodian is the
  slot holder; NEES samples every vehicle with an associated operator track; a drone's contact age
  counts from its report's sent tick; position error spans every associated pair, fresh and stale
  shown apart.
- ~~The pace~~ — OD40: about ten mutants a review, aimed at the task's riskiest rules; the full smoke
  suite and the readability sweep once a task, at its last step; the next task built in a worktree
  while the current one is reviewed; a docs-only task checked by the controller.
- ~~M1.5d's decisions~~ — OD41: the 2022 NAIP imagery committed, public domain and credited, its
  tone set in the shader; an MGRS grid, off by default; text figures at 1 Hz, queries at 2 Hz; the
  pan clamp kept; the 10 s countdown on a far seek routed to M3; no display dwell in M1.5, with the
  Truth lens bar's count rate-limited; the laptop probe if convenient; a basemap brightness control
  at M7; the imagery service's addresses treated as data; the footprint's lines premixed over lit
  terrain.

Decided during M2a's engine part and M1.5b (2026-09-30 and 2026-10-01; details in the
[M2a engine release note](releases/m2a-radio-engine.md) and the [M1.5b release note](releases/m1-5b.md)):
- ~~The Codex model~~ — OD21: Codex cross-model reviews run gpt-6-astra, passed per run; the Codex
  configuration is untouched.
- ~~Silent drones' colour~~ — OD22: a silent or ageing friendly drone keeps its constant identity
  hue, friendly blue (MIL-STD-2525D), and shows its state by luminance, dash or badge, never by
  amber. The M2 spec's §9 applies it: a constant hue plus an amber no-contact badge, superseding
  M1.5a's "amber by 30 s". Amber on a status readout, such as Mesh, stays.
- ~~An "S" marker~~ — OD23: no "S" marker.
- ~~Cursor on Target export~~ — OD24: CoT file export goes in M7.
- ~~The merge order~~ — OD25: M2a's engine part merges into `main` now, by a PR merged on green.
  M1.5b merges `main` after its Task 6, as one dedicated step: the engine conflicts, the re-bump to
  `SNAPSHOT_FORMAT` 7, the regenerated summaries, `arms.json` and fixtures, and the full suite.
- ~~The five-second test's "trouble"~~ — OD26: under keep-station a drone holds every operator
  track at the test's reference ticks (the figure reads 5/12 held at T+01:00 and 11/12 at T+05:10,
  short only by vehicles no track stands for yet), so "which one is in trouble" moves to the
  contested world. M1.5 records "all held" there honestly; the readability unheld scene pins the
  rare tick 2,600; once M2a's UI part lands, the five-second trouble scene is Cut Off at the cut, a
  silent group. Landed with M2a's UI part: Cut Off seed 1 at T+06:00, `15 OUT` over `LAST 1:00` and
  `Mesh 35/50 · 1 group out` beside T006's loss
  ([the scene](perf/m2a-ui/five-seconds-cut-off.md)); the readability unheld scene now pins tick 760
  under the station's links ([scan](perf/m2a-ui/unheld-scan.md)).

Decided during M1.5a (2026-09-30; details in the [M1.5a release note](releases/m1-5a.md) and the
M1.5a plan's ledger):
- ~~M2's engine work in parallel~~ — OD14: M2's engine work starts in parallel with M1.5, in a
  separate worktree and branch (`m2a-engine`).
- ~~The review loop~~ — OD15: a lighter loop:
  - no re-review after a fix round whose findings are all Minor;
  - sonnet reviewers for small tasks, opus for significant ones.
- ~~A cross-model review~~ — OD16: a Codex cross-model review is allowed for M2.
- ~~Custody churn~~ — OD17: fixed in M2a, gated. OD17a, on the owner's "we just want the best
  outcome": M2a adopts the keep-station custodian planner the investigation measured.
- ~~Far Valleys, fleet groups and the D2 headline~~ — OD18: they move to M2a's UI part.
- ~~The central-with-fallback comparison arm~~ — OD19: it goes in M2d.
- ~~A showing before M7~~ — OD20: nothing changes for a showing before M7 (OD6 reaffirmed). How the
  demo shows north-star moment 2, the handoff, now that custodians keep station, is decided with the
  M7 demo scenarios.

Decided in M1d (details in the [M1 release note](releases/m1.md) and the M1d plan's ledger):
- ~~Seek ahead of simulated time misses 500 ms; snapshots are 1,114,015 bytes; the scrub misses
  100 ms~~ — fixed in M1d. A seek shows its snapshot at once and settles, and a look-ahead leaves
  snapshots past the horizon. Snapshots store teammates' coverage as patches (245,061 bytes at
  the end of Valley Watch). A seek to a simulated tick is judged at ≤ 500 ms with a preview
  ≤ 100 ms. Past the simulated ticks, a seek is bounded by simulation speed and shows its progress
  (OD2).
- ~~Axe contrast checks on the running app~~ — `@axe-core/playwright` 4.13.0 runs in the web suite
  (owner decision, 2026-09-27).
- ~~The M1d plan's four owner decisions~~ (2026-09-28):
  - engine state to screen is judged by the first visible change, which the probe measures as the
    first paint after the frame arrives, and "shown whole" is reported (OD1);
  - seek is judged on simulated ticks, and the look-ahead's cover time is reported (OD2);
  - probe results keep the model, CPU and GPU, the browser and the build commit, not the full user
    agent (OD3);
  - the snapshot budget is 64 MiB, with the phone claim scoped to browsers that report their memory
    (OD4).

  The results are committed in `docs/perf/m1/`.
- ~~The M1 close-out~~ (2026-09-28 and 2026-09-29):
  - OD5: laptop and phone skipped for M1;
  - OD6: no showing before M7, with the north star above;
  - OD7: M2 is demo-first;
  - OD8: a reference-level professional C2 is the main objective, and cinematic work is optional, at
    the very end;
  - OD9 and OD13: M1.5 C2 Frame comes before M2, and its design is approved;
  - OD10: the banner reads `UNCLASSIFIED // EXERCISE — SIMULATED DATA`;
  - OD11: the font is IBM Plex Sans and Mono, self-hosted, in M1.5;
  - OD12: a greyscale NAIP imagery layer, with Relief as the default.
- ~~A bundled font~~ — IBM Plex, in M1.5 (OD11), replacing "decided at M7".
- ~~Terrain tile for M0~~ — decided: `valley-of-fire` (Valley of Fire, NV).
- ~~GitHub repository creation and CI activation~~ — decided: private repository `kaseLunt/skein`;
  CI green on PR #1.
- ~~M1b owner decisions~~ — decided at the M1b plan review (2026-09-25):
  - Custody counts a vehicle only while an operator track holds it with a contributing measurement at
    most 5 s old: freshness plus accuracy against truth, never the track's own covariance.
  - The Valley Watch custody threshold is 0.80 (the plan's baseline: mean of seeds 1–20 minus two
    standard errors, rounded down).
  - Drone flight values stay as planned, sourced from Blue UAS-cleared aircraft only (Skydio X10D,
    Parrot ANAFI USA).
  - Ridge Handoff is judged by continuous custodian view on the 150 m ridge; the handoff count and a
    350 m tall-ridge diagnostic are reported, not gated.
- ~~M1c owner decisions~~ — the controller's recommendations, confirmed by the owner on 2026-09-26:
  - The Valley Watch custody threshold stays 0.80 (the shipped code's 20-seed baseline would give
    0.81 by the same formula; M1c leaves the mean unchanged).
  - Decision records carry the unpruned alternatives, computed in every allocation round, at the
    native tick cost the M1c release note measures.
  - No bundled font in M1c.
  - M1c ships with the scrub response over its 100 ms budget; M1d fixes it.
  - `@react-three/drei` is removed (no code used it).
  - High priority against identity divergence: the identity design stays in M2, with the radio mesh.
    M1c's mitigation is that the failure is not silent: the track panel shows `custodians N of M` in
    amber when a track has fewer custodians than slots.
  - Plan departure 5 (drone activity and custody links from drone state under the Picture lens): M2
    makes activity station knowledge, an engine change.
  - Mission-area outlines stay prominent (3:1 or more against the lit terrain, no fill) in M1c; M1d
    revisits them together with the area fill (moved to M7 when M1d was slimmed, 2026-09-27).
- ~~Identity collisions (the M1b named limit)~~ — M2, with the radio mesh and relays (controller
  ruling, 2026-09-26).
- ~~Transit-aware positioning for tall ridges (the M1b named limit)~~ — M5 or later (controller
  ruling, 2026-09-26).
- ~~Removing a watch area (final review of M1c)~~ — a named limit in M1c, moved from M1d to M3 when
  the owner slimmed M1d (2026-09-27): removal needs a way to select an area and a new input; until
  then, seeking back and branching is the only way.

## Done: M2a's UI part (2026-10-13)

*Closed on `m2a-ui`; what it built, measured and left is in the
[M2a UI release note](releases/m2a-ui.md). Next, M2b Jamming (M2 spec §14, "Slice order"). The plan's
goal, as written:*

**Goal** ([M2 spec](specs/2026-09-28-m2-contested-design.md) §14, M2a Radio). The radio engine's
story on screen, built into the slots the M1.5 frame reserved (M1.5 design §6): drones falling silent
and ageing, and the mesh's state, read in the frame M1.5 closed. It works in the main checkout after
M1.5d's merge and merges `main` once (R3). Before it, right after the merge, a small CI-only PR adds the fifth
web runner, rebalances the `@heavy` tests and measures itself on its own PR (owner decision, 2026-10-11).

What it builds (the M2 spec's "UI, after M1.5c", and the decisions since):
- silent drones in the slot map (the no-contact badge, the ramp, `last 0:42`), the Drones list's
  *Out of contact* group and the card's "as last heard" banner; a drone never heard as a `NO REPORT`
  row (OD28);
- `Mesh` in the status strip, its compact and icon-only forms measured against the strip's crowding
  rule (M1.5 design §3.2; OD42 decided its strip task);
- the group outlines; the Comms layer in Truth; Truth's unheard drones as ghosts (OD27); cut links at
  the selected drone (OD29);
- activity, custody links and "n inside" from heartbeats, retiring M1c's departure 5; under View as,
  the area labels' figure moves with "n inside" (OD43);
- the poison tests and the silence alert;
- its engine front, fleet groups and Far Valleys, with D2's mast headline (OD18, OD38);
- the five-second test's trouble scene moves to Cut Off at the cut (OD26), and a cold visitor runs on
  it at the close (OD30).

M1.5 itself is summarized in its milestone row and its [release notes](releases/m1-5d.md).

## Then: M2 Contested

*The M2 spec's §14, "Slice order, demo-first" (OD7, OD14), now gives the order: M2a Radio, M2b
Jamming, M2c Heal, M2d Identity and why decentralized, and M2e Relay chains, each with an engine part
and a UI part. M2a's engine part landed on 2026-09-30.*

Its spec is [the M2 design](specs/2026-09-28-m2-contested-design.md), with sub-milestones M2a Radio,
M2b Jamming, M2c Heal, M2d Identity and why decentralized, and M2e Relay chains. The plan follows these owner decisions:
- **Demo-first** (OD7): the visible contested story comes first.
  - Terrain-blocked links, drones going silent and ageing, and the Mesh readout.
  - A live jammer, the climb to relay, and intent landing when the mesh heals.
- **The chain planner last:** the multi-hop relay-chain planner (D8's heavy part) is the last
  slice, decided when it is reached.
- **A central-controller-with-fallback comparison arm** joins M2's measurements (about two more
  tasks). The spec's sub-milestone breakdown and evidence arms are amended when the M2a plan is
  written.
- **Its UI builds into the M1.5 frame** (OD9), in the slots design §6 reserves.
- **Custody churn first.** Before the M2 plan's evidence section, the `autonomy-reviewer`
  investigates custody churn with a churn metric (cold visitor #4, M1). T15.0 changed hands five
  times in 51 s, and the cause may be a real hysteresis gap.
- **The laptop and phone probe rows** (OD5) are asked again here.
- **The five-second test's "where"** (M1.5's criterion 2, not met): three visitors each missed one,
  the last reading the swarm from its search groups and skipping an area held by custody pairs. The
  coverage layer brings an emphasis on where the swarm works, and M2's review settles what the
  five-second key's "where" counts.

M3-lite stays after M2 (the reorder was withdrawn, 2026-09-28).

## Carried items, by milestone

Every item carried from M1a–M1d, with where it goes. "C" numbers are the M1c cold-visitor
baseline, and "#" numbers the M1 visit (the [M1 release note](releases/m1.md)). "Audit" is the M1
readability audit.

| Goes to | Items |
|---|---|
| **Done in M1d** | Look-ahead snapshots, thinned; the scrub's preview; smaller snapshots; engine state to screen, LCP, CLS and time to interactive measured; axe on the running app; the cold-visitor run and the readability re-audit; the M1 release and study notes. Worker memory: 121 snapshots take 27,300,109 bytes, against up to 133,681,800 at M1c. C1, C5, C6, C7, C14, C15; #3, #5, #8, #9, #10 (the refusal wording, and the draw tool's end-of-run check while an outline is open), #11, #12, #13. Audit D1–D5, D3b and D4b: all nine rules pass (the Truth ghost in 3D is now captured and audited; the dimmed ghost name's 4.17:1 and the contour-under-words 4.2:1 limits are closed). The final review's fixes: a drawn area starts at P1, weight 2, as at M1c (I-1); the view's horizon is the worker's (M-1); the probe records its cover wait (M-5); the seek status and the WHY list's choice reach assistive technology (M-8) |
| **Done in M1.5** | Each closed in a slice, as its release note records ([M1.5a](releases/m1-5a.md), [M1.5b](releases/m1-5b.md), [M1.5c](releases/m1-5c.md), [M1.5d](releases/m1-5d.md#carried)), but three that moved: "T12.28 unheld" reading as T13.6's label in 3D, to M7's 3D label placement; the end-of-run summary, to M3; the coverage layer itself (#1), to M2, its slot placed. The font: IBM Plex (OD11). The playback state at the end of the run, `RUN COMPLETE` (C13, #10's ▶; F9); M3 keeps the end-of-run summary. The branch notice as chrome: the notice line. The track-ID story, with station track numbers (C2, #2; moved from M7). A legend: the Layers panel (C11). Event jumps that pause, select and pulse what they name (#7; moved from M3 or M7). The empty left fifth and the map not full-bleed (#14). Labels outside the tile frame (audit D6, #14, C9 in part). Truth-lens salience: ghosts under tracks, faint V-labels, the untracked vehicle least salient, and the Truth ghosts above the line layers (#6, audit; M2 then reworks the Truth lens). The probe's pill as chrome. The control accent redefined in the design language (D2). The re-audit's watch items: V1's truth name over T37.5's yellow leader at 4.47:1 rendered; the compass over half of D41's symbol (chrome layout); the strip's hover tip over the bottom 7 px of the Next-event button (the timeline); "T12.28 unheld" reading as T13.6's label in one 3D scene (with M7's label placement). `F` framing and fly-to. Global shortcuts that still work while the keys dialog is open (the keys, design §5). The strip's first hover tip reaching under the event buttons. A slot for M2's coverage layer (#1) |
| **After M1.5d's merge** | A small CI-only PR: the fifth web runner, the `@heavy` tests rebalanced, measured on its own PR (owner decision, 2026-10-11; the [M1.5d release note](releases/m1-5d.md#ci)) |
| **M2** | Identity collisions, with high priority resolved across identities, the one-round lag after a station rename, and the custody-link residual. ~~The Picture lens's drone activity from what the station received (departure 5)~~: done in M2a's UI part, with the custody links and alerts from the station's heartbeats ([M2a UI release note](releases/m2a-ui.md)). Intent under loss: a rebroadcast or version gossip, and the drones' acknowledgement of each version. An enforced fixture guard as the message types grow. **A search coverage and staleness layer, "where the swarm is blind"** (#1). It also settles M1c's open question, a station coverage tint in the Picture lens: the station merges coverage with M2's anti-entropy (controller ruling, 2026-09-29). ~~**Custody churn**~~ (#4): closed in M2a. Custodians hovered while their vehicles drove away, and their bids decayed through the switching band; keep-station cut transfers by 69.6 % and flips from 268 to 36 on Valley Watch's 20 seeds ([M2a engine release note](releases/m2a-radio-engine.md)). The patch encoding under divergent grids: M2's partitions let teammates' grids differ, and snapshots grow towards whole grids. The laptop and phone probe rows (OD5). From M1.5d: the five-second test's open "where" (M1.5's criterion 2, not met), an emphasis on where the swarm works, custody holders as well as searchers, with the coverage layer, and for M2's review, what the five-second key's "where" counts; "n inside" under View as from heartbeats, and the area labels' figure with it (the M2a UI part): carried as built (U15, the controller's ruling), from heartbeats in Picture and Truth, the viewed drone alone under View as (OD43), since a drone keeps no record of the heartbeats it hears; ~~the Mesh's widths in `stripLayout`~~: done, measured from the built readout (M2a Task 8; M1.5 design §3.2); the Alerts panel's own group for cleared and ended entries; merge marks on the timeline and an ID-switch marker in Truth (the M2 series, with identity); the single-tick custody dips behind `1 OF 2` and the untracked ghost's flapping, and custody churn such as five custody events for one track in a second (M2d); the held watch area that blinks under View as at each landing, with intent under loss (owner decision, 2026-10-11). From M2a's UI part: to M2b, the Comms and Exercise timeline lanes, the watch on the timeline's mark buttons over long contested runs, station-known links and the far-tier link filter both lenses share, and the lens bar's words saying its comms counts are the links drawn only at a selection (`COMMS · at a selection: 316 weak · 533 cut`; the close-out's design review); to M2c, guards from heartbeats (a heartbeat guard flag) and WHY's "not yet received" note under intent loss, and two watch items: outlines for two groups out at once (no seed-1 run has more than one) and a ghost's error line beside a solid one-way link (every one-way row seen so far is weak); and the strip's message rate, which counts what the drones send (`Sim::drone_messages_sent`), so silent drones' sends too, in every lens: a rate of what the station receives, or the figure moved out of Picture (the final review's F-7); and ISA-18.2's designed suppression, a silent group's alarm suppressing its members' consequential per-track entries, which could bring Cut Off back under the alert gate (counted with its silence rows it reads 2.458 per 10 min, past the 2.0 line, so by the owner's ruling of 2026-10-15 it is reported, not gated, a contested world; the [M2a UI release note](releases/m2a-ui.md#honest-limits)); to M2c or M2d, a stable silent-group id (group lineage) in the engine and the frame contract, which the silence alert's keys need; to M2d, the display-event checker (the custody takes' timing it was to check is the station's since M2a Task 15), and a trail-sample match for a track re-estimated between heartbeats (D48 and T010, Valley Watch seed 1); with crossings and identity, whether OD39's full association, which pairs a track only with its nearest vehicle, should admit a close vehicle where two pass (Crossing seed 1: 78 vehicle-ticks left unpaired, 0.33 %; the [M2a UI release note](releases/m2a-ui.md#od39-nees-and-position-error-over-the-full-association)) |
| **M3** | Hardening the worker's start against a seek arriving mid-load, before in-app restart or share-link load (final review, M1d). Removing a watch area (selecting an area, and a new input the station applies). A per-track NIS history. Validating a snapshot's pending inputs when it is loaded, before share links load sessions. The HUD's figures while a seek settles: they show the drawn frame while the clock shows the target (audit). The held figure's tooltip (C8, or M7). The end-of-run summary (C13). The draw popover over the outline being drawn. "Why?" discoverable only by clicking a drone, and a first screen that reads empty (OD6; M3's guided opening, then M7). From M1.5d: the 10 s countdown on a far seek (OD41); coordinate entry in the draw tool |
| **M4** | The drone query's position from the drone's own navigation state; per-class symbols. From M2a's UI part, measured with the engine's 200-drone fix: the RADIO_LINK frame layer's bytes at scale (402 KB a frame at 200 drones, 2.5 MB at 500), and the Drones list's render at 200 rows (`Row` is not memoized and has an inline pointer handler) |
| **M5** | Transit-aware positioning for tall ridges (or later). The evaluator's in-area weighting for operator areas. Whether a weight-1 area should wait four minutes before a searcher picks it (C4's tuning question; the M1 release note) |
| **M7** | Gating the test hooks (`window.__skein*`) out of production builds. The public URL and hosting. The README with a GIF and one architecture diagram, and a `docs/plans` index. The "About the model" panel. The spec §1 rewording (OD6). Mission-area prominence with the area fill. Badge hysteresis (world-anchored buckets), and the drones left unlabelled at the middle tier. Label placement: zone labels that come and go, and the area leader ending at an empty centroid (C3, C9, C12). Label obstacles: stalk feet, and boxes that are rectangles round rounded frames. The five-second scene's overlapping `T12.26` and `T12.28` symbols, which the M1 visitor guessed at "if forced". 3D framing, terrain collision, a focus behind a ridge, and the jump at the clamp limits (C10). The timeline thumb's alignment in browsers other than Chromium. Imagery tuning, motion, per-entity history (TR7). North-star moment 2's demo treatment ("hand off when you must", for example a keep-out area), OD20. From M1.5d: the imagery's tuning (the hillshade blend, anisotropy, a brightness control, OD41) and the drape's tone, with the two hard-edged dark patches the closing re-audit saw in the hillshade at close zoom; the context ring's build split; the 3D seam and the visitors' 3D questions; a lighter friendly blue; an opt-in sound for the red level; the grid in 3D, and its order on dark ground; a measured 13 px label trial against MIL-STD-1472H's angles. From M2a's UI part, the close-out design review's polish, ranked: a stacking rule for coincident symbols, a heard drone drawn under a silent holder (D7 under D38, in every contested world); the group label's plate given a mark of its own (a 2 px rule in the outline's ink), so it binds to the beads rather than reading as its anchor member's second label, and its leader ending at the member's cell edge; the out-of-contact bead's ring beside the selection ring, changed only if visitors misread the two; one badge for a knot of overlapping members, or the badges stepped by a fixed fan (Far Valleys before the raise); the one-way chevron's size (8–10 px arms with a dark halo) and the fan's dashes starting clear of the selected symbol; a brief pulse at the mast's raise (spec §9 rule 8); and a minimum gap in the stage chrome, below 1,095 px, where the lens bar's words should compact rather than meet Map · 3D |
| **M9 (optional)** | Airframe models at the near tier, lighting and atmosphere (from M1c's M7 list; OD8) |
| **Not scheduled** | Identity swaps between close vehicles (JPDA or MHT) and maneuvering NEES (IMM): upgrade triggers, spec §6.10. `skein run --ticks` past a scenario's duration, a debug affordance nothing committed uses. For the owner's inventory, from M2a's UI part: M1's error lines measure 2.59:1 on lit terrain, under M1.5 design §4.1's 3:1 for non-text marks (the design batch's probe). From M2a's UI part, later work: screen-space outlines, the out-of-contact disc union run in screen pixels over the projected marks, exact in every mode, which would bring the outlines back to 3D and the tilted map (M2a draws them only on the top-down tactical map). |

**Owner gates:** the M1.5 plan's taste choices were confirmed with its design (OD13). The first
public URL is decided at M7.
