# Custody churn on Valley Watch: T15.0, D30 and D37 (investigation for the M2 plan)

2026-09-30. Autonomy review, investigation only: nothing in either repository was changed.

Engine: worktree `skein-m2a`, branch `m2a-engine` at 68b7d7a. Nothing under `crates/` or `scenarios/` has changed since the build the visitor used (897b3cc): `git diff --stat 897b3cc HEAD -- crates scenarios` prints nothing.

## Verdict: expected behaviour, not a bug. Do not retune the margin.

- **Cause.** Custodians hover. The observation planner scores "stay where I am" at travel factor 1.0 and every other point at about 0.5 to 0.6, so 94 % of custodian rounds stay put while the vehicle drives away, and the custodian’s bid decays. A drone flying the same way overtakes it by the switching band, 1.10 (hysteresis) × 1.05 (continuity) = 1.155, and wins. That drone is usually a searcher heading for stale cells on the same road, bidding from its own position at travel 1.0. It then stops and hovers in its turn, and the drone it displaced overtakes it back.
- **No bug.** The auction does what spec §6.5 says. In the T15.0 chain every threshold, claim age, slot and priority checks out (section 2).
- **Cost.** None measurable in track quality: operator σ, age, error and NEES are no worse after a handoff than before it, and custodian NIS is the same (section 4). The cost is legibility: 6.3 operator tracks per run show five or more handoff lines within 60 s, as T15.0 did.
- **Recommendation.** Document it and add churn metrics to M2’s evidence.
  - Do not raise hysteresis or continuity, and do not add a take-back cooldown. Every such change tested cuts churn, and every one costs the anticipatory handoff on the tall ridge (paired over 1,000 seeds, section 5).
  - The root-cause fix is to let custodians keep station with their vehicle. It belongs in its own engine task, behind the `autonomy-reviewer` gate and the owner’s decision, because it also removes almost every Ridge Handoff handoff.

## 1. Reproduction (seed 1)

**Method.** A scratch Rust tool links the worktree’s `skein-engine`, `skein-autonomy`, `skein-model` and `skein-cli` by path, steps `Sim`, and reads each drone’s `DecisionRecord`, `CustodyBrain` duty, claim table and tracks, plus the operator picture and truth (truth for analysis only). Native runs equal WASM runs by the parity gate. The five changes reproduce at the visitor’s clock times to the tenth of a second.

Custody events for operator track T15.0 (`EventKind::Custody`, the lines the track panel’s history shows):

```text
t=5    (00:00.5) D15 took T15.0 from None
t=14   (00:01.4) D36 took T15.0 from Some(15)
t=19   (00:01.9) D1 took T15.0 from Some(36)
t=590  (00:59.0) D30 took T15.0 from Some(1)
t=1383 (02:18.3) D37 took T15.0 from Some(30)
t=1480 (02:28.0) D30 took T15.0 from Some(37)
t=1643 (02:44.3) D37 took T15.0 from Some(30)
t=1700 (02:50.0) D30 took T15.0 from Some(37)
t=1893 (03:09.3) D37 took T15.0 from Some(30)
```

The five changes. All scores are `priority × visibility × travel × (1 + continuity)`, with priority 1.0 (Highway corridor) at both drones throughout. Every challenger was searching when it won, and bid from its own position (T = 1.000).

| # | Tick (clock) | Change | Winning bid, `Won { from: Some }` | Holder’s claim it beat | Threshold (claim × 1.1) | Challenger V·T ÷ holder V·T | Holder’s next round | Handed over |
|---|---|---|---|---|---|---|---|---|
| 1 | 1383 (02:18.3) | D30 → D37 | V 0.509, T 1.000 → 0.509, 919 m out | 0.459 @1380: stay, V 0.437 × 1.05 | 0.505 | 1.165 | 1390: rebid 0.539 ≤ 0.560 → `Outbid { by: 37, los_loss_s: None }`, Handover | 1394 `HandedOver`, 0.4 s |
| 2 | 1480 (02:28.0) | D37 → D30 | V 0.535, T 1.000 → 0.535, 920 m | 0.466 @1473: stay, V 0.444 × 1.05 | 0.513 | 1.205 | 1483: 0.457 ≤ 0.589 → Outbid, `los_loss_s: None` | 1496, 1.3 s |
| 3 | 1643 (02:44.3) | D30 → D37 | V 0.533, T 1.000 → 0.533, 953 m | 0.443 @1640: ring point, V 0.751 × T 0.562 × 1.05 | 0.487 | 1.263 | 1650: 0.486 ≤ 0.586 → Outbid, `None` | 1654, 0.4 s |
| 4 | 1700 (02:50.0) | D37 → D30 | V 0.483, T 1.000 → 0.483, 960 m | 0.427 @1693: stay, V 0.407 × 1.05 | 0.470 | 1.187 | 1703: 0.426 ≤ 0.531 → Outbid, `None` | 1706, 0.3 s |
| 5 | 1893 (03:09.3) | D30 → D37 | V 0.506, T 1.000 → 0.506, 924 m | 0.450 @1890: ring point, V 0.755 × T 0.567 × 1.05 | 0.495 | 1.182 | 1900: 0.444 ≤ 0.557 → Outbid, `los_loss_s: Some(18.0)` | 1904, 0.4 s |

**What else the trace shows.** The full trace, each drone’s round every second, is in `detail-seed1.txt`.

- **The vehicle.** T15.0 is vehicle V5. It drove east at about 9 m/s, from (7743, 4882) at 02:10 to (8333, 4703) at 03:15.
- **Line of sight.** Both drones were inside the field of regard with terrain line of sight at every one of 137 sampled drone-rounds, 916 to 1,017 m from the vehicle.
- **The custodian hovered.** D37 sat at (6936–6938, 5026–5027) from 1403 to 1473; this is the visitor’s "D37 0 m/s", item 9. D30 sat at (7006, 4845) from 1510 to 1560. In those stretches the custodian’s claim fell 16 to 18 %: D37 from 0.554 (1393) to 0.466 (1473), D30 from 0.543 (1500) to 0.443 (1640).
- **The displaced drone kept moving.** It searched cells 4918 (33 of its rounds), 5022, 4816, 5126, 4812, 4919 and 5023. Their centers lie at e 7,450 to 7,950 m, on the vehicle’s road ahead of both drones. It flew east at about 14 m/s and closed on the vehicle while the custodian hovered. Neither drone penalises the other’s search goal: a custodian announces none (`custody.rs:569–574`).
- **The operator track.** T15.0 over 02:10–03:15, 66 one-second samples: σ_pos 7.7 to 12.6 m, age 0.2 to 0.9 s, error 1.1 to 17.4 m. The make-before-break overlaps lasted 0.3 to 1.3 s.

## 2. Cause

### The rule, as specified and as coded

- A custodian re-bids its own slot every round with the continuity bonus: `crates/skein-autonomy/src/custody.rs:290`, with the score at `:303`.
- A searcher bids without the bonus (`custody.rs:599`, `holder = false`). It must beat the winning claim × (1 + h): `crates/skein-autonomy/src/auction.rs:105` (`to_beat`) and `:122` (`choose`).
- A custodian whose slot another claim now wins keeps it only if its own re-bid, bonus included, beats that claim × (1 + h) (`custody.rs:462`). Otherwise it hands over if its sensor saw the vehicle in the last second (`custody.rs:471`, `:310`), and searches at once if not.
- The defaults are h = 0.10 and c = 0.05 (`crates/skein-model/src/params.rs:397–398`).

So a searcher needs a V·T 15.5 % above the custodian’s. After a transfer, the old custodian, now searching, needs 15.5 % above the new one. One round trip needs the two drones’ V·T ratio to swing by 1.155² ≈ 1.33.

### What moves the bids: drift, not noise

- **Noise is small.** The round-to-round change in a steady custodian’s claimed bid, |ln(b_k / b_{k−1})|, has median 0.01 and p90 0.03. It exceeds ln 1.155 in 1.4 % of 287,125 rounds. Noise alone rarely crosses the band; a trend does.
- **The trend comes from the planner.**
  - The planner offers the drone’s own position ("stay") at travel 1.0 (`crates/skein-autonomy/src/observe.rs:153`).
  - The ring points lie 350 and 700 m around the forecast’s mid-horizon position (`observe.rs:151`, `params.rs:403`). They pay travel 1 / (1 + d / 500 m) (`observe.rs:68–70`, `params.rs:405`), about 0.5 to 0.6 for a custodian 950 m out.
  - A ring point therefore wins only once the stay’s visibility has fallen to about half the ring point’s. 274,988 of 292,978 custodian rounds (93.9 %) choose the stay point.
  - The custodian hovers, its range to the vehicle grows, and its range-weighted visibility falls.
- **Who wins.**
  - The challenger bid from its own position (T = 1.0) in 3,359 of 3,921 transfers (85.7 %).
  - Wins are narrow. Challenger V·T ÷ displaced custodian V·T has median 1.18 (p10 1.15), and 2,500 of 3,921 transfers improve V·T by less than 20 %. The winning bid ÷ the claim it beat has median 1.13 (p10 1.10).
- **Anticipation is the minority.** Of 5,141 outbids, the displaced custodian’s own forecast predicted losing line of sight within the 20 s horizon in 1,393 (27 %).

### Ruled out for T15.0

| Candidate | Evidence |
|---|---|
| Line-of-sight flicker at a ridge | Both drones had line of sight at all 137 sampled rounds. `los_loss_s` was `None` at four of the five outbids. |
| Round timing | The compared claim was always the holder’s latest, 3 or 7 ticks old: D30’s rounds fall on t ≡ 0 and D37’s on t ≡ 3 (mod 10) (`crates/skein-model/src/view.rs:85–87`, `custody.rs:752`). |
| Lease boundary | 0 `LeaseExpired` wins in 20 full seeds on the ideal channel. |
| Wrong comparison | Every threshold in the table equals `to_beat`. Every holder response satisfies `custody.rs:462`. |
| Slot mismatch, stale claim, rename | One slot, T15.0#0, throughout; no rename of T15.0 in the window. |
| Priority disagreement | 1.0 at both drones at every round. |

### Other contributors fleet-wide (not the T15.0 mechanism)

1. **Round timing.** Rounds are staggered by drone id.
   - 223 transfers are sub-second cascades, a → b → c: b is displaced before its first re-bid.
   - 173 transfers (4.4 %) are the second of two same-tick wins of one slot, by drones that share a phase (ids equal mod 10). `Metrics.custody_transfers` counts both wins (`crates/skein-engine/src/sim.rs:506–509`), although one loses the next round.
   - 867 transfers (22.1 %) displace a holder whose claim was still its winning claim, made without the continuity bonus.
2. **Priority from each drone’s own estimate** (`custody.rs:242–250`, `:289`).
   - 122 transfers (3.1 %) went to a challenger that placed the track in a higher-priority area than the holder did.
   - 121 of those would not have cleared the band on V·T alone. For example, seed 1, tick 6859: D31 at p 2.0, V 0.569 beat D29 at p 1.0, V 0.733.
   - CBBA converges with inconsistent situational awareness, but here it compares bids made on different beliefs.
3. **Duplicate custody** (known, M1b §6). In 1,213 wins of an unclaimed slot, another drone already held the same slot index on the same vehicle under another identity. These add "took custody" lines to the history, not handoffs.

## 3. How common: Valley Watch, seeds 1–20, full length, default parameters

| Measure | Value |
|---|---|
| Custody fraction, mean | 0.8284 (matches `check-custody`: 0.828374652777778) |
| Transfers, `Won { from: Some }` | 3,921; 196 per run; each seed equals `Metrics.custody_transfers` (seed 1: 262) |
| Transfers per held vehicle-minute | 0.977 over 4,012 held vehicle-minutes; per seed 0.71 to 1.25 |
| Time between transfers of one vehicle’s slot (3,617 intervals) | p10 0.4 s, p25 10.5 s, median 33.5 s, p75 90.8 s, p90 165.6 s. At most 10 s: 883; at most 30 s: 1,705; at most 60 s: 2,329 |
| Rapid flips: a → b, then b → a within 30 s | 280 (14 per run). 487 transfers (12.4 %) are part of one |
| Ping-pong chains: three or more alternating transfers, each within 30 s (T15.0 is one) | 48 (2.4 per run) |
| M2a Task 10’s `rapid_transfers`: a transfer within 60 s of the same `SlotId`’s previous one | 2,200 of 3,921 (56.1 %) |
| Operator tracks showing 5+ handoff lines within 60 s (what the visitor saw) | 127 (6.3 per run). Seed 1 has 11: T15.0, T39.0, T13.6, T12.26, T12.28, T2.20, T7.36, T6.30, T7.99, T14.150, T31.182 |

**Against the M1 gates.**
- `check-custody` passes: 0.8284 ≥ 0.80.
- Ridge Handoff passes: 100 of 100, with 49 handoffs.
- The tall-ridge diagnostic (not gated) holds 97 of 100.

Churn threatens no gate. It is what an operator sees.

## 4. What a handoff costs

The windows are the 20 s before and the 20 s after each transfer, over 3,767 transfers. The track is the operator-picture track nearest the true vehicle, within 150 m. The control is held vehicles with no transfer within 30 s, sampled at 1 Hz (n 115,738).

| Operator track | Before | After | Control |
|---|---|---|---|
| σ_pos, √trace P_pos: window mean, median over transfers | 6.94 m | 6.51 m | 5.54 m |
| σ_pos: window max, median | 9.53 m | 9.04 m | – |
| Age since last measurement: window max, median / p90 | 0.7 / 1.1 s | 0.7 / 1.1 s | 0.3 / 0.5 s (per sample) |
| Position error: window mean, median | 5.35 m | 5.08 m | 3.97 m |
| Position NEES (2 degrees of freedom): window mean, median | 1.48 | 1.49 | 1.01 |

- **Custodian NIS.** Own updates in the first 10 s after a win: mean 1.91, 4.4 % above 5.99 (n 240,052). All other custodian updates: mean 1.92, 4.4 % above 5.99 (n 2,016,857). χ²(2) expects mean 2 and 5 %. A handover leaves no inconsistency in the new custodian’s filter.
- **Overlap.** There were 3,900 Custody → Handover spells: median 0.3 s, p90 0.5 s. 3,823 ended when the new custodian reported, 54 timed out at 30 s (1.4 %), and 22 took the slot back.
- **Line of sight.** Some custodian could see the vehicle on every tick from −10 s to +30 s around 71 % of transfers (longest gap p90 2.4 s). The figure is 97.6 % for transfer-free held 40 s windows. Transfers cluster where views break. That is an association, not a cost of the transfer: age and σ are no worse after than before.

**Reading.**
- Transfers happen where geometry is poorer than average (σ 6.9 m against 5.5 m), and leave the track slightly better.
- T15.0’s five handoffs cost nothing: both drones watched throughout, σ stayed 7.7 to 12.6 m, and age stayed at most 0.9 s.
- A transfer adds no messages, since claims are gossiped every round anyway.
- What churn costs is legibility (the history panel, the visitor’s question) and a noisy transfer metric.

## 5. What the levers do: counterfactual runs

**How the variants were run.**
- Parameter variants set `CustodyParams` on the loaded bundle.
- Code variants are scratch copies made with `git archive HEAD`: `exp/`, `exp2/` and `exp3/`, with the edits in `edit-exp*.py`.
- Valley Watch: seeds 1–20. Ridge Handoff (150 m, the gated world) and the tall ridge (350 m, `skein_cli::ridge_world(350)`, the diagnostic): seeds 1–1,000 each.
- "Newly fail / newly pass" pairs each variant’s tall-ridge seeds with the baseline’s.

| Variant | Custody | Transfers | Per held vehicle-min | Flips (share of transfers) | Chains of 3+ | M2a `rapid_transfers` | Tracks with 5+ in 60 s | Ridge 150 m: pass, handoffs | Tall ridge 350 m: pass, missed ticks, newly fail / newly pass |
|---|---|---|---|---|---|---|---|---|---|
| Baseline, h 0.10, c 0.05 | 0.8284 | 3,921 | 0.977 | 280 (12.4 %) | 48 | 2,200 (56.1 %) | 127 | 1000, 504 | 953, 3,698, – |
| h 0.25 | 0.8311 | 2,601 | 0.646 | 63 (4.2 %) | 10 | 1,000 (38.4 %) | 45 | 1000, 378 | 923, 10,278, 46 / 16 |
| c 0.20 | 0.8302 | 2,932 | 0.729 | 67 (4.3 %) | 7 | 1,265 (43.1 %) | 73 | 1000, 378 | 923, 10,203, 47 / 17 |
| c 0.20 only while the holder predicts an unbroken view, else 0.05 (scratch) | 0.8291 | 3,013 | 0.751 | 100 (6.1 %) | 10 | 1,395 (46.3 %) | 76 | 1000, 392 | 924, 10,040, 43 / 14 |
| 30 s take-back cooldown: no bid on a claimed slot of a track this drone just lost (scratch) | 0.8281 | 3,690 | 0.920 | 13 (0.7 %) | 0 | 1,990 (53.9 %) | 93 | 1000, 511 | 942, 5,637, 19 / 8 |
| Keep-station candidate at travel 1.0 (scratch, crude) | 0.8330 | 1,193 | 0.296 | 33 (5.0 %) | 6 | 605 (50.7 %) | 38 | 1000, 2 | 999, 87, 1 / 47 |

**Reading.**

- **Stickiness has a price.**
  - Every sticky lever cuts flips by 64 to 95 %, and every one costs the tall ridge. The paired seeds that newly fail against those that newly pass, with an exact two-sided sign test: 46 against 16 for h 0.25 (p = 0.0002), 47 against 17 for c 0.20 (p = 0.0002), 43 against 14 for conditional continuity (p = 0.0002), and 19 against 8 for the cooldown (p = 0.05).
  - With a 20 s horizon, a tall-ridge handoff needs the better-placed drone to win before the holder’s own forecast sees the loss. It wins on a small range advantage, through the same low margin that lets T15.0 flip. Churn and early handoff are one mechanism.
  - The conditional-continuity variant shows that even stickiness limited to holders that still see the vehicle removes those early wins.
- **Custody barely moves.** Custody fraction changes by at most 0.005 in any variant, so churn is not what limits custody. h 0.25 also raises duplicate-custody starts from 1,213 to 1,456.
- **Keep-station removes the cause.**
  - It adds a candidate at the drone’s position plus the forecast’s 10 s displacement, at no travel cost.
  - Transfers fall 70 %, custody fraction rises to 0.833, control σ falls from 5.54 to 4.49 m median, and the tall ridge rises from 953 to 999.
  - But custodians then follow their vehicle over the ridge: Ridge Handoff hands off in 2 seeds of 1,000 instead of 504. The scenario would no longer show §6.6’s anticipatory handoff.
  - It is crude. The drone flies at `max_speed` toward a goal that moves ahead every round (`custody.rs:711–723`), so it can overtake the vehicle. Read its row as the direction of the effect, not as a design.
- **What the remaining transfers are.** In the keep-station run, 51 % of outbids predict line-of-sight loss (27 % at baseline). The remaining transfers are the necessary ones plus the sub-second round-timing ones (181 cascades).

## 6. Recommendation

1. **Now: expected behaviour, documented.** Make no engine change in M2a.
   - `docs/study/m1-custody.md` Q11 says hysteresis, continuity and leases "keep it stable in practice". Q14 says the cost is unknown. `docs/study/m1b-search-and-custody.md` §4 says hysteresis "prevents oscillation after convergence".
   - Replace these with the numbers in sections 3 and 4: 14 flips per run, no measurable track cost, and the reason (hovering custodians, drift through a 15.5 % band).
   - The release note can say the same.
2. **M2’s evidence: M2a Task 10.** Keep `rapid_transfers` as planned, but know that it flags 56 % of all transfers at baseline, too broad to tell churn from ordinary reassignment. Report beside it, from the same run:
   - transfers per held vehicle-minute (0.98);
   - flips, a → b → a within 30 s (280 per 20 runs);
   - ping-pong chains of three or more (48);
   - first-round displacements under 1 s (22 %).

   Count a same-tick double win of one slot once (173 are counted twice today). Gate nothing on these in M2a. Track them across the channel arms, since contested comms add lease-expiry and partition churn, and these baselines let that be told apart.
3. **Do not raise hysteresis or continuity, and do not add a take-back cooldown, to cut churn.** The benefit is legibility only. The cost is measured on the tall ridge (section 5).
4. **The root-cause fix, as its own engine task.** Run it independent of M2, behind the `autonomy-reviewer` gate, as the owner’s decision.
   - Give a custodian a zero-travel keep-station option in `Planner::best_point` (`observe.rs:142–175`), so that it moves with its vehicle instead of hovering.
   - Match the motion command’s speed to the track’s: today custody flies to its point at `max_speed` (`custody.rs:711–723`).
   - **Expected effect**, from the crude experiment: most drift churn gone (transfers −70 %), custody and σ better, and the tall ridge better.
   - **Price.** Ridge Handoff’s handoffs collapse (504 → 2 of 1,000 seeds), so the owner decides what that scenario demonstrates. One option is a world where following is impossible, such as a keep-out area or a speed limit.
   - **Blast radius.** It moves every committed digest and `docs/metrics/*.json` (custody fraction, `custody_transfers`), and parity must be rerun. As a planner candidate only, it adds no state, so the snapshot format is unchanged.
5. **With M2 §5.2, position-carrying claims.** Compare the bids for one slot at one priority, the receiver’s, applied to both. A disagreement about an area boundary then cannot win a slot (122 transfers, 3.1 %).
6. **UI, not engine (M1.5 or M7).** The custody history could fold a sub-second cascade into one line and mark a take-back as one, so five lines read as one episode.

## 7. Against the literature

- **CBBA** (Choi, Brunet and How 2009, cited in spec §6.5).
  - Its convergence and approximation guarantees assume scores fixed during the auction, with diminishing marginal gain. Skein’s bids move every round.
  - The study notes name this departure: M1b §4 says "with moving bids there is no such proof", and so does m1-custody Q11.
  - The hysteresis margin and the continuity bonus are Skein additions, not CBBA’s. Their values, 10 % and 5 %, are spec defaults backed by one ablation (Crossing, h 0 against 0.1). The code does not say why (`params.rs:365–368` describes them only).
  - This report adds the tall-ridge sweep as evidence that 0.10 is the stronger choice for anticipation.
- **Churning in dynamic reassignment.** The source is Alighanbari, Bertuccelli and How, "Filter-embedded UAV task assignment algorithms for dynamic environments", AIAA GNC 2004. It is not cited by the spec or the notes; check it before citing.
  - There, churn comes from noisy information, and a filter on re-planning is the cure.
  - Here the noise is small (p90 3 % per round) and the driver is a deterministic drift. A filter would act like a larger margin, and would cost the tall ridge the same way.
- **Hysteresis against dwell-time switching.** The sources are Hespanha and Morse 1999, and Hespanha, Liberzon and Morse 2003. They are not cited; check them before citing.
  - A dwell time bounds the switching rate whatever the drift.
  - The cooldown variant is a local dwell time on take-backs. It removes 95 % of flips at a smaller tall-ridge cost than any margin (19 against 8), but the cost is not zero.

## 8. Method, commands and outputs

All scratch files are in this folder:

| Files | What they are |
|---|---|
| `tool/src/main.rs` | The analysis tool: `detail`, `fleet` and `ridge` modes |
| `exp/`, `exp2/`, `exp3/` | Scratch copies with the conditional-continuity, cooldown and keep-station edits (`edit-exp.py`, `edit-exp2.py`, `edit-exp3.py`) |
| `detail-seed1.txt` | The T15.0 trace |
| `fleet-*.txt` | Fleet summaries: `base`, `h25`, `c20`, `condc20`, `cool30`, `keep` |
| `transfers-*.csv`, `*.ui.csv` | Every transfer with both breakdowns, and every custody event as the UI shows it |
| `tall-*.json` | Tall-ridge summaries, 1,000 seeds |

**How analysis maps drones to vehicles.** A drone’s held slot maps to the true vehicle nearest its own track estimate, within 100 m. A vehicle maps to the operator track nearest it, within 150 m. Truth is read for analysis only.

The M1 gates, CLI built in the worktree (`cargo build --release -p skein-cli -j 4`: "Finished `release` profile [optimized] target(s) in 22.28s"):

```text
$ ./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100
{ "seeds": 100, "crossings": 100, "successes": 100, "handoffs": 49, "handoffs_in_time": 49,
  "no_crossing": 0, "failed_infeasible": 0, "failed_missed": 0, "infeasible_ticks": 0,
  "missed_ticks": 0, "success_fraction": 1.0, "failures": [] }

$ cmd //c "start /b /wait /affinity F target\release\skein.exe check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80"
  ... "mean": 0.828374652777778, "threshold": 0.8, "passed": true

$ ./target/release/skein handoff --ridge-height 350 --seeds 100 --min 0
{ "seeds": 100, "crossings": 100, "successes": 97, "handoffs": 27, "handoffs_in_time": 27,
  "no_crossing": 0, "failed_infeasible": 0, "failed_missed": 3, "infeasible_ticks": 0,
  "missed_ticks": 140, "success_fraction": 0.97, ... }
```

(The JSON is reflowed. The `check-custody` run was pinned to four cores to spare the Playwright agents.)

**The tool agrees with the CLI.** It gives the same per-seed custody fractions, the same `custody_transfers` on every seed, the same Ridge Handoff (100 of 100, 49 handoffs) and the same tall ridge (97 of 100, 140 missed ticks).

```text
churn detail --seed 1 --from 1300 --to 1950                    -> detail-seed1.txt
churn fleet --seeds 20 --threads 4 [--hysteresis H | --continuity C] --dump transfers-X.csv
churn ridge --seeds 1000 --threads 4 [--ridge-height 350] [--hysteresis H | --continuity C]
churn-exp / churn-exp2 / churn-exp3: the same modes over the scratch copies
```

Baseline fleet output (`fleet-base.txt`, excerpt):

```text
custody fraction mean 0.8284
transfers 3921 (196.1/seed); held vehicle-minutes 4012; 0.977 transfers per held vehicle-minute
rapid flips a->b->a within 30 s: 280 (14.0/seed); transfers in a flip 487 (12.4%); ping-pong chains >=3 48
M2a plan metric (transfer within 60 s of the same SlotId's previous): 2200 of 3921 (56.1%)
outbid custodians: to handover 3901 to search 1240; LOS loss predicted within horizon at outbid: yes 1393 no 3748
cause at transfer: priority mismatch 122; displaced holder travel < 0.99 1075; challenger at its stay point 3359
steady custodian |ln(bid_k / bid_k-1)| per round: n 287125 ... median 0.01 p90 0.03; > ln 1.155 1.4%
custodian rounds at the stay point 274988 at a ring point 17990
custodian NIS, first 10 s after a win: n 240052 mean 1.91 ... (>5.99: 4.4%)
custodian NIS, otherwise: n 2016857 mean 1.92 ... (>5.99: 4.4%)
```

## 9. Limits

- **Controls.** The control windows lean to calm periods, so they bound the typical track, not a matched counterfactual.
- **Timeouts.** The 54 make-before-break timeouts (1.4 % of handovers) were not investigated. Their cause may be identity: the old custodian waits for a report fused under the slot’s own identity. This is an M2 §5 item.
- **Keep-station.** The experiment is a crude candidate with no speed matching. Its numbers give the direction of the effect.
- **Not run.** `cargo test`, `clippy`, parity and `summaries.sh --check` were not run, since no code changed. Every figure is native, and parity makes WASM identical: the T15.0 reproduction matches the browser’s clock times.
- **Repositories.** Both are as found: `git status` shows only the pre-existing changes. The worktree gained its git-ignored `target/` from the CLI build.
