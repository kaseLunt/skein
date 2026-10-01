# M2a Radio, engine part — release note

M2a's engine part is done on branch `m2a-engine`: keep-station custody, the radio channel, scripted
partitions and the station's knowledge of whom it hears. Its UI part follows M1.5c (M2 spec §14,
*Slice order, demo-first*; OD14). On the web side it changes one smoke test's scene ticks, and at
the merge with `main` it re-pins the opt-in scenes that assumed M1's custody (OD26). **Every gate
passes.** This page is the summary; the evidence follows it.

## Summary

**Links follow the terrain. On Cut Off a scripted cut splits the mesh: the station marks the cut
group silent within 4.9 s and hears it again within 0.9 s of the heal, on all 20 seeds** (gated in
CI). Those two figures are set by the heartbeat schedule (1 Hz phases and the 5 s contact rule), so
they are the same on every seed; what the 20 seeds test is that nothing leaks across the cut and
nothing else falls silent. The UI part will draw it: silent drones dead-reckoned for 5 s and then
held, with the no-contact badge; `Mesh 35/50` and the groups out; and in Far Valleys the mast
bringing a shadowed group back.

| What | Result | Source |
|---|---|---|
| Cut Off: silent after the cut starts; heard after the heal; other silence | 4.9 s; 0.9 s; at most 0.9 s, on all 20 seeds, fixed by the heartbeat schedule | [`check-contact.json`](../perf/m2a/check-contact.json) |
| Custody inside the cut, (300, 420] s, 20 seeds | 0.726 with the cut, 0.751 ideal: paired −0.0244 (SE 0.0081), 12 of 20 seeds lower | [`arms.json`](../perf/m2a/arms.json) |
| Keep-station (OD17a), Valley Watch, 20 seeds | Transfers 3,921 → 1,193 (−69.6 %); flips 268 → 36; custody 0.8284 → 0.8330 | [`keep-station.json`](../perf/m2a/keep-station.json) |
| Ridge Handoff (gate ≥ 95 %); tall ridge, 1,000 seeds | 100 of 100 in view; 953 → 999 | [`keep-station.json`](../perf/m2a/keep-station.json) |
| The station's direct reach, 2 m → 90 m mast (D2) | 54.0 % → 90.8 % at 250 m AGL; 50.0 % → 82.2 % at 150 m | [`bench-links.json`](../perf/m2a/bench-links.json) |
| The model's lock (§3.5, ≤ 0.4 ms a tick in Node's WASM) | 0.4023 ms at a 1 s refresh: missed by 0.6 %. Lever 1: a 2 s refresh, 0.2012 ms | [`bench-links-wasm.json`](../perf/m2a/bench-links-wasm.json), [runs](../perf/m2a/bench-links-runs.json) |
| WASM tick, Valley Watch (radio) (gate ≤ 3 ms) | 1.544 ms [1.544–1.557], 51 % of the budget | [`wasm-tick.json`](../perf/m2a/wasm-tick.json) |
| The ideal channel | Valley Watch's 20-seed custody byte-identical to Task 2's baseline; ideal figures byte-equal across every layout change | `same-custody.mjs`, `unchanged.mjs` |
| Parity; tests | 8 of 8, Cut Off resuming inside its cut; 420 Rust tests; web 441 unit tests and 34 of 34 smoke. Merged with `main`: 534 and 57 of 57; `@capture` 27 of 27, `@readability` 4 of 4 | [Gates](#gates) |
| Reviews | `autonomy-reviewer` on every task; Task 2's was a gate. The Codex cross-model review found one Important issue, fixed | [Reviews](#reviews) |

**The limits that matter most:** Cut Off cannot show the mast relaying (moment 4), which needs Far
Valleys and M2c; inside the cut the custody cost is about 3 standard errors on average, and 8 of 20
seeds keep more; 200 drones or more miss the 3 ms tick. And since custodians now follow their
vehicles, Ridge Handoff almost never hands off: "hand off when you must", with moment 2's demo left
to M7 (OD17a, OD20). Unheld tracks became rare too, so at the five-second test's ticks no track is
unheld: the owner moved its "which one is in trouble" to the contested world (OD26).
[Honest limits](#honest-limits) lists the rest, and [The merge](#the-merge) the steps the merge
takes.

Sections below: [Custody first](#custody-first-od17a) · [What landed](#what-landed) ·
[The model and its lock](#the-model-and-its-lock) · [Metrics](#metrics) ·
[The ideal channel](#the-ideal-channel) · [Reviews](#reviews) · [Gates](#gates) ·
[Honest limits](#honest-limits) · [Carried forward](#carried-forward) · [The merge](#the-merge).

## Custody first (OD17a)

**The churn metrics,** counted per operator track, the track a custody event names on the timeline
(never the winner's own slot identity, which differs between nodes), and following the operator
picture's renames ([`evaluator.rs`](../../crates/skein-engine/src/evaluator.rs), `Churn`):
- a **transfer** is a custody win that displaces a holder; a same-tick double win counts twice;
- a **flip** reverses a transfer within 30 s; a **chain** is three or more alternating transfers;
- **rapid**, within 60 s of the track's previous transfer; **sub-second**, within 1 s but not the
  same tick; **same tick**; and transfers per held vehicle-minute.

**Before and after keep-station**, from [`keep-station.json`](../perf/m2a/keep-station.json). The
before side is M1's behaviour, re-measured with churn following renames
([`churn-m1.json`](../perf/m2a/churn-m1.json), provenance in
[`churn-m1.md`](../perf/m2a/churn-m1.md)); the after side is the gate's output,
[`custody-keep.json`](../perf/m2a/custody-keep.json).

| Measure | Before | After |
|---|---|---|
| Valley Watch, seeds 1–20: transfers; per held vehicle-minute | 3,921; 0.986 | 1,193; 0.298 |
| Flips; chains; rapid; sub-second; same tick | 268; 44; 2,370; 298; 176 | 36; 7; 675; 234; 146 |
| Custody, mean of 20 seeds | 0.828374652777778 | 0.8329614583333333 |
| Ridge Handoff, 100 seeds: in view; handoffs counted | 100; 49 | 100; 0 |
| Ridge Handoff, 1,000 seeds: in view; handoffs counted | 1,000; 504 | 1,000; 2 |
| Tall ridge (350 m), 100 seeds: in view; missed ticks | 97; 140 | 100; 0 |
| Tall ridge, 1,000 seeds: in view; handoffs counted; missed ticks | 953; 282; 3,698 | 999; 3; 87 |

Same-tick and sub-second transfers barely moved (176 → 146, 298 → 234). They come from round timing,
not drift: drones that share a phase win one slot in the same tick, and cascades happen within a
second (the investigation's §2). Same-tick double wins are now about 12 % of transfers, counted twice
and reported apart (the plan's R2). They go with M2d's custody and identity work, beside duplicate
custody.

**Why custodians churned.** They hovered. The planner offered "stay here" at travel 1.0 and every
other point at about 0.5–0.6, so 93.9 % of custodian rounds stayed put while the vehicle drove away.
The custodian's bid decayed until a drone flying the same way cleared the 1.155 band (10 %
hysteresis × 5 % continuity), then hovered in its turn
([the investigation](../perf/m2a/custody-churn-investigation.md), §2). Keep-station gives every
bidder a zero-travel candidate: its offset from the vehicle, carried forward by the forecast's
mid-horizon displacement (`a_custodian_keeps_station_with_a_vehicle_driving_away`). It flies there at
`max_speed`; speed matching was not measured, so it was left for later (CD-M2a-1).

**"Hand off when you must, not whenever you can."** A custodian that can follow its vehicle over
the ridge now does, and Ridge Handoff's in-view gate still holds, 100 of 100. The check counts a
crossing in which more than one drone held a slot. After keep-station it counts 2 of 1,000, and both
are duplicate custody (a second drone briefly holding a duplicate of the track, M1b §6), so genuine
handoffs there are 0. The same check produced M1's 504, which may include duplicates too; they were
never separated. The anticipatory handover still runs end to end: on Crossing seed 6, D2 outbids D1
at tick 1229, D1 predicts losing sight 14 s ahead, and it hands over at tick 1234
(`a_custodian_about_to_lose_sight_hands_over_before_it_does`). The CLI's `handoffs >= 3` assertion
became a printed report (CD-M2a-2). The demo treatment of north-star moment 2 is decided with M7's
scenarios (OD20).

**Why not stickier bids** (the investigation's §5, paired over 1,000 tall-ridge seeds). Raising
hysteresis to 0.25, continuity to 0.20, conditional continuity, and a 30 s take-back cooldown each
cut flips by 64–95 %. Each also cost the tall ridge's early handoff: seeds newly failing against
newly passing were 46/16, 47/17, 43/14 and 19/8 (sign test p = 0.0002, 0.0002, 0.0002, 0.05).
Churn and the early handoff were one mechanism, a small range advantage winning through a low
margin; keep-station removes the drift instead.

## What landed
- **Churn and keep-station** (Tasks 1, 1b, 2): churn per operator track, following renames;
  keep-station in the planner, gated by the `autonomy-reviewer`.
- **The model** (Tasks 3, 4, 4b): `skein-model::radio`, the link budget of §3.2; `skein bench-links`,
  native and WASM; the lock.
- **Messages and heartbeats** (Tasks 5, 6): `(from, seq)` on every message and inboxes sorted by
  `(sent_tick, from, seq)`; heartbeats carry `activity`, `held` and `heard_station`; the station
  heartbeats at 1 Hz (D4).
- **The channel** (Tasks 7–9): the scenario's `channel`, `radio`, `mast` and `link_cuts`; the link
  cache with its stagger, cull, hysteresis, cuts and components; `RadioChannel`, delivering to the
  sender's component down best-SINR trees with packet error.
- **The station's contact knowledge** (Task 10): heard and silent by the 5 s rule; silent drones in
  display groups by the links the model predicts between their last reports.
- **The evaluator** (Task 11): mesh contact, picture age (Age of Information) and custody per 10 s.
- **The UI part's contract** (Task 12): the CONTACT, RADIO_LINK (Truth only) and MESH frame layers;
  the station's card for a drone; FLEET dead-reckons for 5 s, then holds.
- **Scenarios and arms** (Task 13): `valley-watch-radio.json` and `cut-off.json`; the arm flags
  `--channel`, `--mast` and `--cuts`; two parity cases.
- **The contact gate** (Task 14): `skein check-contact`, in CI.
- **Evidence and budgets** (Task 15): `skein custody-series` and its SVG; `arms.json`; `skein bench
  --warm-up`; the timed budgets.

## The model and its lock
Free space over the slant distance plus one dominant knife-edge with earth bulge, on a 10 m
nearest-sample profile of the public terrain (§3.2; the [study note](../study/m2a-radio.md) §3
derives it). `skein bench-links` times it on Valley Watch at tick 3000: 51 nodes, 1,275 pairs, the
median of five guarded runs each ([runs](../perf/m2a/bench-links-runs.json)).
- **Rule 1** (§3.5): the 10 m profile at a 1 s refresh costs 0.4023 ms a tick in Node's WASM
  [0.385–0.420], against 0.4. It missed by 0.6 %. The rule was applied strictly; it was a marginal
  call.
- **Lever 1** holds: a 2 s refresh, a stagger of 20, 0.2012 ms a tick. A link lags its geometry by
  at most 2 s. Levers 2 and 3 were not needed; lever 3 is inert on Valley Watch anyway (0 culled
  pairs).
- **Per pair**, native and WASM: the model 1.93 and 3.16 µs; binary line of sight on M0's half-cell
  march 5.05 and 5.69 µs; the knife-edge on that march 6.63 and 7.83 µs. Line of sight costs 2.6×
  the model natively, so D16's "costs the same" holds only on the same march.

## Metrics
Every figure is copied from the committed file named.

| Measure | Figure | File |
|---|---|---|
| Direct station reach at 250 m AGL, 2 m → 90 m antenna (D2) | 54.0 % → 90.8 % | [`bench-links.json`](../perf/m2a/bench-links.json) |
| Same, 150 m AGL | 50.0 % → 82.2 % | same |
| Drone pairs within 8 km with line of sight, 250 / 150 / 60 m AGL | 98.80 / 86.31 / 45.35 % | same |
| Line of sight and the knife-edge disagree, same altitudes | 0.21 / 0.77 / 1.44 % | same |
| Valley Watch (radio), seed 1, mast up / off: custody; mesh contact | 0.8797 / 0.8797; 0.99954 / 0.99954 | [`arms.json`](../perf/m2a/arms.json) |
| Same: heartbeat age mean, p95, max; track age p95 | 0.550 / 0.553 s, 1 s, 4 s; 0.5 s | same |
| Same: most hops; receptions lost to packet error; unreachable | 2; 129,406 / 130,343; 0 | same |
| Cut Off, seeds 1–20: `check-contact`, the worst rows | silent 4.9 s after the cut; heard 0.9 s after the heal; other silence 6.0 drone-s, longest 0.9 s; 2 hops | [`check-contact.json`](../perf/m2a/check-contact.json) |
| Cut Off, 20 seeds, in the cut (300, 420] s: custody ideal / radio, no cut / with the cut | 0.751 / 0.749 / 0.726 | [`arms.json`](../perf/m2a/arms.json) |
| Same, paired: with the cut − ideal; with the cut − no cut | −0.0244 (SE 0.0081); −0.0229 (SE 0.0080); 12 lower, 8 higher | same |
| Same: worst 10 s bin; each seed's lowest bin | 0.493 (seed 13, (320, 330] s); 0.493–0.912 | same |
| Cut Off, over the whole 720 s run: custody ideal / no cut / with the cut | 0.7292 / 0.7291 / 0.7240; paired −0.0052 (SE 0.0014) | same |
| Same: transfers; flips; chains, ideal / no cut / with the cut | 877 / 862 / 1,092; 28 / 26 / 26; 4 / 5 / 4 | same |
| Cut Off, seed 1, with the cut: mesh contact; heartbeat age p95 (mast up / off), max | 0.9509; 1.4 / 1.9 s, with 2.5 % of drone-seconds at 60 s or more (9,165 of 360,000); 121 s | same |
| WASM tick, mean, median of 5: Valley Watch (radio) / Cut Off / Valley Watch | 1.544 / 1.513 / 1.314 ms | [`wasm-tick.json`](../perf/m2a/wasm-tick.json) |
| The radio's WASM cost a tick (Valley Watch (radio) − Valley Watch) | 0.230 ms, against §12's native estimate 0.2–0.35 | same |
| Snapshot at the run's end, same scenarios | 292,035 / 285,266 / 248,353 B | same |
| Scale probe, native, launch → steady: 50 / 200 / 500 drones | 1.330 → 1.275; 6.10 → 8.94; 25.6 → 47.8 ms | [`bench.json`](../perf/m2a/bench.json) |

**Custody over time on Cut Off, seed 1,** ideal against radio with the cut shaded:

![Custody per 10 s on Cut Off, seed 1](../metrics/cut-off-custody.svg)

Custody falls from 0.917 in the 10 s before the cut to 0.774 at (310, 320] s, and stays at or below
0.833 until 30 s before the heal. Recovery starts before the heal (0.858, 0.906, 0.913 over
(390, 420] s), and custody is 0.983 in the first 10 s after it.

**Reading the headline honestly.** Inside the cut, custody costs about 3 standard errors on average,
but not on every seed: 8 of 20 keep more custody with the cut than without. Over the whole run the
cost is −0.0052, about 4.7× smaller than in the window rather than the 6× that 120 s of 720 would
give: about a fifth of it (−0.0011) falls outside the window. The cut and uncut arms are identical
until the cut starts, so that part most likely follows the heal. Cut Off shows the mesh splitting,
the cut-off drones carrying on, and the mesh healing (moments 3 and 5). It cannot show the mast
relaying (moment 4): a scripted cut downs every link crossing it, whatever the antenna
([`links.rs`](../../crates/skein-engine/src/links.rs), `relink`). Moment 4 needs Far Valleys (the mast,
OD18) and M2c's relay climb on a jammer partition.

**The mast** changes neither custody nor mesh contact on Valley Watch (radio) or Cut Off. The
50-drone mesh relays everyone in at most 2 hops, so the mast only reshapes routes (Cut Off's
heartbeat p95, 1.4 s up and 1.9 s off). Its value is the reach above, the model's own figure.

**Definitions.** Mesh contact is drone-ticks the station hears by its 5 s rule over all drone-ticks,
a never-heard drone counting as not heard. An ideal run reads 0.9995 on Valley Watch, not 1: the
unheard share is the first second, before each drone's first heartbeat lands. Picture age is the
Age of Information of operator tracks and heartbeats; a p95 past the 60 s cap prints as "≥ 60 s"
with the share of samples there. `check-contact`'s `other_silent_s` is silence no active cut explains,
after a 6 s warm-up: a different quantity from 1 − mesh contact. Its 6.0 drone-s on every Cut Off
seed is the fixed tail after the heal: until each of the 15 cut drones next heartbeats, their phases
add up to 60 drone-ticks.

## The ideal channel
- Tasks 1, 2, 5, 6, 10 and 11 changed the state's layout or behaviour. Each regenerated
  `docs/metrics/` and ran `tools/metrics/unchanged.mjs`: every figure the task did not name stayed
  byte-equal.
- Valley Watch's 20-seed custody (`.mean` and every seed's `custody_fraction`) was identical to Task
  2's baseline after Tasks 5, 6, 10 and 11 (`tools/metrics/same-custody.mjs`). At this close-out
  the `check-custody` output is byte-identical to [`custody-keep.json`](../perf/m2a/custody-keep.json).
- The arms are exact transforms: Cut Off with `--channel ideal` has Valley Watch's digest at tick
  7200, and with `--cuts off` Valley Watch (radio)'s (Task 13's review).

## Reviews
- **`autonomy-reviewer`**, a fresh instance per task on its commit range:
  - Task 1: needs fixes (the per-track key unpinned); fixed, re-review approved. Task 1b: approved.
  - **Task 2, the gate:** needs fixes. The in-time check was vacuous, and the baseline sat in
    git-ignored `target/`. Both were fixed (the Crossing seed 6 test; `custody-keep.json` committed)
    before Task 3 started. The reviewer reproduced the candidate exactly and the tall ridge byte for
    byte.
  - Task 3: tests only (a climbing ray); re-review approved, 11 of 11 mutants killed. Task 4: small
    fixes (stale spec figures, untested bench arms). Task 4b's timing had no review of its own.
  - Task 5: approved. Task 6: tests only. Task 7: approved, two small fixes. Task 8: one test-only
    finding. Task 9: tests only (the parent by SINR into the child; the world seed in the draws).
  - Task 10: small fixes (grouping by reports, not truth, unpinned). Task 11: small fixes (the p95
    past the cap).
  - **Task 12: three Important findings.** A silent drone's held track was re-matched each tick
    against the moving picture: by the reviewer's probe over seeds 1–6, 1,926 silent rows named a
    different vehicle's track. It now shows no track while silent
    (`a_silent_custodians_slot_shows_only_by_its_report`). The lens tests now vary the true links, and
    the footprint is drawn where the station draws the drone (D12). The re-review approved it, its
    probe finding 0 silent rows naming a track.
  - Task 13: approved. Its reviewer's own WASM runs of Cut Off, resumed at the cut's start, inside
    it, at the heal and off the stagger boundary, all matched native.
  - Task 14: approved. Task 15: small fixes: the bench timer unpinned, and the moment-3 headline
    was a whole-run figure; it is now the paired in-window one.
- **The Codex cross-model review** (OD16), on `68b7d7a..3edf67c` with gpt-6-astra (OD21). One
  Important finding: churn ignored operator-track renames, understating flips. Fixed as Task 1b and
  both baselines re-measured; the transfer headline did not change. A note that intent sent only on
  change can miss a cut-off drone is already M2c's anti-entropy. It reported nothing on the physics,
  the cache, the channel, determinism, the boundary or snapshots.
- **Dispositions.** Every Important finding was fixed: in its own task, and the Codex one as Task
  1b. Minor findings were fixed, accepted by the controller, or carried below.
- **R7, a ruling.** `StationView` gains `radio` now, and the station's antenna height only with its
  first user, M2e's relay planner, since nothing in M2a reads it. This departs from M2 spec §10's
  M2a row. The station's heartbeat reports its ground position, not its antenna's.

## Gates
On 2026-10-01, on the close-out's final code: the engine as at `3b55ea7`, since the close-out commits
change only documents, `ci.yml` and one smoke test.
- `cargo fmt --all -- --check` and `cargo clippy --workspace --all-targets -- -D warnings`: clean.
  `cargo test --workspace`: 420 passed, 2 ignored. `python tools/check_boundary.py`: `information
  boundary ok`.
- `bash tools/parity/parity.sh`: 8 `parity ok`. `bash tools/metrics/summaries.sh --check`: exit 0.
- `skein handoff --scenario scenarios/ridge-handoff.json --seeds 100`: 100 of 100.
- `skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80`: 0.8329614583333333,
  passed, byte-identical to `custody-keep.json`; `same-custody.mjs` agrees.
- `skein check-contact --scenario scenarios/cut-off.json --seeds 20`: passed, byte-identical to
  `check-contact.json`.
- `node tools/metrics/arms.mjs --check`: current. `node --test 'tools/metrics/*.test.mjs'`: 6 passed.
  (`node --test tools/metrics/`, a directory, fails to start on Node 22, so CI uses the glob.)
- **Web.** The application is unchanged since M1, and `skein web-fixtures` regenerates the committed
  contract fixtures byte for byte. `npm ci`, `npm run wasm`, `npm run lint` and `npm run typecheck`
  are clean; `npm test` gives 441 passed in 54 files; `npm run build` succeeds. `npm run smoke`
  (served on port 5291, since another checkout held 5190) gives 34 passed, axe and the probe
  included.
- **The one web change.** `smoke.spec.ts:620` checks that the reference scenes' labels never overlap
  and that an `unheld` and a `handover` alert each render with its label. Its scenes at ticks 4,200
  and 6,000 showed neither alert once custodians kept station. Keep-station is the only change on
  this branch that moved Valley Watch's behavioural figures (`unchanged.mjs` after every later
  layout change). A scan of seed 1 every 10 ticks, read from the app's own frame, found unheld tracks
  at only five ticks, each spell under 1 s ([`unheld-scan.json`](../perf/m2a/unheld-scan.json),
  [provenance](../perf/m2a/unheld-scan.md)). The test now uses tick 310 (D21 hands over from 259 to
  369) and tick 2,600 (T1.22 is unheld from 2,596 to 2,604, as long as any unheld spell lasts),
  beside 3,100. Its checks are unchanged.

**Merged with `main`** (`a64ffb2`, M1.5a; merge commit `86f91e2`, 2026-10-01). `main` changed no Rust
code and no dependency (outside `web/`, a context terrain tile and its tool), so the engine and its
figures are as above.
- Every Rust gate above, re-run on the merge: the same results, `custody-keep.json` and
  `check-contact.json` byte-identical, `arms.mjs --check` current, parity 8 of 8.
- **Web.** The fixtures regenerate byte for byte. `npm run lint` and `tsc` are clean; `npm test` gives
  534 passed in 64 files; `npm run build` succeeds. The smoke suite as CI runs it (on port 5297, with
  a scratch config, since another checkout held 5190): shard 1 of 2, 28 passed; shard 2, 27 passed;
  the `after` project, 2 passed. All 57 pass, M1.5a's tests included, with no change to the smoke
  suite beyond this branch's re-pin above.
- **The opt-in suites, re-pinned** (OD26):
  - `capture.spec.ts`: the unheld track's HUD and alert line at 2,600 (T1.22, `10/12 held · 1
    unheld · 1 untracked`), not 4,200, which now reads `12/12 held`;
  - `capture-m1d.spec.ts`: the hovering custodian is D18 at 03:48, holding T1.19 while its vehicle
    drives on (D37 now follows its own track, T1.13, which the NIS scene now inspects);
  - `capture-m1-5.spec.ts`: the T+05:10 scene checks what it shows, `11/12 held · 1 untracked`, every
    operator track held;
  - `readability.spec.ts`: the one-unheld scene is pinned at 2,600 (T1.22), not found by a scan from
    05:00. Rule 2's crop now skips drones under the stage furniture: at 11,000, 1366 × 630, zoomed 3×,
    the most isolated drone, D33, sat under the scale bar and measured 0 px.
  - `@capture`: 27 of 27. `@readability`: 4 of 4, the reference scenes on a second run, after the
    crop fix. Its 75 reference scenes: 0 overlaps, 0 pairs closer than 2 px, 0 hidden alerts, 0
    labels outside the visible stage or under its furniture, type 12 px or more, and 76 friendly px
    or more round the measured drone (floor 40). The one-unheld scene: 0 overlaps, least gap 5 px.
    The sweep, every 100 ticks: no hidden alert with the cover fallback, and 2 (at 300 and 7,200)
    without it.

## Honest limits
- **§3.6's simplifications:** no shadowing, and no fading beyond the packet-error ramp; one
  dominant knife-edge, not delta-Bullington or Deygout; min-hop routing with the best-SINR parent;
  multi-hop delivery inside one tick; no MAC and no capacity budget yet (M2b or M2e, §14); the mast
  switches height at once.
- **Scenario checks left loose** (Task 7's review): a cut or mast time past the run's end is
  accepted, and a `radio` section on an ideal scenario is inert.
- **Cut Off's scripted order pends until M2c.** It lives only in the parity input, so M2c's gate
  needs a committed input log.
- **The cut group is by id** (drones 36–50), not by place: the only choice stable across seeds until
  fleet groups. Pre-flight M8 asked the owner to confirm it; no confirmation is recorded.
- **Far Valleys and D2's headline are the UI part's** (OD18). No parity case raises the mast mid-run
  yet; that comes with Far Valleys.
- **Scale:** 200 drones or more miss the 3 ms tick, about 3× and 16× at steady state. The growth
  tracks the delivery trees, 511 thousand and 7.0 million link checks a tick. The remedy is known and
  routed to M4. A snapshot at 500 drones is 9.2–10.6 MB, so about 6 fit in the 64 MiB session budget.
- **State growth:** custody's 10 s bins grow with run length (at most 240 B at committed lengths).
- **CI grows** by about 4 minutes in the parity job, by this machine's runs: the parity script took
  383 s here (unguarded, with another checkout's Playwright running) against M1's 2 min 16.444 s on
  a quiet machine, and 394 s in the final review. The rust job grows by about 1 minute (est.).
  GitHub's runners are unmeasured; the first PR run will give the figure.
- **`bench-links` times the default radio,** not a scenario's `radio` section (native and WASM).
  That is right for Valley Watch, which has none, but a scenario that overrides the radio would be
  timed with the defaults.
- **The opt-in web suites** (`@capture`, `@readability`; not in CI) ran only at the merge with
  `main`, after re-pinning the scenes that assumed M1's custody ([Gates](#gates)). They are not
  re-run in CI, so the next change that moves custody can unpin them again unnoticed.
- **Unheld tracks are now rare and brief** on Valley Watch seed 1: at 5 of 1,200 sampled ticks, each
  spell under 1 s, and none at the five-second test's ticks, T+01:00 and T+05:10
  ([`unheld-scan.json`](../perf/m2a/unheld-scan.json), [provenance](../perf/m2a/unheld-scan.md)).
  So the attention mark is seldom on screen, and north-star moment 1's "which one is in trouble"
  reads "nothing flagged" at both reference ticks. The owner's call (OD26): M1.5 records "all held"
  there, and the trouble scene becomes Cut Off at its cut, with M2a's UI part.
- **The laptop and phone rows:** the owner's decision (OD5), not measured.

## Carried forward
- **To the M2a UI part:** Far Valleys (OD18) with a mid-run mast-raise parity case; fleet groups (D23);
  the strides and fixtures, pinning both `held_kind` code tables and the card's nested shape (13
  keys); never-heard drones (counted in N, with no row); custody links from CONTACT's held columns,
  only where contact is 0 (retiring departure 5, an M2a exit criterion); the HUD's `last 0:42` ageing
  from `reported_tick`; OD22's silent-drone styling; headed Chromium for the tick (D10).
- **To M2b:** the jammer probe, `Stream::RadioMeasure`, and RADIO_LINK's bridge flag.
- **To M2c:** intent under loss (re-broadcast or version gossip, the Codex note; §4.2); a committed
  Cut Off input log for its gate.
- **To M2d:** duplicate custody; the rename from an unseen identity; the display-event checker,
  failing 8 of 20 Crossing seeds at the base and 2 after keep-station; a per-track churn history.
- **To M4:** the delivery-tree optimisation (test the hop before the link, or adjacency lists once a
  tick) and skipping the regroup when nothing changed, with Task 15's numbers as the baseline.
- **To M7:** north-star moment 2's demo treatment, "hand off when you must", for example a keep-out
  area (OD20); CoT export (OD24).

## The merge

Whichever of M2a and M1.5b merges into `main` second carries these steps. If M2a goes first, its
merge touches only documents, and the code conflicts move to M1.5b's merge.

**M2a goes first (OD25).** `main` (`a64ffb2`, M1.5a) was merged into `m2a-engine` in one merge
commit, `86f91e2`, on 2026-10-01: items 2 (against `main`) to 6 are done, as [Gates](#gates)
records; parity re-ran, 8 of 8, and the roadmap's status line is updated. No code conflicted, so the
format stays at 6 and the metrics, `arms.json`, the fixtures and the study note's anchors are
unchanged. Items 1, 2 (against M1.5b) and 7 remain for M1.5b's merge of `main`, after its Task 6.

1. **One merge commit, not a rebase** (M2 spec §14). Both branches are at `SNAPSHOT_FORMAT` 6, so
   that commit:
   - re-bumps the format to 7, keeping M2a's constant-form refusal test;
   - regenerates `docs/metrics/` with `bash tools/metrics/summaries.sh`, then checks
     `node tools/metrics/unchanged.mjs OLD NEW --may-change final_digest`, with OLD the side that
     carries M2a's figures;
   - **regenerates `docs/perf/m2a/arms.json`** with `node tools/metrics/arms.mjs`. The file embeds six
     `final_digest`s, and M1.5b's layout change invalidates them, so the merge must show that only
     the digests moved. CI does not run `arms.mjs --check`, so nothing else would catch a stale file.
2. **Conflicts.**
   - Against `main` (`a64ffb2`), only `docs/roadmap.md` and the M2 spec conflict. `ci.yml`,
     `CLAUDE.md` and `smoke.spec.ts` merge cleanly.
   - Against M1.5b (`f1b5f96`), these conflict: `station.rs`, `frame.rs`, `sim.rs`, the WASM crate's
     `lib.rs`, the six `docs/metrics/*.json`, the roadmap and the M2 spec.
3. **The M2 spec conflict needs judgment** (§9's drone-contact row, and D15).
   - OD22, a constant friendly hue plus an amber no-contact badge, supersedes M1.5a's "amber by
     30 s" for silent drones.
   - The handover modifier follows M1.5a's slot map, unless M1.5c's standards rulings change it. That
     slot map makes handover the north-west role modifier, and dashed marks no symbol. It replaces
     this branch's "dashed stays handover".
4. **The five-second test (north-star moment 1): decided, OD26.** Under keep-station, Valley Watch
   has an unheld track at only 5 of 1,200 sampled ticks, and none at the five-second ticks, T+01:00
   (600) and T+05:10 (3,100) ([`unheld-scan.json`](../perf/m2a/unheld-scan.json)).
   - Main's five-second capture scenes (`capture-m1-5.spec.ts`, `a-five-seconds-*`) are pinned at
     tick 3,100, so the test's "which one is in trouble" will read "nothing flagged".
   - The owner's call: M1.5 records "all held" at both ticks, and M2a's UI part makes the trouble
     scene Cut Off at its cut, a silent group. The T+05:10 capture now checks what it shows: every
     operator track held, `11/12 held · 1 untracked`.
5. **Run the full web suite on the merge result**, the sharded smoke run included, before pushing.
   Main added about 1,380 smoke-test lines (M1.5a) that have never run against keep-station, and
   many of their scenes sit at tick 3,100.
6. **Then the opt-in suites**, `@capture` and `@readability`, fixing the three scenes that assume M1's
   custody:
   - `capture.spec.ts` at tick 4,200;
   - `readability.spec.ts`'s one-unheld scene, pinned at 2,600 (OD26), not the scan's 5,230;
   - `capture-m1d.spec.ts:113`, D37 hovering.
7. **Re-run parity.** Update the roadmap's status line, since "landed on `m2a-engine`" goes stale at
   the merge. Re-pin the study note's `sim.rs` and `station.rs` line anchors.
