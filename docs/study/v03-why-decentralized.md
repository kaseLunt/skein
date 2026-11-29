# v0.3 Why decentralized — study note

**2026-11-25: this note is the record of the study's first three readings, and its headline has been superseded.** On
arms that read a claim by position the study was run again whole. The controller's lead is not shown in any setting
now, the team is ahead in none, and all fourteen differences still have the controller's sign; sixty seeds could only
just have shown a lead of the old size, so that result rests on the change measured seed against seed, and not on the
absence of a lead. The fourth reading is in the [design note](../specs/2026-11-22-why-decentralized.md) and the
[v0.3.2 study note](v032-identity.md). The file this note calls `sweep.json` is now kept as `sweep-third.json`, and
the table at the end, [Since this note](#since-this-note), lists what moved.

2026-11-28: the paragraph above says more than the fourth reading bears, and so does the first row of the table. What
the reading shows is that the team's custody rose and that on the study's sixty seeds a lead is no longer seen. The
lead's change passed the rule on a test that could be relied on to show only a change larger than the whole lead, the
team's custody had been read on forty of the sixty seeds before the rule was written, and a review's runs on other
seeds, which are not committed, gave a smaller change. So that the repair accounts for the lead is the likely reading and is not settled, and
the cell is to be read again on seeds nothing has read
([the design note's correction](../specs/2026-11-22-why-decentralized.md#what-this-says-and-what-it-does-not)).

2026-11-29: it has been read again, on 480 seeds nothing had read and by a rule committed first. A lead before the
repair is shown there, 0.0030 ± 0.0004. It fell by 0.0023 ± 0.0004, and what remains, 0.0007 ± 0.0004 on the
controller's side, is not shown where 0.0010 could have been. That is on a perfect network, the one setting at
which the code before the repair was run on those seeds. With the station lost to 30 of the 50 drones the controller
is shown ahead on the code as it stands, by 0.0051 ± 0.0015 on 240 seeds, so "not told apart at any step" in the
table at the end is true of the study's sixty seeds and not of those. What the team itself watches is not shown to
differ there
([the fifth reading](../specs/2026-11-22-why-decentralized.md#the-fifth-reading-read)).

2026-11-28: the code links were anchored again. Each opens on its symbol as the tree stands after the merge with
`main` (`ac62861`), which moved code and unit tests into module files; the line numbers are no longer those of the
commit named below.

A study note explains one piece of work well enough to explain and defend it: the idea, the key equations and rules,
the tuning, the measured results, and where each piece breaks. This one covers v0.3's comparison study on the branch
`why-decentralized` at `4bef17a`, the commit of its last reading; line numbers in code links are that commit's. The
[design note](../specs/2026-11-22-why-decentralized.md) holds the design and its three addenda, and the
[release note](../releases/v0.3-why-decentralized.md) lists what was built.

**How to use it.** Read a section, open its code links, run its test, then answer §11's questions aloud before reading
the answers. Read §9 twice: the study changed three times under review, and how it changed is its most useful part.

**Sources.** Every figure names its file, and every figure from the three files of readings was read from the file by
a script. Bare file names: `sweep.json` (the last reading), `sweep-second.json`, `sweep-first.json` and the charts
`sweep.svg`, `watched.svg` and `return.svg` are in `docs/perf/why-decentralized/`; `assignment.rs`, `central.rs`,
`score.rs` and `custody.rs` in `crates/skein-autonomy/src/`, with `tests/central.rs` beside them. The "first, second
and third addendum" are the design note's, and a code such as `ac49ec3` is a commit on the branch. Two marks flag a
figure that no committed file or command reproduces: *(review)*, measured by one of the two reviews on a scratch build
or probe, and *(build)*, measured while the arm was being built. No claim rests on either.

**The measure.** "Custody in the operator's picture" is always custody in the operator's picture, against the truth:
the share of vehicle-ticks in which a track of the ground station's picture holds the vehicle, as the evaluator judges
it (§5). "Watched by the team" is another measure, and its level is never set against the picture's.

## 1. The idea

> Skein's claim is that a team with no central controller keeps working when its network is disrupted. Nothing in the
> repository measured that against the obvious alternative, so v0.3 built it: once a second the ground station assigns
> every custody slot by an exact assignment, scoring each drone with the drones' own bid function, and a drone follows
> the newest order for 10 s. Four arms differ only in what a drone does with no live order. They ran on 14 settings
> of three kinds of disruption, 60 paired seeds each, 3,360 runs. By custody in the operator's picture, against the
> truth, the decentralized team holds more than the controller in no setting, the controller leads by a third of a
> point even on a perfect network, and where drones are cut off the three arms with a controller are not told apart.

**Why it had to be able to come out either way.** A comparison whose result is known in advance is an assertion with a
chart. Before the first run the design note fixed the shape it expected (the controller at least as good with no
disruption, the team better past some share of it), that any other outcome "is a result and is reported as it is",
and no gate on the direction. The outcome was one of the others: the lines do not cross.

**The four arms** (the second addendum's table, as the third corrects it):

| Arm | `custody` options | With no live order, a drone |
|---|---|---|
| Decentralized | `allocation: auction` | runs the auction. The station sends no orders |
| Central | `central`, `fallback: auction` | runs the auction |
| Central, each for itself | `central`, `fallback: solo` | takes a slot on a vehicle its own sensor is watching, the one it scores highest. It reads no claim and sends none |
| Controller alone | `central`, `fallback: none` | keeps the slot it was last given while it holds the track, then searches. It takes no slot until an order names it |

Until its first order a drone of any arm with a controller runs the auction, so with every order arriving the three
are one run, tick for tick. Only custody allocation is centralized: in every arm each drone tracks, fuses, reports and
divides the search by gossip as before. No committed scenario selects a controller. **The three families** are one
world, Valley Watch's: 50 drones, 12 vehicles, one terrain. Each step is a committed scenario with only its window
changed, which the tool checks.

| Family | What is disrupted, from 300 s | Steps |
|---|---|---|
| Cut Off | 15 of 50 drones cut from the team and the station for d seconds of a 720 s run | d = 0, 60, 120, 240, 360 |
| Valley Watch (contested) | A source of interference on for d seconds of a 1,200 s run | d = 0, 150, 300, 600, 900 |
| How many lose the station | One 240 s cut in Cut Off's world with k drones on the far side, highest ids first. At k = 50 the station is alone on its side | k = 0, 15, 30, 45, 50 |

The ideal channel (`scenarios/valley-watch.json`, every message arrives) runs with them as the baseline check. k = 0
is Cut Off at 0 s and k = 15 is Cut Off at 240 s, each run once: 14 distinct settings.

**One primary measure, three questions** (second addendum; the third changed none of this):

| | Question | Contrast, paired by seed | Cells a claim rests on |
|---|---|---|---|
| 1 | Does the decentralized team hold more than the central arm as disruption grows? | decentralized minus central | every step of every family |
| 2 | What does a drone's own initiative buy when no order reaches it? | each for itself minus controller alone | third family, k = 15, 30, 45, 50 |
| 3 | What does coordinating among themselves buy beyond that? | central minus each for itself | the same four |

A claim rests on the primary measure alone: custody in the operator's picture, against the truth, over the whole run.
Everything else is description: that custody inside the window and after it, what the team watches, the share of
drone-time with no live order, the bytes, and a fourth contrast, central minus controller alone. No conclusion is
drawn from one description cell. `sweep.json` marks the claim cells; the ideal channel, being the check, has no mark.

## 2. The station's round and the exact assignment

```
station, every 1 s, from its own view alone:
  drones  = those it hears (a heartbeat within 5 s) that hear it (within 10 s) and fly custody
  slots   = every slot of every confirmed track of its picture, by its own copy of the intent
  w[i][j] = floor(2^32 x score of drone i on slot j), where the track is within 3 km of the drone's last reported
            position and the score is positive; otherwise the pair is forbidden
  pick    = the assignment of greatest total weight; a tie goes to the lower drone id, then the lower slot
  send    = Assignment { slots: [slot, holder, the station's report of the slot's track], idle: [drones given none] }
```

([`assign_within`](../../crates/skein-autonomy/src/central.rs#L104).) The station keeps no state for this, counts on at
most 512 drones, and sends the assignment as an ordinary broadcast: counted in the bytes, lost where a link is down.

**Key idea:** a controller is a fair baseline only if its assignment is the best there is, and a reproducible one only
if its ties are not left to chance. With n drones and m slots the assignment problem (Kuhn 1955) is

$$
\max_x \sum_{i,j} w_{ij}\,x_{ij}
\quad\text{with}\quad \sum_j x_{ij} \le 1,\quad \sum_i x_{ij} \le 1,\quad x_{ij} \in \{0,1\},\quad x_{ij} = 0 \text{ on a forbidden pair.}
$$

A drone is left free whenever that makes the total greater.
[`best_assignment`](../../crates/skein-autonomy/src/assignment.rs#L207) solves it in five steps.

1. **Integer weights.** A score s > 0 becomes w = ⌊2³² · s⌋. Scaling an `f64` by a power of two is exact, so the
   truncation is the only rounding, and in integers "equal" is an equality, natively and in the browser alike.
2. **Made square.** Each drone gets a column of its own meaning "unassigned" and each slot a row of its own meaning
   "unfilled", at weight 0. Every answer is then a perfect matching, and a cost is `top − w`, `top` the largest weight.
3. **Forbidden pairs** cost `top × side + 1`, more than any perfect matching of allowed pairs, and one of those always
   exists, so a forbidden pair is never in the answer. Weights to 2⁴⁰ and a side to 2¹⁰ keep every sum inside an `i64`.
4. **The Hungarian algorithm**, O(side³), returns a perfect matching of least cost and dual prices u, v with
   u_r + v_c ≤ c_rc for every pair and equality on the matching's pairs. A pair with equality is *tight*.
5. **The tie rule.** A perfect matching costs at least Σu + Σv, with equality exactly when all its pairs are tight, so
   the best assignments are the perfect matchings of tight pairs. In ascending id each drone takes the first slot in
   slot order ("unassigned" last) that is tight and still leaves such a matching for the drones after it.

**Why exact, and not greedy.** On the weights `[[10, 9], [8, 1]]` greedy gives the first drone its 10 and leaves the
second a 1: 11. The best total is 9 + 8 = 17 (`the_best_total_beats_the_greedy_choice`). Had the team beaten a greedy
controller, the solver could have been the reason. The tracker's solver answers another problem, the most pairs
first: on `[[10, 1], [1, forbidden]]` it pairs both drones for 2 where one drone on one slot gives 10. The solver is
tested against every assignment there is on 20,000 small cases, 3,892 of them with more than one best assignment.

## 3. The shared score

**Key idea:** the station scores a drone on a slot as the drone would score itself, by calling the same function
([`Scoring::bid`](../../crates/skein-autonomy/src/score.rs#L63); the Skein spec, §6.5). A bid *is* this score:
`score = priority × (1 + continuity) × visibility × travel`.

- **priority**: the highest mission area that contains the track, 0.5 outside them all, at least 2.0 where the
  operator set the track high. A track has two slots from 2.0 up, else one.
- **continuity**: 0.05 for the slot's holder, 0 for a challenger or a drone handing over.
- **visibility × travel**: at the best observation point for the track's forecast path, 0 to 20 s ahead every 2 s.
  Visibility is the range-weighted share of that path a sensor at the point would see; travel is 1 / (1 + d / 500 m)
  for a point d away. Only confirmed tracks within 3 km are scored.

Only the inputs differ. A drone scores with where it is and its own estimate of the track; the station with the
drone's last heartbeat, at most 1.0 s old (`docs/metrics/valley-watch.json`), and its picture's track. The station
uses none of the auction's mechanics, its 10 % hysteresis and 5 s lease: it solves afresh each second.

## 4. Following an order, the hand-over and the lapse

**Which order, and what it changes.** A drone keeps the newest assignment from the station that names it and follows
it while it is at most 10 s old ([`Order::live`](../../crates/skein-autonomy/src/central.rs#L266)). Following
changes two steps of its [`round`](../../crates/skein-autonomy/src/custody.rs#L560) and nothing else. *Settle*: the
order's holders stand in place of the auction's winners, each with a bid of infinity, so the branch for "outbid"
handles "the station gave my slot to another". *Take*: the slot the order gives, in place of a bid. The observation
point, the search and the gossip of its claim are the auction's code, so its table is current for a fallback.

**The track report in the order** (`c79c80b`). The station keeps a track 30 s after its last report and a drone 15 s,
so a vehicle lost and found again has a new name in the fleet and its old one at the station. Each slot therefore
carries the station's `TrackReport` of its track, which the drone given the slot, and no other, fuses in its tracker.

**The hand-over** (rule 3 of §7). A drone whose slot goes to another keeps watching and reporting until its successor's
report of that track is fused, or 30 s, if its own sensor updated the track within the last second
([`check_duty`](../../crates/skein-autonomy/src/custody.rs#L347)); if not, it lets go at once, as it does a slot the
order gives to nobody. **The swap that waits.** An exact assignment can send drone A to B's slot and B to A's. Each
is then handing over to the other, and a drone takes its new slot only once it is free of the old one, so neither can
report as the other's successor. Most such rings end within a second or two: a member already sees its new vehicle,
or is not watching its own, or the next order calls the moves off. Otherwise both wait out the 30 s (a test pins it).

**The lapse.** An order has lapsed when none is live and one was once heard (`custody.rs`, line 541). Then, by arm:

```
fallback: auction   the round is the auction's, the code the decentralized arm runs
fallback: solo      holding a slot: keep it while the track is held. Holding none: of the confirmed tracks within 3 km
                    that its own sensor updated within the last second, take the first slot of the one it scores
                    highest, whoever holds it. Read no claim, gossip none
fallback: none      keep the slot last given (or take it once free, if it was not yet taken) while it holds that slot's
                    track; then search. No bid
```

Through a cut no assignment reaches a cut-off drone, so the last order it holds was made just before the cut and
lapses 10 s later: with all 50 cut for 240 s, 96.25 % of drone-time inside the window has no live order (`sweep.json`).

## 5. The measures, and how a difference is read

**Custody** ([`CUSTODY_RULE`](../../crates/skein-engine/src/evaluator.rs#L89)). On every tick the evaluator, the only
code that sees truth, pairs vehicles with tracks of the operator's picture, which is the ground station's tracks. A
pair is allowed when the vehicle's true position p is inside the track's 3σ gate, d² = (p − p̂)ᵀ P⁻¹ (p − p̂) ≤ 9 with
P the track's position covariance, and the track's newest measurement is at most 5 s old. The pairing is one-to-one:
the most pairs, then the least total d². Custody is held vehicle-ticks over all vehicle-ticks: "the M1 rule".

**Watched by the team** ([`Evaluator::watch`](../../crates/skein-engine/src/evaluator.rs#L910)). The same rule read
from each drone's own confirmed tracks: the pairing runs once for each drone on that drone's list alone, and a vehicle
is watched if any drone's pairing holds it, sampled once a second. Its level is never set against the picture's: it
is custody nobody can use until the link is back, and one of fifty track lists passes a gate more easily than one
fused picture (second addendum). Only arm against arm.

**A paired difference.** For a contrast "a minus b" over seeds 1 to n = 60, with d_s = a_s − b_s
([`paired`](../../tools/metrics/arms-lib.mjs#L66)):

$$
\bar d = \frac{1}{n}\sum_s d_s, \qquad \mathrm{SE} = \frac{1}{\sqrt n}\sqrt{\frac{\sum_s (d_s - \bar d)^2}{n - 1}}.
$$

A seed fixes the vehicles' routes whatever the drones do, so both arms face the same traffic and the spread between
seeds cancels. On the ideal channel custody in the operator's picture has a standard deviation of 0.039 across seeds
and the paired difference between two arms one of 0.008 (`sweep.json`, `ideal_baseline.by_seed`): unpaired, the same
standard error would have needed about 45 times the seeds. A cell with |d̄| ≤ 2 SE is *within two standard errors*.

**What a cell could have shown.** "Within two" is worth something only beside the smallest difference the cell could
have shown. If the true difference is δ, then d̄ / SE is close to normal with mean δ / SE and unit spread, and it passes
1.96 with probability Φ(δ / SE − 1.96). At δ = 2.8 SE that is Φ(0.84) = 0.80: a true difference of 2.8 standard
errors shows four times in five. So a cell "could have shown" 2.8 × SE. §9's second failure is the worked example.

**Many cells.** Four arms, three families and six measures make some hundreds of cells, and some pass two standard
errors by chance, which is why the claim cells were named before the run. At Cut Off's 120 s each for itself reads
0.0005 ± 0.0002 below the controller alone in custody in the operator's picture: a description cell, so no conclusion.

## 6. Tuning

| Value | Where | Where it comes from |
|---|---|---|
| 1 s station round | `custody.round_period_s` | The auction's own round period; the design note's "1 Hz round" |
| 10 s order life | `central::ORDER_LIVE_TICKS` | The design note, before the first run: the 10 s after which the station counts a drone deaf (D27) |
| 5 s heard, 10 s deaf | `radio.contact_s`, `release::DEAF_TICKS` | M2's contact rule and its D27, as they were |
| 2³² weight quantum; weights to 2⁴⁰, side to 2¹⁰ | `central::QUANTUM`, `assignment::MAX_WEIGHT`, `MAX_SIDE` | Sized so that no sum passes 2⁶⁰ (§2) |
| 30 s hand-over; 3 km reach, 5 % continuity; 10 % hysteresis, 5 s lease | `custody.handover_timeout_s`, `bid_radius_m`, `continuity`; `hysteresis`, `lease_s` | M1b's, as they were. Both scorers use the reach and the continuity; the last two are the auction's alone |
| 3σ gate, 5 s age | `CUSTODY_GATE`, `CUSTODY_RULE` | The M1 rule; the team's watch uses the same |
| 1 s between samples of the team's watch | `WATCH_PERIOD_TICKS` | Cost: fifty pairings a sample, measured below |
| Seeds 1 to 60; 2 and 2.8 standard errors | `SEEDS`, `undecided`, `DETECTABLE_SE` | Second addendum, once 20 seeds had proved too few (§9); 1.96 + 0.84 (§5) |

**None of the arm's constants was tuned after a result.** `ORDER_LIVE_TICKS` and `QUANTUM` read the same at `300ac54`,
before any run, as at `4bef17a`. What did change after results is the arms' rules and the number of seeds (§9). The
10 s is one constant with two meanings: under the central arm a lapse leads to the auction, under the controller
alone to waiting, so the share of drone-time with no live order is reported for every arm at every step.

**The cost of the team's watch.** The browser's tick, best of five against a 3.0 ms gate on a machine about 30 % busy:
2.707 ms before and 2.616 ms after on Valley Watch (contested), 2.337 and 2.354 ms on Cut Off, the spread between
runs larger than either difference (`wasm-tick-before.json`, `wasm-tick.json`). Under a controller it is not measured.

## 7. The seven fairness rules

The design note sets them: "The baseline must be fair, or the comparison is worth nothing." The third addendum added
one more, that the arms with a controller differ only after a lapse, held by
`until_the_first_order_and_while_one_is_live_the_three_arms_decide_tick_for_tick_as_one` and an engine test.

| | Rule | What enforces it |
|---|---|---|
| 1 | The station decides from what it has | `central::assign(view, fleet, picture, intent)` takes the station's view, its fleet's last heartbeats, its picture and its intent. `skein-autonomy` cannot name world truth (`tools/check_boundary.py`, in CI). `the_station_counts_on_the_drones_it_hears_that_hear_it_and_fly_custody` |
| 2 | One scoring function, shared in code. The same sensors, flight, radio and seeds | `Scoring::bid`, called by the drone's bid and by the station; making it one function moved no committed digest (`35448d9`). `the_station_scores_a_moving_track_along_its_forecast_as_a_drone_does`. An arm is a scenario option: `the_central_parity_fixture_is_cut_off_under_the_central_arm_and_nothing_else` |
| 3 | The same hand-over | One branch of `round` for "outbid" and for "given to another" (§4). `a_drone_whose_slot_goes_to_another_keeps_watching_until_that_one_reports`, and `a_swap_the_station_orders_that_neither_drone_can_begin_waits_out_the_hand_over`, which pins the cost of keeping the rule |
| 4 | The fallback is the real decentralized brain | With no live order every order branch of `round` is skipped. `ten_seconds_after_the_last_assignment_a_drone_allocates_by_the_auction_again`. With the order left out of the saved state every committed summary was reproduced byte for byte, digests included (`300ac54`) |
| 5 | Exact, ties by id, deterministic | §2's tests; `equal_scores_go_to_the_lower_id_and_a_holder_keeps_its_slot`; parity cases 13 to 15, Cut Off under each arm with a controller, native against WebAssembly on every tick with a resume mid-cut (`tools/parity/cases.txt`) |
| 6 | Nothing tuned for one arm after its results | No test can hold this one. The order of the commits does: each addendum is committed before the code it describes and the run it governs (§9). The constants did not move (§6), every arm was run again after every change, both superseded readings are kept, and the tool prints no figure until every run is made (`dbaa1a1`) |
| 7 | No help the arm would not have | `the_assignment_is_counted_in_the_stations_bytes`; through a cut no assignment reaches a cut drone (`a_cut_off_drone_falls_back_10_s_into_the_cut_and_follows_again_after_it`). True of the count only: the radio has no capacity limit (§10) |

## 8. Measured results

All from `sweep.json`: one run of the tool at `1510ea8`, committed in `4bef17a`, differences paired by seed ± the
standard error of the mean, seeds 1 to 60. First, **custody in the operator's picture, against the truth, over the
run**. Question 1's contrast is a claim cell in every row but the first. "Seeds": decentralized lower, then higher.

| Setting | Decentralized | Central | Each for itself | Controller alone | Decentralized minus central | In SEs | Seeds |
|---|---|---|---|---|---|---|---|
| Ideal channel | 0.8321 | 0.8353 | 0.8353 | 0.8353 | −0.0032 ± 0.0011 | 3.0 | 39 / 21 |
| Cut Off, 0 s (k = 0) | 0.7274 | 0.7322 | 0.7322 | 0.7322 | −0.0048 ± 0.0019 | 2.6 | 41 / 19 |
| Cut Off, 60 s | 0.7257 | 0.7309 | 0.7312 | 0.7313 | −0.0052 ± 0.0018 | 2.9 | 42 / 18 |
| Cut Off, 120 s | 0.7247 | 0.7298 | 0.7297 | 0.7302 | −0.0050 ± 0.0016 | 3.1 | 45 / 15 |
| Cut Off, 240 s (k = 15) | 0.7192 | 0.7272 | 0.7272 | 0.7271 | −0.0079 ± 0.0020 | 4.0 | 45 / 15 |
| Cut Off, 360 s | 0.7187 | 0.7269 | 0.7269 | 0.7269 | −0.0081 ± 0.0021 | 3.8 | 45 / 15 |
| Contested, 0 s | 0.8321 | 0.8352 | 0.8352 | 0.8352 | −0.0031 ± 0.0011 | 2.8 | 40 / 20 |
| Contested, 150 s | 0.8314 | 0.8350 | 0.8347 | 0.8347 | −0.0036 ± 0.0011 | 3.3 | 40 / 20 |
| Contested, 300 s | 0.8311 | 0.8349 | 0.8348 | 0.8347 | −0.0038 ± 0.0011 | 3.4 | 40 / 20 |
| Contested, 600 s | 0.8308 | 0.8350 | 0.8347 | 0.8346 | −0.0041 ± 0.0011 | 3.7 | 42 / 18 |
| Contested, 900 s | 0.8311 | 0.8349 | 0.8347 | 0.8346 | −0.0038 ± 0.0011 | 3.4 | 41 / 19 |
| Station lost to k = 30 | 0.7031 | 0.7110 | 0.7109 | 0.7109 | −0.0078 ± 0.0027 | 2.9 | 36 / 24 |
| Station lost to k = 45 | 0.5973 | 0.6177 | 0.6175 | 0.6176 | −0.0204 ± 0.0062 | 3.3 | 42 / 18 |
| Station lost to k = 50 | 0.4476 | 0.4490 | 0.4488 | 0.4490 | −0.0015 ± 0.0007 | 2.2 | 36 / 24 |

**Question 1: no, at no step.** By custody in the operator's picture the decentralized team holds more than the
central arm in no setting, and the central arm is higher beyond two standard errors in every one. Its lead is there on
the ideal channel, so it comes from how the work is assigned and not from disruption. It is small: 0.15 to 0.81 of a
point, and two points at k = 45. The fourteen rows are not fourteen confirmations: they are one world and one set of
seeds, and Cut Off at 0 s and the contested family at 0 s are the same runs for their first 720 s (their `by_10s`
means are equal in all 72 bins). As description: against its own undisturbed step the gap widens in Cut Off
(−0.0031 ± 0.0015 at 240 s) and at k = 45 (−0.0156 ± 0.0063) and closes at k = 50 (+0.0033 ± 0.0017, within two); and
by what the team watches, decentralized minus central is within two standard errors at every setting (−0.0015 to
−0.0031). The lead is established in the operator's picture and not by the team's own measure.

**Questions 2 and 3: the eight claim cells.** Custody in the operator's picture over the run, third family:

| k, of 50 | Each for itself minus controller alone (question 2) | Could have shown | Central minus each for itself (question 3) | Could have shown |
|---|---|---|---|---|
| 15 | +0.00007 ± 0.00006 | 0.0002 | −0.00001 ± 0.00005 | 0.0001 |
| 30 | −0.00005 ± 0.00008 | 0.0002 | +0.00007 ± 0.00007 | 0.0002 |
| 45 | −0.00017 ± 0.00016 | 0.0004 | +0.00021 ± 0.00017 | 0.0005 |
| 50 | −0.00017 ± 0.00030 | 0.0008 | +0.00023 ± 0.00028 | 0.0008 |

All eight are within two standard errors of zero; "could have shown" is 2.8 times the file's standard error (§5). In
the third addendum's words: neither a drone's own initiative nor coordinating custody among the drones is shown to buy
anything in these worlds, which are fifty drones to twelve vehicles, every vehicle present from the start, and a
search that goes on under every arm. That is the whole claim. It is not "initiative is worth nothing".

*How to read cells this tight.* They are tight by construction, not by luck. Inside a window what cut-off drones watch
reaches no picture under any arm: custody in the operator's picture inside the window is the same in the three arms to
four decimals at k = 15, 30 and 45 (0.8474, 0.7988, 0.5196). So the primary measure can see what a cut-off drone did
only after the heal, in 180 of the run's 720 s. There (description) no two of the three differ by more than 0.0012 at
any k, each within two standard errors, in cells that could have shown 0.0005 to 0.0033. Also description: central
minus controller alone is within two at every setting, and with every order arriving the three arms end on one state
digest in 60 of 60 seeds.

**The station lost to every drone** (k = 50, a 240 s cut from 300 s). Custody in the operator's picture, across the
four arms: 0.7159 to 0.7177 in the 10 s before the cut, 0.0137 to 0.0139 inside the window, 0.9775 to 0.9813 in the
first 10 s after it, and 0.9880 to 0.9892 from its end to the run's end. The picture is empty from 5 s into the cut
and back within 10 s of its end, under every arm (`return.svg`). It returns higher than it left because the search
went on meanwhile: 27.8 % of the vehicles are not yet found when a window opens (`opening_reading`), so a cut here
interrupts a search as well as a watch. The team's watch is set against itself, with the cut and without it: over
the run the decentralized team's is the same on all 60 seeds, the central arm's moves by −0.0007 ± 0.0004, each for
itself's by −0.0039 ± 0.0013 and the controller alone's by +0.0011 ± 0.0005 (description; the last two beyond two).

**Watched by the team, inside the window, arm against arm** (description):

| k | Each for itself minus controller alone | Central minus controller alone | Central minus each for itself |
|---|---|---|---|
| 30 | −0.0086 ± 0.0031 | −0.0069 ± 0.0031 | +0.0016 ± 0.0014 (within two) |
| 45 | −0.0144 ± 0.0042 | −0.0081 ± 0.0037 | +0.0062 ± 0.0053 (within two) |
| 50 | −0.0145 ± 0.0042 | −0.0055 ± 0.0020 | +0.0091 ± 0.0032 |

Here the arms do differ: the arm whose drones take no new slot watches the most, by up to a point and a half (one
reading, not measured: its drones go on searching). No claim rests on it, and none of it is in the operator's picture.

**Drone-time with no live order.** Where every order arrives it is the wait for the first one: 0.09 % on the ideal
channel and 0.15 % at Cut Off's 0 s, about 1.1 s a drone. Cut Off: 2.3 to 14.8 % over the run, 25.50 to 29.25 % inside
the window. Third family: 9.8, 19.5, 29.2 and 32.4 % over the run, 28.88, 57.75, 86.63 and 96.25 % inside the window,
the three arms equal to the digits shown. Under the source they differ by arm, 15.9 to 17.6 % at 900 s, unexamined.
**Bytes**, every message every node sends, per drone-second: the decentralized team about 765 on the ideal channel
and 1,199 to 1,339 on the radio; the central arm 1.2 to 2.4 % more on the radio and 3.8 % more on the ideal channel,
where the station's own stream goes from 69 to 1,998 bytes a second. The assignment is 1.1 to 1.9 kB a second.

## 9. Three readings, two reviews

Each addendum was committed before the code it describes and the run it governs: `68f543e` before `71a346f`;
`f2e02fa` before `4c74892` and the reading `698dd19`; `f602c05` before `ac49ec3` and the reading `4bef17a`, which the
third addendum called the last before it was made: "Whatever it reads is published." Six things went wrong or changed.

**1. Before any figure: a slot no drone could name.** As first built an assignment named a slot by a track identity
and a position, and with the station's 30 s memory against a drone's 15 s (§4) the station went on ordering under
names no drone held. In three of six runs a drone ordered to such a slot circled the vehicle for 120 to 540 s, unable
to take it (`c79c80b`). It was found by counting what drones were doing, before any custody figure of either arm was
read. The review later built the arm without the report and found custody in the operator's picture unmoved,
−0.0007 ± 0.0020 and +0.0011 ± 0.0014 at two settings on 20 seeds *(review)*. The lesson: look at behaviour first.

**2. A baseline check too small to see what it looked for** (`37aa722`, `sweep-first.json`). On the ideal channel, 20
seeds, custody in the operator's picture read 0.8330 against 0.8342, −0.0013 ± 0.0019, "within two standard errors".
The sweep went ahead, each of its ten steps went to 60 seeds by the rule "20 seeds, then 60 where it is close", and
the central arm led at each by 0.003 to 0.008. The first write-up said the two were not told apart on a perfect
network, which made the lead look like the radio's doing. The first review ran the baseline on 60: −0.0032 ± 0.0011,
and −0.0042 ± 0.0012 on seeds 21 to 60 alone (`sweep.json`, `ideal_baseline.by_seed`). The 20-seed cell could have
shown 0.0054 and was being asked about 0.003. The lesson: a null is about the sample until its power is beside it.

**3. A sentence about the measure, the wrong way round.** The design note said the measure was "not the station's
picture, which the central arm would flatter". The operator's picture is the station's tracks, so the measure does
favour a station that assigns. The note is corrected in place and says so. The lesson: name the measure.

**4. An arm that could not answer its own question.** The first reading compared the auction alone with the auction
plus a controller, so it showed what a controller adds and not what the decentralized brain is for. The first addendum
added "the controller alone". The review pointed out that a drone of that arm ignores a vehicle it flies over, so its
distance from the central arm would measure any initiative at all, and not the auction: the second addendum put an
arm between the two. The same review found that the scripted disruption cost either arm little, at most 0.0087 of
custody in the operator's picture for half a run with 15 of 50 cut (`loss_reading`). Hence the third family.

**5. The four-arm reading, and an arm that stopped searching** (`698dd19`, `sweep-second.json`). It read as the hoped
answer. In custody in the operator's picture, central minus each for itself was beyond two standard errors at all four
claim cells (+0.0053 to +0.0143), and each for itself a point under the controller alone at k = 45 and 50
(−0.0108 ± 0.0053, −0.0107 ± 0.0025). The second review reproduced the figures and showed two causes, neither of them
coordination.

- *The launch second.* The second addendum said the three arms with a controller were one brain while orders arrive,
  "by construction". They were not. A first order takes 1 to 2 s to arrive, and until then each arm did something
  different: about 31 of 50 drones of each for itself took a slot in that second and the fleet spread about 2 s late
  (third addendum). The tell is in the file: at k = 0, where no order ever lapses, central minus each for itself is
  already +0.0034 ± 0.0015, and the three arms give equal custody in only 16 of 60 seeds.
- *The search stopped.* A drone for itself took the track it scored highest among all it knew of within 3 km, seen or
  only reported. Within two minutes of a cut 44 to 50 of 50 drones were on slots, up to 16 on one vehicle, and none to
  six were searching (third addendum). Vehicles unfound when the cut opened stayed unfound: the point measured that.

`ac49ec3` made the arms one brain until the first order and had each for itself take only what its own sensor is
watching. The review had tried that narrower rule on a scratch build first and read the same contrast at
+0.0008 ± 0.0007 at k = 45 and +0.0007 ± 0.0007 at k = 50 *(review)*, so the last run confirmed something already
seen. The lesson: a comparison arm needs as much review as the thing it is compared with, and what holds "by
construction" needs a test.

**6. A fix that was taken back out** (`900512a`, removed in `ac49ec3`). The first review found the swap that waits
(§4), to the central arm's cost, and a rule was added that let a drone in such a ring leave at once. Of 76 rings in
eight runs, 57 were carried out anyway within a second or two, 17 were called off by the next order and two waited
(third addendum). The rule mostly carried out swaps the station would have called off, and it made the one hand-over
that left a vehicle before its successor reported, against rule 3. Its effect reads from two committed files: the
central arm with the rule (`sweep-second.json`) minus the arm without (`sweep.json`) is −0.0004 to −0.0020 in custody
in the operator's picture at 13 of the 14 settings and +0.0022 at k = 45, each within two standard errors. With it out
the central arm is the first reading's again: at that reading's ten steps both arms give its custody in every one of
the 60 seeds. The lesson: a fix is a change to the arm. Measure it as one.

| | Reproduced | Overturned or changed |
|---|---|---|
| First review | The first reading's figures (second addendum). By its own count *(review)*: 232 per-seed values run again, all equal to the file; the solver, against an independent check; the decentralized arm, unchanged from v0.2 | "Not told apart on a perfect network"; the sentence about the measure; "no regime was found"; what the third arm would measure. It found the swap |
| Second review | The four-arm reading's figures, and question 1's answer (third addendum). By its own count *(review)*: 278 runs equal to the last digit and 1,342 derived figures recomputed | Questions 2 and 3 as worded; "by construction"; the ring rule's worth; charts and readings that showed description as findings; a sampled check that still passed with a published mean changed from 0.0106 to 0.0999 *(review)*. `--sample` now remakes every figure derived from the per-seed values and compares the charts' bytes (`dbaa1a1`) |

**What was learned about method.** Define before running, and commit the definition first. Keep superseded readings:
two of this section's figures exist only because both files do. Give a comparison arm the review the main design
gets. Put what a cell could have shown beside every null. Count what the drones do as well as what the measure reads.

## 10. Limits

| Limit | Evidence | What would lift it |
|---|---|---|
| A dense fleet and a fixed set of vehicles, in one world | 50 drones to 12 vehicles, all present from the start, none lost; a vehicle stays watched with no custodian named. The three families are Valley Watch with a window | A scarcer fleet, vehicles that arrive during a cut, drones that are lost, another terrain. Not measured; the roadmap's, defined before they are run |
| A cut opens on a search still under way | 27.8 % of the vehicles are unfound at 300 s (`opening_reading`) | A cut that opens once the search has settled |
| The measure is the station's picture | It favours a station that assigns (§9); by the team's watch question 1's lead is not established (§8); what a cut-off drone does shows only after the heal | A measure fixed before the run that an operator could use and that sees a cut. Not designed |
| The radio has no capacity limit | A 1.1 to 1.9 kB assignment every second is as likely to arrive as a short claim (design note, rule 7), so the assignment's size is free | M2's airtime budget; not built |
| The controller's round is in no budget | About 14 ms natively at 50 drones, once a second *(build)* | A measurement at 50 and at 200 drones, natively and in the browser |
| A swap can wait out the hand-over | Pinned by a test; 2 of 76 rings waited (third addendum) | A rule that keeps rule 3. The one built did not (§9) |
| A slot the order gives nobody is let go at once | 4 to 8 times a run *(review)*, nearly all a vehicle the station holds under another name *(build)* | Names reconciled between the station and the fleet; M2d's identity work |
| The third family below k = 50 is not a clean partition | The station stands on a 90 m mast and relays, so the team's routes through it go though no drone link is cut (`sweep.json`, the family's `what`) | Nothing planned |
| Why the controller leads is not isolated | §11, question 4 | The auction without hysteresis, and the controller with it; not run |
| The controller with v0.2's climb | Not designed, not run | A design for a relay under orders |
| The full `--check` is not in CI | 3,360 runs; about two hours, by the time between `1510ea8` and `4bef17a`. CI runs `--sample` (`797488c`) | Nothing planned |

## 11. Questions to be able to answer

**1. Is the baseline a strawman?** Not by its parts. It scores with the drones' own function, solves exactly, hands
over by the same rule, and is given the track it is told to watch. The one behaviour that would have made it one,
drones circling vehicles they could not take, was fixed before any custody figure (§9). And it won, which a strawman
does not. Known costs to it remain: the swap that waits, slots let go under a mismatched name, the 10 s before a lapse.

**2. Then is it favoured?** In three ways, all stated: the measure is the picture the controller assigns over (§9);
the radio charges nothing for a message's size (§10); and its round's compute is in no budget. It is not favoured in
what it knows: the station decides from what it received, and its orders are lost where a link is down (§7).

**3. Why not judge by what the drones see?** Because an operator acts on the picture, and custody nobody hears about
cannot be used until the link is back. Because the team's watch is "any of fifty track lists", which passes a gate
more easily than one fused picture, so its level is not comparable. And because it was added after an unwelcome
result, as the measure that would help the decentralized side: switching to it then is what the first addendum warns
against. So it is reported beside the primary measure, arm against arm, as description.

**4. Why does the controller lead even on a perfect network?** What is known: the lead is there with every message
arriving, −0.0032 ± 0.0011 in custody in the operator's picture, so it is not disruption. As description from
`by_10s`: on the undisturbed Cut Off run about 0.0044 of the 0.0048 accrues between 120 and 540 s, while vehicles are
still being found (no standard error: the file keeps no series by seed). The review found the auction outbid more
often, 119 against 68 times a run on the ideal channel, and spending 4 to 8 % more drone-time on custody duty for
less custody *(review)*. Ruled out *(review)*: the station's longer memory of a track (with 15 s for 30 s,
−0.0080 ± 0.0019 against −0.0079 ± 0.0020 at Cut Off's 240 s) and the track report that comes with a slot. Not
separated: the exact assignment, the absence of hysteresis and lease, and one fused picture against each drone's own
estimate. The cause is not isolated.

**5. Questions 2 and 3 read "no difference". Could the study have seen one?** Statistically yes: in custody in the
operator's picture the claim cells could have shown 0.0001 to 0.0008. But during a cut nothing a cut-off drone does
reaches the picture, in any arm, so a difference can only appear after the heal, and there the arms are back within
10 s and stay within 0.0012 of each other (§8). So: 240 s without orders leaves nothing in the picture afterwards
that depends on the fallback, in a world where every vehicle stays watched anyway.

**6. Each for itself was a point worse in the second reading and equal in the third. Which is right?** Both, of
different arms. The second reading's arm took any track it had heard of and stopped searching, so its deficit was
vehicles never found; the third's acts on what its own sensor is watching. Neither is "initiative" in general.

**7. Were the changes after each result p-hacking?** The risk was real, and the first addendum says so itself. What
guards against it: every change was written and committed before it was built or run (§9); the primary measure, the
contrasts and the claim cells did not change once the second addendum had fixed them; both superseded readings are
kept; and question 1's answer never moved. The direction matters too: the second reading had the hoped answer, a
point of custody for coordination, and the review's corrections took it away. What remains fair to say against it:
the arms were changed after their figures had been read, for reasons seen in probes that are not committed, and the
last run confirmed a variant the review had already tried.

**8. Why 10 s for an order's life? Why not tune it?** It is D27's 10 s, after which the station stops counting a
drone. Tuning it after a result would break rule 6, and could not have rescued much: at k = 50 the picture is empty
whatever a drone does. What it costs is reported instead, as the share of drone-time with no live order.

**9. With the station lost to all fifty drones, the central arm still "leads". How?** The row is custody in the
operator's picture over the whole run. Inside the window both arms hold 0.0137 and differ by nothing; from its end
they differ by −0.0007 ± 0.0004, within two. So the −0.0015 ± 0.0007 is mostly the lead of the first 300 s, when
every order arrived. It is the weakest of question 1's cells, at 2.2 standard errors, and says nothing about the cut.

**10. What would it take to see the auction win?** Against the central arm, orders that arrive and are worse than the
auction's own choice: a link that charges for a 2 kB message, a picture stale enough to mislead, a round too slow at
scale. Where orders do not arrive the central arm is the auction, by construction. Against the two arms without the
auction, work that appears during a cut (a vehicle that arrives, a custodian that is lost, a fleet scarce enough that
an unnamed vehicle goes unwatched) and a measure that can see it. None of this is measured.

**11. Why keep a decentralized design at all, then?** Three reasons, none a claim that the auction is better. First,
the study centralized one function. In every arm, the controller alone included, each drone still tracks, fuses,
reports and divides the search without the station, and that is what kept the vehicles watched through every cut.
Second, the repository measures a case where a drone's own decision is the whole difference: v0.2's Stranded, where
a team behind terrain is heard again in 100 of 100 seeds by a climb that no order asks for and in 0 of 100 without
it, custody in the operator's picture 0.942 against 0.018 (`check-reconnect.json`, `check-reconnect-none.json` in
`docs/perf/m2c/`). A controller cannot order a climb from a drone it cannot reach, though that is no comparison with
one: the controller with the climb was never designed. Third, a controller alone has no rule for a vehicle its
cut-off drones lose until an order arrives, and these worlds give that nothing to do. What v0.3 does show is
narrower: in these dense scenes, allocating custody by auction held no more than the station's exact assignment.

**12. What is the weakest part of the study?** That its primary measure cannot see what questions 2 and 3 ask about
until a cut is over, in worlds where nothing is lost during one. The answer to them is true and narrow. Next is
question 4: a lead of a third of a point of custody in the operator's picture, its cause narrowed and not found.

## 12. Try it

```bash
cargo test -p skein-autonomy assignment && cargo test -p skein-autonomy --test central   # the solver; the arms' rules
./target/release/skein run --scenario scenarios/cut-off.json --seed 1 --team-watch true --allocation central --fallback none
node tools/metrics/why-decentralized.mjs --sample    # two steps run again in every arm, and the readings re-derived
```

**Read a null yourself.** From `ideal_baseline.by_seed.custody` in `sweep.json`, compute decentralized minus central
on seeds 1 to 20 and then on 1 to 60, each with its standard error and 2.8 times it: §9's second failure.

## Since this note

Since v0.3.2 every arm reads another node's reference to a track by position, so every run of every arm is another
run, and the study was run again whole on 2026-11-25
([identity design note](../specs/2026-11-24-identity-under-scarcity.md); the study's
[design note](../specs/2026-11-22-why-decentralized.md), its fourth addendum and "The fourth reading, read").

The reading this note describes is kept, byte for byte, as `sweep-third.json`: it is the `sweep.json` of `4bef17a`. So
every figure under "The note says" can still be read from a file. `sweep.json` now holds the fourth reading, and the
column "What holds now" is read from it, by a script, unless another file is named. Files are in
`docs/perf/why-decentralized/` unless a path is given. Differences are paired by seed ± the standard error of the
mean, seeds 1 to 60, as in the note.

| The note says | Where | What holds now | File and key | Last held at |
|---|---|---|---|---|
| "the controller leads by a third of a point even on a perfect network" | §1, the headline; §8, "Question 1" | The lead is not shown in any of the fourteen settings. The team is ahead in none, and all fourteen differences are still below zero, from −0.0001 to −0.0056. On the ideal channel decentralized minus central is −0.0002 ± 0.0012. Sixty seeds could only just have shown a lead of the old size (the cell could have shown 0.0035, and the lead was 0.0032), so what carries the result is the paired change, +0.0030 ± 0.0013, and the team's rise, +0.0025 ± 0.0009. (2026-11-28: of the two the rise is what is shown; the change passed a test that could be relied on to show only 0.0037 or more, and the note's dated line at its head says what follows.) The headline's other two clauses hold: the team holds more in no setting, and where drones are cut off the three arms with a controller are not told apart | `sweep.json` and `sweep-third.json`, `ideal_baseline.by_seed.custody` and each point's `by_seed.custody` | `4bef17a` |
| `sweep.json` is "the last reading"; the design note has "three addenda" | Sources, and wherever the note names `sweep.json` | `sweep.json` is the fourth reading. The reading the note means is `sweep-third.json`. The design note has four addenda | `sweep-third.json` | `4bef17a` |
| Across seeds custody has a standard deviation of 0.039 and the paired difference one of 0.008, so unpaired "would have needed about 45 times the seeds" | §5, "A paired difference" | 0.038 and 0.010: about 33 times | `sweep.json`, `ideal_baseline.by_seed.custody` | `4bef17a` |
| At Cut Off's 120 s each for itself reads 0.0005 ± 0.0002 below the controller alone | §5, "Many cells" | 0.0004 ± 0.0004 below: within two standard errors. Still a description cell | `sweep.json`, Cut Off's point at 120 s, `by_seed.custody` | `4bef17a` |
| The fourteen rows: each arm's custody, decentralized minus central, its standard errors and the seeds on each side | §8, the first table | Every row moved. Ideal channel: 0.8346, 0.8348, 0.8348 and 0.8348; −0.0002 ± 0.0012; 0.1 standard errors; 31 seeds lower and 29 higher. No row's difference is beyond two standard errors. The largest is at k = 30, −0.0056 ± 0.0034, which is 1.7. The study's design note sets all fourteen rows of the two readings side by side | `sweep.json`, `ideal_baseline` and `families[].points[]`, `by_seed.custody` | `4bef17a` |
| "Question 1: no, at no step", and "the central arm is higher beyond two standard errors in every one" | §8, under the first table | No, at no step, still. And the central arm is higher beyond two standard errors in none. The two are not told apart at any step | The same | `4bef17a` |
| The lead is "0.15 to 0.81 of a point, and two points at k = 45" | §8, "Question 1" | The differences are 0.01 to 0.56 of a point, the largest at k = 30, none beyond two standard errors | The same | `4bef17a` |
| Against its own undisturbed step the gap widens in Cut Off (−0.0031 ± 0.0015 at 240 s) and at k = 45 (−0.0156 ± 0.0063) and closes at k = 50 (+0.0033 ± 0.0017) | §8, "Question 1" | −0.0006 ± 0.0015, −0.0024 ± 0.0064 and −0.0000 ± 0.0017: none beyond two standard errors | `sweep.json`, each point's `by_seed.custody` against its family's first point | `4bef17a` |
| By what the team watches, decentralized minus central is within two standard errors at every setting, −0.0015 to −0.0031 | §8, "Question 1" | Within two at every setting, as it was: −0.0010 to +0.0004 | `sweep.json`, `by_seed.watched` | `4bef17a` |
| The eight claim cells of questions 2 and 3, and what each could have shown | §8, the second table | k = 15: −0.00004 ± 0.00006 and −0.00005 ± 0.00005, each could have shown 0.0002. k = 30: −0.00019 ± 0.00015 and +0.00024 ± 0.00014, 0.0004. k = 45: −0.00105 ± 0.00070 and +0.00091 ± 0.00070, 0.0020. k = 50: −0.00087 ± 0.00070 and +0.00084 ± 0.00070, 0.0020. All eight are within two standard errors, as before, and the answer to both questions is as before. The cells at k = 45 and 50 are wider than they were | `sweep.json`, the third family's points, `by_seed.custody` | `4bef17a` |
| Inside the window custody is the same in the three arms with a controller to four decimals at k = 15, 30 and 45 (0.8474, 0.7988, 0.5196) | §8, "How to read cells this tight" | The same to within 0.0001: 0.8413, 0.8414 and 0.8413; 0.7890 in all three; 0.5001, 0.5002 and 0.5002 | `sweep.json`, those points' `measures.inside_the_window.share` | `4bef17a` |
| After the heal no two of the three differ by more than 0.0012 at any k, each within two standard errors, in cells that could have shown 0.0005 to 0.0033 | §8, the same paragraph; §11, question 5 | By no more than 0.0042 (each for itself against the controller alone at k = 45), each within two standard errors, in cells that could have shown 0.0006 to 0.0079 | `sweep.json`, `measures.after_the_window` | `4bef17a` |
| Central minus controller alone is within two standard errors at every setting | §8, the same paragraph | At every setting but one. At k = 45 it reads −0.00014 ± 0.00007, which is 2.01 standard errors. It is a description cell and no claim rests on it | `sweep.json`, `measures.over_the_run.contrasts.central_minus_controller_alone` | `4bef17a` |
| With the station lost to every drone, custody across the four arms is 0.7159 to 0.7177 in the 10 s before the cut, 0.0137 to 0.0139 inside the window, 0.9775 to 0.9813 in the first 10 s after it and 0.9880 to 0.9892 from its end | §8, "The station lost to every drone" | 0.7163 to 0.7176, 0.0136 to 0.0139, 0.9765 to 0.9823 and 0.9858 to 0.9894. By its 10 s bins the picture holds about a third in the cut's first 10 s, under 0.01 in every bin after that until the heal, and is back in the first 10 s after it | `sweep.json`, the point at k = 50, `by_10s.custody` and `measures` | `4bef17a` |
| The team's watch over the run, with the cut against without: the decentralized team's the same on all 60 seeds, the central arm's −0.0007 ± 0.0004, each for itself's −0.0039 ± 0.0013, the controller alone's +0.0011 ± 0.0005 | §8, the same paragraph | The decentralized team's is the same on all 60 seeds, as before. The central arm's moves by −0.0002 ± 0.0003, each for itself's by −0.0049 ± 0.0016 and the controller alone's by +0.0015 ± 0.0006, the last two beyond two as before | `sweep.json`, the point at k = 50, `measures.watched_over_the_run.against_undisturbed` | `4bef17a` |
| Watched by the team inside the window, three contrasts at k = 30, 45 and 50, "by up to a point and a half" | §8, the third table | In the table's order. k = 30: −0.0105 ± 0.0028, −0.0046 ± 0.0020, +0.0059 ± 0.0023. k = 45: −0.0141 ± 0.0044, −0.0042 ± 0.0021 (within two), +0.0099 ± 0.0039. k = 50: −0.0166 ± 0.0042, −0.0048 ± 0.0020, +0.0117 ± 0.0037. The arm whose drones take no new slot still watches the most, by up to 1.7 points. Central minus each for itself is now beyond two at all three. Description, as before | `sweep.json`, `measures.watched_inside_the_window.contrasts` | `4bef17a` |
| Drone-time with no live order: 0.09 % and 0.15 % where every order arrives; Cut Off 2.3 to 14.8 % over the run and 25.50 to 29.25 % inside the window; the third family 9.8, 19.5, 29.2 and 32.4 % and 28.88, 57.75, 86.63 and 96.25 %; under the source 15.9 to 17.6 % at 900 s | §4, "The lapse"; §8, "Drone-time with no live order" | Unchanged to the digits shown, but for the source: 16.0 to 17.5 % at 900 s | `sweep.json`, `without_live_order` | `4bef17a` for the last figure |
| Bytes a drone-second: the decentralized team about 765 on the ideal channel and 1,199 to 1,339 on the radio; the central arm 1.2 to 2.4 % more on the radio and 3.8 % more on the ideal channel; the station's stream from 69 to 1,998 bytes a second; the assignment 1.1 to 1.9 kB a second | §8, "Bytes" | About 926 and 1,339 to 1,500: a claim is 16 bytes longer, and the runs differ too. The central arm 1.4 to 2.5 % more on the radio and 4.0 % more on the ideal channel. The station's stream from 69 to 1,997. The assignment 1.1 to 1.9 kB a second: unchanged | `sweep.json`, `bytes_per_drone_second` and `station_bytes_per_second` | `4bef17a` |
| On 60 seeds the baseline reads −0.0032 ± 0.0011, and −0.0042 ± 0.0012 on seeds 21 to 60 alone "(`sweep.json`, `ideal_baseline.by_seed`)" | §9, the second failure | Those are `sweep-third.json`'s. `sweep.json` reads −0.0002 ± 0.0012, and −0.0003 ± 0.0014 on seeds 21 to 60 | `ideal_baseline.by_seed.custody` | `4bef17a` |
| The scripted disruption cost either arm at most 0.0087 of custody (`loss_reading`) | §9, the fourth | At most 0.0073: the decentralized team at Cut Off's 360 s, −0.0073 ± 0.0013 | `sweep.json`, Cut Off's `loss_reading` and `measures.over_the_run.against_undisturbed` | `4bef17a` |
| The ring rule's effect: the central arm with it (`sweep-second.json`) minus the arm without (`sweep.json`); and the first reading's ten steps read the same in every seed | §9, the sixth | Both are comparisons with the central arm of the third reading, and both hold against `sweep-third.json`. The central arm of `sweep.json` reads by position and is another arm | `sweep-second.json`, `sweep-first.json`, `sweep-third.json` | `4bef17a` |
| "Why the controller leads is not isolated" | §10; §11, question 4 | A cause was found. With every arm reading a claim by position the lead is not shown, and by the rule set before the run that is the first of four outcomes: names that had diverged account for the lead, as far as sixty seeds can show. The exact assignment, the absence of hysteresis and lease, and one fused picture are still not separated, and with no lead shown there is nothing to separate them by | The study's design note, "The fourth reading, read"; the v0.3.2 study note, §8 | `4bef17a` |
| On the undisturbed Cut Off run about 0.0044 of the 0.0048 accrues between 120 and 540 s; the review's counts of how often each arm was outbid and of drone-time on custody duty; what the review ruled out | §11, question 4 | On that run the whole difference is now −0.0001. The review's figures were measured on the old arms and not again | `sweep.json`, Cut Off's point at 0 s, `by_10s.custody` | `4bef17a` |
| "A slot the order gives nobody is let go at once", 4 to 8 times a run, nearly all a vehicle the station holds under another name; to be lifted by "names reconciled between the station and the fleet" | §10 | A drone now takes each slot of the station's order for one of its own tracks by position, and the station does the same with the slot a heartbeat reports (v0.3.2 study note, §4). Names are not reconciled. The count was not made again | `crates/skein-autonomy/src/central.rs` | not measured again |
| The claim cells could have shown 0.0001 to 0.0008 | §11, question 5 | 0.0002 to 0.0020 | `sweep.json`, the third family's points | `4bef17a` |
| With the station lost to all fifty, both arms hold 0.0137 inside the window and differ by nothing; from its end they differ by −0.0007 ± 0.0004; the −0.0015 ± 0.0007 over the run is the weakest of question 1's cells, at 2.2 standard errors | §11, question 9 | Over the run the difference is −0.0001 ± 0.0008, which is 0.1 standard errors: there is no lead here to account for. Inside the window the two hold 0.0136 and 0.0137; from its end they differ by −0.0005 ± 0.0003, within two | `sweep.json`, the point at k = 50, `measures` | `4bef17a` |
| Stranded: heard again in 100 of 100 seeds by a climb and in 0 of 100 without it, custody 0.942 against 0.018 | §11, question 11 | 100 of 100 and 0 of 100, as before. Custody 0.945 against 0.019 | `docs/perf/m2c/check-reconnect.json` and `check-reconnect-none.json`, `censored` and `custody_mean` | `325a67b` |
| "allocating custody by auction held no more than the station's exact assignment" | §11, question 11 | It still holds no more. It is no longer shown to hold less | `sweep.json` | `4bef17a` |
| "Next is question 4: a lead of a third of a point of custody in the operator's picture, its cause narrowed and not found" | §11, question 12 | A cause was found and the lead is not shown. What is weakest in that finding is the v0.3.2 study note's to say (its §11, question 8) | The v0.3.2 study note | `4bef17a` |
| From `sweep.json`, decentralized minus central on seeds 1 to 20 and on 1 to 60, each with 2.8 times its standard error | §12, "Read a null yourself" | The exercise as written is on `sweep-third.json`: −0.0013 ± 0.0019, which could have shown 0.0054, and −0.0032 ± 0.0011. On `sweep.json` the same sums give +0.0001 ± 0.0024, which could have shown 0.0068, and −0.0002 ± 0.0012, which could have shown 0.0035 | `ideal_baseline.by_seed.custody` in each file | `4bef17a` |
| A heartbeat at most 1.0 s old; 27.8 % of the vehicles not yet found when a window opens; Cut Off at 0 s and the contested family at 0 s equal in all 72 bins; the three arms with a controller on one state digest in 60 of 60 seeds where every order arrives | §3; §8; §10 | Unchanged | `docs/metrics/valley-watch.json`, `evaluation.picture_age.heartbeat.max_s`; `sweep.json`, `opening_reading`, `by_10s`, `seeds_where_the_controller_arms_are_one_run` | holds |
