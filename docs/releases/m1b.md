# M1b Search and Custody — release note

Internal increment of M1 Custody. Engine source: `d88b9cf`. Measured on Intel(R) Core(TM) Ultra 7 265KF
(20 cores), NVIDIA GeForce RTX 5070, 68,414,750,720 bytes RAM (~63.7 GiB) on 2026-09-25. The final
review's fixes after it (`c33dae0` to `87dc1df`) and the link-matching follow-up (`36840c7`) change
no parity digest or committed metric: the per-tick digests of all six parity cases and the committed
metrics are unchanged. They do change code: `7e8cb4a` changed decision-record labelling logic (a win
from a live holder is `Won`, not `LeaseExpired`) that no M1b run exercises, and the custody-link
matching feeds only the web app's frames, which are not digested.

## What works
- Drones fly like small ISR multirotors: 15 m/s cruise, 20 m/s maximum, 5 m/s² in any direction, no
  turn-rate limit, 6 / 4 m/s climb / descent, and every command inside the 120–400 m operating band.
  The values come from two Blue UAS-cleared aircraft, Skydio X10D and Parrot ANAFI USA (spec §5.3).
- Scenario files declare mission areas with priorities. Drones search them with a shared coverage
  grid (100 m cells, gossiped at 1 Hz, merged by maximum). Each searcher flies to the cell that best
  combines staleness, priority and distance, with a penalty near a teammate's announced goal.
- Every confirmed track yields custody slots (two in priority-2 areas). Drones allocate them with a
  consensus-based auction (CBBA, bundle length 1): bids combine priority, predicted visibility,
  travel and continuity; claims are gossiped, expire after 5 s unless refreshed, and a challenger
  must beat the holder by 10 %.
- A track that leaves every priority-2 area keeps one slot, not two. The drone holding or handing
  over the second slot releases it at its next allocation round and returns to search, with the
  decision-record reason `Reason::SlotRetired { slot }`
  (`a_second_slot_is_retired_when_the_track_leaves_the_high_priority_area`).
- Claims follow renamed tracks. Every step's track renames are applied to the claim table right after
  the inbox is merged, so a slot never looks unclaimed under its track's new identity
  (`a_renamed_slots_claim_still_shows_its_holder_to_a_teammate`,
  `a_claim_arriving_with_the_renaming_report_still_shows_its_holder`,
  `renaming_a_track_moves_its_claims_slot_but_keeps_everything_else`).
- Predicted visibility forecasts each track along the road graph over 20 s and checks terrain line of
  sight from candidate observation points at 150, 250 and 350 m. A drone beyond a ridge outbids the
  custodian before line of sight is lost, and the old custodian keeps watching until the new one
  reports (make-before-break).
- Only custodians report the tracks they hold, plus any confirmed track nobody holds once it is 0.5 s
  old. Identity matches in report fusion are gated, private identities yield to reported ones, and
  merges fail closed. A track born from a report under a fresh local identity (because a local track
  already holds the reporter's) stays private, so it can still yield to the reporter's identity later
  (`a_report_born_track_under_a_fresh_identity_is_private_and_still_yields`).
- Every drone writes a decision record (activity, slot, reason, the alternatives scored at its
  latest allocation round with score breakdowns, known claims, NIS), available through
  `query('drone', id)`. The custody reasons are `Won`, `Outbid` (with the predicted time to
  line-of-sight loss), `HandedOver`, `HandoverTimedOut`, `LeaseExpired`, `TrackLost` and
  `SlotRetired`; the search reasons are `ReachedCell` and `BetterCell` (`Started` barely fires; see
  Carried forward). The alternatives are not the drone's top three options. A custody round's
  record holds the custodian's rebid of its own slot or, in the round a searcher wins a slot, the
  slot bids it scored: over Valley Watch (M1), seeds 1–3, one entry in 45,588 of 45,603 custody
  rounds and two in the other 15, which can only be winning rounds. A search round's record holds
  three entries, usually three search cells; a slot option (`Hold`) is one of the three in 213 of
  133,282 search rounds, because bidding prunes slot options that cannot win
  (`cargo test --release -p skein-engine --test custody_quality -- --ignored --nocapture`,
  reported, not gated). M1c records the unpruned alternatives (Carried forward).
- The web app opens Valley Watch (M1) and draws custody links from custodians to the operator tracks
  matched to the tracks they hold; both links show during a handoff. Links are matched by position:
  a link goes to the operator track nearest the custodian's own estimate within 100 m, else nowhere,
  and identity breaks only exact ties, because an identity can name different vehicles at different
  nodes. Over Valley Watch (M1), seeds 1–3, 0 of 462,857 link-ticks lie beyond 100 m
  (`custody_links_join_custodians_to_operator_tracks`, which fails on an identity-only match), but
  1,247 (0.26 %) still join a neighbouring vehicle: the operator track's nearest true vehicle is not
  the custodian's own track's. 1,232 of them fall while the two vehicles are within 50 m of each
  other. The identity-first match that preceded this rule on the branch gave 4,161 (0.89 %). The
  residual is carried to M1c or M2 with the identity-collision design (Carried forward)
  (`cargo test --release -p skein-engine --test custody_quality -- --ignored --nocapture`; only
  the 100 m figure is gated).
- Native and WASM runs produce identical per-tick digests for all six scenarios at full length
  (`bash tools/parity/parity.sh`: test-ridges, straight-road and crossing 6,000 ticks, ridge-handoff
  4,000, valley-watch-m0 and valley-watch 12,000).

## What changed since M1a (carried-forward items)
| Item | Resolution | Evidence |
|---|---|---|
| Identity collisions; ungated identity-first fusion | Partly. Gated identity matches (18.4207), public/private identities and custodian reporting stop fusion from blending two vehicles under one identity. Cross-node identity collisions still happen, nothing in M1b repairs them, and they cause long-lived duplicate custody: two drones hold slot 0 of two identities on one vehicle. Valley Watch (M1), seeds 1–3: 24 of 655 duplicate-custody episodes last over 30 s (5, 9 and 10), covering 32,344 vehicle-ticks (7,281, 10,353 and 14,710), the longest 326.2 s, 187.0 s and 552.0 s; in 31,921 of those vehicle-ticks (98.6 %) another custodian's track under the first custodian's identity lay more than 50 m from the vehicle. The measurement times duplicate-custody episodes (631 of the 655 end within 30 s), not how long a collided identity persists. The design is carried to M1c or M2 (Carried forward) | `one_identity_naming_two_vehicles_never_blends_them`; `a_report_born_track_under_a_fresh_identity_is_private_and_still_yields`; `cargo test --release -p skein-engine --test custody_quality -- --ignored --nocapture` (reported, not gated); the M1b plan's recorded prototype measurement over 10 Valley Watch seeds (`docs/plans/2026-09-24-m1b-search-and-custody.md`, carried item 1), which no command in this release reproduces |
| Custody definition | `CUSTODY_RULE` = a contributing measurement at most 5 s old, decided at the plan review (2026-09-25); every candidate rule reported | `custody_by_rule` in `docs/metrics/`; the largest held-track error fell from 418.6 m to 41.1 m (test ridges) and from 563.0 m to 75.1 m (Valley Watch (M0)) between the committed summaries at `316b174` and `0c9b790` |
| `merge_into` refreshed tracks when fusion failed | Fails closed | `a_failed_merge_leaves_the_survivor_untouched` |
| Operating floor not enforced | `min_operating_agl` 120 m on every command and observation point | `commanded_heights_below_the_operating_floor_are_raised_to_it`; `observation_altitudes_respect_the_operating_floor` |
| Fusion cost scaled as reporters × receivers | Custodian reporting authority | Messages per drone-second in the table below. Every custody drone sends one heartbeat, one coverage message and one allocation message a second, so Valley Watch (M1)'s 3.52 leaves 0.52 track reports per drone-second; patrol's 2.98 on Valley Watch (M0) is one heartbeat and 1.98 track reports |
| `SNAPSHOT_FORMAT` | 3 | `a_custody_world_resumes_identically_from_a_snapshot`; parity snapshot-resume |

### Behaviour changed from the plan during execution
The plan's code was changed in three places, each pinned by the tests named under What works:
- **R1.** A track born from a report under a fresh local identity is private (`public: id == r.id`),
  so it can later yield to the reporter's identity.
- **R2.** A drone holding or handing over a slot that no longer exists releases it and returns to
  search (`Reason::SlotRetired`).
- **R3.** `ClaimTable::rename` applies each step's renames to the claim table right after ingest, so
  claims follow renamed tracks.

Smaller changes: `CustodyBrain::rebid` factors out a block the custody and handover arms repeated (no
behaviour change), and `Planner::best_point` returns `None` for an empty path.

The plan's prototype recorded Valley Watch (M1), seed 1, as custody 0.8725, 111 identity changes and
90 swaps; the shipped code gives 0.8665, 139 and 116. Over seeds 1–20 the differences are within
seed-to-seed noise (identity changes +0.9 ± 4.1, swaps −1.1 ± 3.6, custody +0.0009 ± 0.0014), apart
from a saving of about 5 % of bytes per drone-second (24.2 of 486.0), which the variants trace to R2
(R2 alone over seeds 1–10: 29.5 of 493.8, 5.9 %) ([`m1b-attribution.md`](m1b-attribution.md)). One seed cannot resolve a change in identity changes
smaller than about 20, so identity figures of two code versions are compared over many seeds, never
on seed 1 alone. The Crossing figures also differ from the plan's prototype (10 seeds: 373 identity
changes, 318 swaps and 132 custody transfers there; 390, 339 and 155 here); they were not attributed
separately.

## Custody (seed 1, `docs/metrics/`)
| Scenario | Policy | Custody | Breaks | Identity changes | Swaps (crowded) | Detected | Mean time to first detection | Mean / max error | Mean age | Messages / bytes per drone-second | Custody transfers |
|---|---|---|---|---|---|---|---|---|---|---|---|
| valley-watch | custody | 0.8665 | 262 | 139 | 116 (116) | 12 of 12 | 143.01 s | 4.83 / 77.32 m | 0.33 s | 3.52 / 478.97 | 262 |
| valley-watch-m0 | patrol | 0.7832 | 312 | 161 | 107 (106) | 11 of 12 | 117.06 s | 4.75 / 75.15 m | 0.43 s | 2.98 / 390.09 | 0 |
| ridge-handoff | custody | 0.9862 | 6 | 0 | 0 (0) | 1 of 1 | 0.00 s | 4.65 / 26.81 m | 0.32 s | 3.40 / 273.27 | 7 |
| crossing | custody | 0.9760 | 53 | 41 | 31 (31) | 4 of 4 | 0.00 s | 5.09 / 64.74 m | 0.37 s | 4.33 / 471.12 | 14 |
| test-ridges | patrol | 0.9392 | 45 | 10 | 5 (4) | 4 of 4 | 0.00 s | 4.82 / 41.19 m | 0.62 s | 4.91 / 717.90 | 0 |
| straight-road | patrol | 0.9745 | 6 | 0 | 0 (0) | 1 of 1 | 0.00 s | 5.47 / 65.82 m | 0.44 s | 2.47 / 302.90 | 0 |

Values are truncated, never rounded up; the uncut figures are in the summaries. In the four small
worlds every vehicle is detected on tick 1, the tick its first-detection clock starts, so the mean time
to first detection is 0.

### Custody under each candidate rule (OWNER DECISION 1)
| Scenario | 3σ gate | **Max age 5 s** (decided) | Max age 10 s | Max σ 25 m | Max σ 50 m |
|---|---|---|---|---|---|
| valley-watch | 0.8680 | 0.8665 | 0.8676 | 0.8654 | 0.8666 |
| valley-watch-m0 | 0.7943 | 0.7832 | 0.7864 | 0.7814 | 0.7844 |
| ridge-handoff | 0.9862 | 0.9862 | 0.9862 | 0.9862 | 0.9862 |
| crossing | 0.9792 | 0.9760 | 0.9792 | 0.9732 | 0.9777 |
| test-ridges | 0.9660 | 0.9392 | 0.9484 | 0.9367 | 0.9438 |
| straight-road | 0.9895 | 0.9745 | 0.9828 | 0.9688 | 0.9766 |

## Behaviour checks (spec §8.1, §13)
- **Ridge Handoff**, 150 m ridge, seeds 1–100 (`skein handoff`, 0.343 s wall):
  ```json
  {"seeds": 100, "crossings": 100, "successes": 100, "handoffs": 49, "handoffs_in_time": 49, "no_crossing": 0, "failed_infeasible": 0, "failed_missed": 0, "infeasible_ticks": 0, "missed_ticks": 0, "success_fraction": 1.0, "failures": []}
  ```
  The held vehicle stayed in some custodian's view from 300 m before the crest to 400 m past it in 100
  of 100 seeds (threshold 95). In 49 of them more than one drone held custody inside the window
  (counting drones already holding it when the window opened), and all 49 kept the vehicle in sight.
- **Tall-ridge diagnostic**, 350 m ridge, seeds 1–100 (`skein handoff --ridge-height 350 --seeds 100
  --min 0`, 0.301 s wall; reported, not gated):
  ```json
  {"seeds": 100, "crossings": 100, "successes": 97, "handoffs": 27, "handoffs_in_time": 27, "no_crossing": 0, "failed_infeasible": 0, "failed_missed": 3, "infeasible_ticks": 0, "missed_ticks": 140, "success_fraction": 0.97, "failures": [
      {"seed": 5, "window": [2034, 2515], "infeasible_ticks": 0, "missed_ticks": 36, "custodians": [3]},
      {"seed": 22, "window": [1190, 1664], "infeasible_ticks": 0, "missed_ticks": 67, "custodians": [2]},
      {"seed": 59, "window": [1197, 1746], "infeasible_ticks": 0, "missed_ticks": 37, "custodians": [2]}
  ]}
  ```
  97 of 100 in view; 3 failed crossings, 0 with every lost tick infeasible and 3 with a missed tick;
  lost ticks: 0 infeasible, 140 missed.
- **Valley Watch custody**, seeds 1–20 (`skein check-custody`, 16.956 s wall): mean
  0.828374652777778, threshold 0.80 (OWNER DECISION 2), `"passed": true`. Task 11's derivation
  one-liner prints (it rounds to four decimals):
  ```text
  mean 0.8284 sd 0.0402 min 0.7738 max 0.9188 threshold 0.8104
  ```
  Mean minus two standard errors is 0.8104; rounded down to two decimals, the formula now gives 0.81.
  The owner set 0.80 from the plan's baseline (the plan's printed values: mean 0.8275, threshold
  0.8085). The shipped code's
  baseline is higher, and 0.80 is still below its mean minus two standard errors, so the gate keeps
  the owner's 0.80. The owner may raise it to 0.81.
- **Convergence**: the property test `the_auction_converges_to_a_stable_conflict_free_assignment`
  passes (256 cases, in `cargo test --workspace`), and
  `cargo test -p skein-autonomy --lib settles -- --nocapture` prints:
  ```text
  auction: 5000 static cases of 1–12 drones × 1–10 slots settled after 2.16 rounds on average, 5 at worst
  ```
- **Crossing** (`cargo test --release -p skein-engine --test crossing -- --nocapture`):
  ```text
  crossing, 10 seeds × 4 vehicles × 600 s: custody 0.9821, identity changes 390, swaps 339 (339 with another vehicle within 100 m), custody transfers 155
  ```
  The printed custody is rounded to four decimals; the mean of `skein run` over seeds 1–10 is
  0.9820958333333334. Swaps are counted and reported, not gated.

## Estimator consistency
Straight road, 10 seeds (`cargo test -p skein-engine --test straight_road -- --nocapture`):
```text
custody 0.975, breaks 6, identity changes 0
steady NEES over 1102 samples: 1.969 (95 % bounds 3.835–4.169)
steady position NEES: 1.466 (95 % bounds 1.884–2.120)
maneuvering NEES over 73 samples: 8.740
```
The printed values are rounded to three decimals (the custody line is seed 1's 0.9745). Not
overconfident on steady road; maneuvering NEES above 4 is the IMM upgrade case (spec §6.10).

Maneuvering NEES printed 8.740 over 73 samples, against M1a's 6.421 over 68. The rise is mostly
small-sample noise, not a change in the filter
([`m1b-nees-attribution.md`](m1b-nees-attribution.md)). The printed figure first moved at the
multirotor flight change (6.421 → 8.817); the fusion commits printed identical lines, and the 5 s
custody rule gave 8.740. Over seeds 101–500 the flight change shifted the mean by +0.15 (95 % CI
−0.43 to +0.74), and the 5 s custody rule lowered it by about 1.3 (7.93 → 6.66). The expected value
at M1b is 6.65 over seeds 1–500 (95 % CI 5.81–7.58), against 7.71 at M1a. The statistic is
heavy-tailed: samples within 2 s of the vehicle's instantaneous U-turn at a road end average 54.5 to
79.0 depending on the commit, so a single 10-seed block ranges from 4.56 to 11.41 (10th–90th
percentile, at M1a's commit). The overconfidence itself is real and unchanged since M1a: it is in
velocity during those U-turns, which a constant-velocity filter cannot follow, the IMM case (spec
§6.10).

## Budgets (spec §8.2)
| Budget | Target | Measured | Source |
|---|---|---|---|
| Engine tick, Valley Watch (M1), WASM | ≤ 3 ms | 0.9273123833333332 ms (Node; 1.245084999999999 ms per tick in the slowest 100-tick window), 1.418102931398463 ms (WASM tick, Chromium (headed)) | `tools/perf/wasm-tick.mjs`; perf-m1b.json `meanStepMs` |
| Engine tick, Valley Watch (M1), native | — | 799.3641500000001 µs | skein bench --ticks 12000 |
| Render frame p95, desktop | ≤ 16.7 ms | 2.900000000000091 ms (3,523 frames in 10 s) | perf-m1b.json |
| Render frame p95, laptop | ≤ 16.7 ms | not yet measured (M1c adds the probes) | — |
| Interaction response (select, lens switch, scrub, command) | Visible ≤ 100 ms; interaction to next paint ≤ 200 ms | not yet measured (M1c adds the probes) | — |
| Engine state to screen, 1× playback | ≤ 100 ms | not yet measured (M1c adds the probes) | — |
| Time to interactive, desktop | ≤ 3 s | 258 ms (time to first frame) | perf-m1b.json `timeToFirstFrameMs` |
| Time to interactive, laptop | ≤ 3 s | not yet measured (M1c adds the probes) | — |
| Largest contentful paint; cumulative layout shift | ≤ 2.5 s; ≤ 0.1 | not yet measured (M1c adds the probes) | — |
| Phone | The picture renders and the guided opening plays | not yet measured (M1c adds the probes); at risk from the worker's snapshots, 133,394,880 bytes for a full Valley Watch (M1) session at the end-of-run size (Honest limits) | — |
| WASM size, gzipped | ≤ 1.5 MB | 193,503 bytes | gzip \| wc -c |
| Terrain tile | ≤ 5 MB | 2,097,152 bytes | ls -l |
| Seek within simulated time | ≤ 500 ms | 55.89999997615814 ms | perf-m1b.json `seeks` (backward) |
| Seek ahead of simulated time | ≤ 500 ms | 9,000.100000023842 ms (6,520 ticks): missed | perf-m1b.json `seeks` (forward) |

The browser probe (`PERF=1 npx playwright test --grep @perf --headed`) runs a headed Chromium
on the desktop; headless Chromium renders in software. Its frame time is the interval between
`requestAnimationFrame` callbacks during 10 s of 160× playback.

### Seek detail
As in M1a, the worker keeps a snapshot every 100 simulated ticks and never drops one on a plain seek;
a seek loads the latest snapshot at or before the target and re-simulates from there
(`web/src/worker/session.ts` `planSeek`, `web/src/worker/sim.worker.ts`). The probe records each
seek's starting tick, target and duration; the snapshot it starts from is the latest multiple of 100
at or below the target that the session had already simulated. Playback reached tick 1,601 before
the first seek.

| # | From tick | Target tick | Starting snapshot | Ticks re-simulated | Measured | Budget |
|---|---|---|---|---|---|---|
| 1 | 1,601 | 4,440 | 1,600 | 2,840 | 3,853 ms | ahead of simulated time: missed |
| 2 | 4,440 | 10,920 | 4,400 | 6,520 | 9,000.100000023842 ms | ahead of simulated time: missed |
| 3 | 10,920 | 55 | 0 | 55 | 55.89999997615814 ms | within simulated time: met |
| 4 | 55 | 12,000 | 10,900 | 1,100 | 1,561.7999999523163 ms | ahead of simulated time: missed |

Snapshot size at the end of Valley Watch (M1): 1,111,624 bytes (`tools/perf/wasm-tick.mjs`); Valley
Watch (M0): 109,218 bytes. The Node probe's Valley Watch (M0) tick is 0.4091174 ms (0.6221979999999985 ms
per tick in the slowest 100-tick window).

## Scale probe (reported, not gated)
| Drones | Native mean tick, Valley Watch (M1) | Source |
|---|---|---|
| 50 | 799.3641500000001 µs | skein bench --ticks 12000 |
| 200 | 5402.3245 µs | skein bench --ticks 1000 --drones 200 |
| 500 | 26146.5728 µs | skein bench --ticks 500 --drones 500 |

Valley Watch (M0) patrol on the same machine: 333.9876083333333 µs (`skein bench --scenario
scenarios/valley-watch-m0.json --ticks 12000`).

## Honest limits
- Identity swaps concentrate where vehicles meet (Crossing, 10 seeds: 339 of 339 swaps with another
  vehicle within 100 m; Valley Watch, seed 1: 116 of 116). The shipped code and the plan's prototype
  give the same identity figures over 20 seeds (about 128 identity changes and 102 swaps per Valley
  Watch run, [`m1b-attribution.md`](m1b-attribution.md)), so the weakness is the design's global
  nearest neighbour association. JPDA or multiple-hypothesis tracking is the upgrade (spec §6.10).
- Cross-node identity collisions still happen, nothing in M1b repairs them, and they cause long-lived
  duplicate custody: on Valley Watch (M1), seeds 1–3, 24 of 655 episodes in which two drones held
  slot 0 of two identities on one vehicle lasted over 30 s, the longest 552.0 s, each wasting a
  custodian (the identity row of What changed since M1a). That measurement times duplicate custody,
  not how long a collided identity persists. The gate stops blending, not collisions.
- Custody links are matched by position, so some join a neighbouring vehicle: 1,247 of 462,857
  link-ticks on Valley Watch (M1), seeds 1–3, 1,232 of them with the two vehicles within 50 m of each
  other (What works).
- Decision records hold pruned alternatives (What works), not what a drone passed over; the "Why?"
  panel needs the latter.
- Ridge Handoff: on the 150 m ridge, more than one drone held custody inside the window in 49 of 100
  seeds (49 kept the vehicle in sight); in the other 51 one drone held it throughout, so only about
  half the seeds test a handoff. The count includes drones already holding the slot when the window
  opens, so it can overstate changes of hands. On a 350 m ridge the vehicle stayed in view in 97 of
  100 seeds. The 3 failed crossings lost 140 ticks, 0 infeasible and 140 missed: terrain never hid the
  vehicle from every allowed observation point, so the losses are the algorithm's. In each, one drone
  held custody (`custodians` has one entry). The M1b plan's trace analysis found the same three
  failures (same seeds, windows and lost ticks): a lone custodian dropped out of view while flying to
  a lower point near the crest. Two contained fixes were tried there (hold height in transit; transit
  at the top observation altitude). By the M1b plan's recorded prototype measurements
  (`docs/plans/2026-09-24-m1b-search-and-custody.md`, OWNER DECISION 4) they gave 98 and 100 of 100 at
  350 m, but raised Valley Watch identity changes over seeds 1–10 to 135.8 and 135.0 against 123.2
  under the plan's code, so neither shipped. Proposed fix: score observation points by what the drone
  sees on the way there.
- Search scores staleness, not probability, and the forecast takes the straightest branch at every
  junction.
- Bundle length 1: a drone holds at most one slot.
- Snapshots are 1,111,624 bytes (`tools/perf/wasm-tick.mjs`), and the coverage grids are a large
  share, by a bound from the code: each drone's `Coverage` is a `Vec<u32>` of 10,609 cells
  (`crates/skein-autonomy/src/search.rs:17`), and postcard, which encodes snapshots, writes a `u32`
  as a varint of 1 byte below 128 and 2 bytes below 16,384. Every cell holds 0 or a tick of at most
  12,000, so the 50 grids' cells take between 530,450 and 1,060,900 bytes (50 × 10,609 × 1 or 2),
  47.7–95.4 % of the snapshot. Seeking ahead of simulated time costs 1,378.0 ms per 1,000 re-simulated
  ticks (14,414.899999976158 ms over 10,460 ticks, the three ahead-of-simulated-time seeks above;
  1,378.0975… truncated), against M1a's 607.7 ms on Valley Watch (M0), and misses the 500 ms budget.
  The rise is mostly workload: in this release Valley Watch (M1)'s tick is 2.2× Valley Watch (M0)'s in
  Node WASM (0.9273 against 0.4091 ms) and 2.3× natively (799.36 against 333.98 µs), about the ratio
  of the two seek costs (2.2×), and its snapshot, taken every 100 re-simulated ticks, is 10.1× the
  size (1,111,624 against 109,218 bytes). Fix in M1c: look-ahead snapshots, thinned.
- The worker keeps every snapshot on a plain seek (Seek detail), one every `SNAPSHOT_INTERVAL` = 100
  ticks (`web/src/worker/session.ts`), so a full Valley Watch (M1) session holds 12,000 / 100 = 120
  snapshots after the one at tick 0. At the end-of-run size that is 120 × 1,111,624 = 133,394,880
  bytes (127.2 MiB) in the worker, which puts the phone budget at risk. Fix in M1c: thin the
  snapshots.
- Several §8.2 budgets have no probe yet: interaction response, engine state to screen, largest
  contentful paint and layout shift, and everything on the laptop and the phone.
- Still open from M1a: maneuvering NEES (straight road: 8.740 printed over 10 seeds, 6.65 expected
  over 500, against 4 for a consistent filter: the IMM case); a vehicle first seen
  within about 16 m of a tracked one is absorbed into its track; an instant reversal at a dead end
  occasionally breaks a track.

## Carried forward
- M1c: the "Why?" panel renders the decision records; operator inputs (priority watch areas, high
  priority) rebuild `MissionPublic`; look-ahead and thinned snapshots; custody summary in the HUD; the
  missing §8.2 probes. Decision records gain the unpruned alternatives (the best search cell and the
  best other slot), so the panel can show what a drone passed over. Before the panel renders them,
  tests for `HandoverTimedOut` and for the take-back (`Won { from: None }` when the new custodian
  withdraws before reporting). `Reason::Started` fires only on a drone's first tick, and only for
  the drones whose allocation phase falls on it: `on_phase` (`crates/skein-model/src/view.rs:85-87`) with the
  10-tick round period selects, at tick 1, the drones with (1 + id) mod 10 = 0 (ids 9, 19, 29, 39 and
  49 in a 50-drone fleet). `reselect` records it only while the activity is `Idle`
  (`crates/skein-autonomy/src/custody.rs:522`), and `motion()` sets the activity every tick
  (`custody.rs:552`, `:561`), so a drone that returns to search never records it.
- M1c, CLI only: `skein handoff --scenario` accepts any bundle but assumes the ridge world, and
  panics on a bundle with no vehicles (`ridge_crossing` reads vehicle 0,
  `crates/skein-engine/src/handoff.rs:113`). It should refuse bundles that are not the ridge world.
- M1c or M2: identity collisions. A track whose identity match is gated out goes private and yields,
  or claims carry a position so duplicate custody is detectable. Judged by duplicate custody and
  neighbouring-vehicle custody links (`custody_quality`) and Valley Watch identity changes over at
  least 20 paired seeds.
- M2: coverage and claim gossip under loss and partitions (leases retire silent holders); preserve
  `sent_tick` through relays. Two latent items the reviews found, unreachable on M1b's ideal
  channel:
  - The teammates map keeps the last `Allocation` per sender in inbox order; it should keep the newest
    by `sent_tick`.
  - `ClaimTable::merge` keeps a claim only when it is strictly newer, so after a local rename two
    same-tick copies of one claim (one re-gossiped by a node that renamed it) resolve by arrival
    order, and merge is not commutative. On M1b's ideal channel the holder's own copy always arrives
    first, a tick before any re-gossiped copy, so the result is fixed; under M2's delays it is not.
- M4: per-class planners and flight models (orbit for fixed-wing); the sensor position in reported
  covariances becomes the navigation estimate.
- M1c or M5: transit-aware positioning for tall ridges, judged by the 350 m diagnostic together with
  Valley Watch identity changes over at least 20 paired seeds.
- M5: the central assignment baseline on the same bids; the custody rules side by side over many
  seeds.
