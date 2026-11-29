# v0.3.2 Identity under scarcity: study note

A study note explains one piece of work well enough to explain and defend it: the idea, the key equations and rules,
the tuning, the measured results, and where each piece breaks. This one covers v0.3.2 on the branch `identity-claims`
at `4eee2ed`. Line numbers in code links are the tree's after the merge with `main` (`ac62861`), which split the
evaluator, the auction, the resolver and the engine's `sim.rs` into modules and moved their unit tests to `tests.rs`
files beside them. The [design note](../specs/2026-11-24-identity-under-scarcity.md) holds the design and its four
addenda. The four-arm study's rerun is in the fourth addendum of
[that study's design note](../specs/2026-11-22-why-decentralized.md) and in its section "The fourth reading, read".
The [release note](../releases/v0.3.2-identity.md) lists what was built.

**How to use it.** Read a section, open its code links, run its test, then answer §11's questions aloud before reading
the answers. Read §6 and §8 with the order of the commits beside you: what was written down before what was run is
most of what there is to defend.

**Sources.** Every figure names its file, and every figure from a JSON file was read from it by a script. Bare file
names: `before.json`, `after.json`, `gate.json`, `tuning.json`, `radio-probe.json` and `contested-probe.json` are in
`docs/perf/identity/`; `sweep.json` (the fourth reading) and `sweep-third.json` in `docs/perf/why-decentralized/`;
`resolve.rs`, `auction.rs`, `central.rs` and `custody.rs` in `crates/skein-autonomy/src/`; `evaluator.rs` in
`crates/skein-engine/src/`, with the identity count's own types in `evaluator/identity.rs`. The unit tests of
`resolve.rs`, `auction.rs`, `evaluator.rs` and the engine's `sim.rs` are each in the `tests.rs` of the folder of that
name (`resolve/tests.rs`); `central.rs` and `custody.rs` keep theirs. "The design note" is this slice's, and "the
study's design note" is the four-arm study's.
A code such as `1b6545d` is a commit on the branch. One mark flags a figure that no committed file or command
reproduces: *(review)*, measured by a review on a probe that was not kept, and quoted here from the design note. No
claim rests on one.

**Terms.** They are the M2 spec's (§13), as [`IdentitySummary`](../../crates/skein-engine/src/evaluator/identity.rs#L464) writes
them out. A *name* is a track's identity, the pair `(origin, seq)` that one node gave it. An estimate *stands for* the
true vehicle nearest it when that vehicle is at most 50 m away, and for none otherwise. A drone is *on duty* on a
vehicle when its duty is custody or hand-over of a slot of a track and its own estimate of that track stands for the
vehicle. It is a *custodian* when the duty is custody. A vehicle is *duplicated* on a tick when two of its custodians
share a slot index. An *episode* is a run of consecutive duplicated ticks of one vehicle, and it is *over 30 s* when
it lasts more than 300 ticks. "Custody" with no qualifier is custody in the operator's picture, against the truth.

## 1. The idea

> A drone claims a custody slot under its own name for the slot's track, and names differ from drone to drone. So two
> drones could hold one vehicle under two names and never contend for it: each read the other's claim as a claim on
> something else. On Valley Watch every one of twenty seeds had such a hold lasting more than 30 s, and the longest
> ran 1,039 s of a 1,200 s run. v0.3.2 puts a position in the claim. A claim says where its author holds the track,
> and every reader takes it for one of its own tracks by where it is, with the name as evidence between vehicles close
> together. The count of the fault was committed before anything decided differently, the gate's eight rows were
> written before the rule was built, and the rule's constants were fixed on other seeds before the gate's were read.
> The gate passed, read once: no seed has a duplicate over 30 s, at fifty, sixteen or twelve drones. Duplicates do
> not start less often, and with gaps under a round bridged they start more often. They are short. Every run of every
> arm changed, so the comparison with a central controller was run again whole. The team's custody rose, and that is
> shown. On the study's sixty seeds the controller's lead of a third of a point is no longer seen in any setting, the
> team is ahead in none, and all fourteen differences keep the controller's sign. On those seeds, that the repair
> accounts for the lead was the likely reading and not settled: the test of the lead's change could be relied on to
> show only a change larger than the whole lead, the team's custody had been read on forty of the sixty seeds before
> the rule for reading was written, and a review's runs on other seeds gave a smaller change. So the cell was read
> again on 480 seeds nothing had read, by a rule committed first. The lead was there before the repair,
> 0.0030 ± 0.0004 of custody. It fell by 0.0023 ± 0.0004, and what remains, 0.0007 ± 0.0004 on the controller's
> side, is not shown where 0.0010 could have been: on a perfect network the repair accounts for the lead, to within
> what those seeds can show. With the station lost to 30 of the 50 drones the controller is shown ahead on the code
> as it stands, by 0.0051 ± 0.0015, and what the team itself watches is not shown to differ there.

**Why now.** The design note gives three reasons, each written before the rule was built (`614a1d2`).

1. **A scarce fleet makes it the first thing that matters.** At fifty drones a wasted custodian costs little, because
   a searcher is always passing. The review of the scarce-fleet pilot counted, at twelve drones, 0.65 of a drone on a
   vehicle another already holds under another name while 2.65 of the twelve vehicles had no drone on them *(review)*
   (design note, "Why now"; the review is reported in the
   [scarce-fleet note](../specs/2026-11-23-scarce-fleet.md)'s addendum). This slice commits the count.
2. **No comparison of the arms can be read until it is fixed.** A station that assigns over one picture carried 0.03
   of such a drone *(review)*. Any question that sets the auction against the controller measured this first.
3. **It was a candidate for what v0.3 left open.** The controller led the auction by a third of a point of custody
   even on a perfect network, and v0.3 narrowed the cause and did not find it. One side deciding over one picture and
   the other over names that have diverged is a mechanism for that. It was written as a prediction before it was
   tested (§8).

## 2. The fault

**Why names diverge.** A track's identity is `(origin, seq)`: the node that started the track and that node's own
counter ([`TrackId`](../../crates/skein-model/src/msg.rs#L30)). Nothing hands names out to the team. Fusing reports
pulls names together, since the lower public identity survives a fusion, but it does not finish the job:

- two drones that find one vehicle before either hears the other have two names for it until their reports meet;
- each side of a partition names new tracks by itself (`resolve.rs`, the module comment);
- the station keeps a track 30 s after its last report and a drone 15 s, so a vehicle lost and found again has a new
  name in the fleet and its old one at the station (`central.rs`, the module comment);
- a pass that exchanges two tracks at one node, or a report fused into the wrong track, leaves one name standing for
  two vehicles at two drones.

How common it is, before the fix, on the gate's cell: on a mean tick 1.61 of the twelve vehicles stand under two or
more names, and 1.00 names stand for two vehicles (`before.json`, `cells[0].mean.vehicles_under_two_names` and
`names_on_two_vehicles`).

**What the auction did with them.** A claim named its slot `(track identity, index)` and nothing else. A reader set
the claim against its own slot of that identity. Two things followed, and M1b's study note describes both (§6):

- *One vehicle, two names.* Drone A holds vehicle V as X. Drone B holds V as Y. B reads A's claim on X, finds no claim
  on its own slot of Y, bids for it and wins. V has two custodians, and the auction, which agrees slot by slot, sees no
  conflict.
- *Two vehicles, one name.* B's track X is another vehicle. B takes A's claim on X for a claim on that vehicle, so
  the two contend for one slot though they are on two vehicles. Where both halves meet, on a pair whose names are
  crossed between two sides, one vehicle keeps two custodians and the other is left with none
  (`crates/skein-engine/tests/heal_convergence.rs`, the module comment).

Two unit tests state the two halves on the code as it is now:
`two_claims_on_one_vehicle_under_two_names_contend_for_the_readers_one_slot` and
`two_claims_on_two_vehicles_under_one_name_do_not_contend` (`auction/tests.rs`). Through the brain's own decisions:
`a_drone_does_not_claim_a_vehicle_a_teammate_holds_under_another_name`,
`a_custodian_is_outbid_by_a_claim_on_its_vehicle_under_another_name` and
`a_claim_under_the_drones_own_name_on_another_vehicle_does_not_take_its_slot`
(`crates/skein-autonomy/tests/custody.rs`).

**What two custodians under two names cost.** A drone, for as long as the episode lasts. The vehicle is watched
either way, so the cost is not in that vehicle's custody. It is in what the second drone was not doing. On the gate's
cell before the fix, on a mean tick (`before.json`, `cells[0].mean`):

| Figure | Before | Key |
|---|---|---|
| Drones on duty on a vehicle whose slots are already filled, a drone handing over included | 0.850 | `on_duty_beyond_slots` |
| Custodians beyond a vehicle's slots | 0.815 | `surplus_custodians` |
| Of those, on a vehicle its custodians hold under two or more names (an upper bound on what the names cost) | 0.753 | `surplus_custodians_under_two_names` |
| Episodes over 30 s, a seed | 4.55 | `duplicate_over_30s` |
| The longest episode in any seed | 1,039 s | `duplicate_longest_s` |

Every one of the twenty seeds had an episode over 30 s (`gate.json`, `rows[0].pairs`).

**How long it had been known.** M1b measured it on M1's code, Valley Watch seeds 1 to 3: 24 of 655 episodes of two
slot-0 custodians on one vehicle lasted more than 30 s, the longest 552.0 s; they covered 7.4 % of the three runs'
vehicle-ticks, and in 98.6 % of those ticks the collision was between nodes
([M1b study note](m1b-search-and-custody.md), §6). The M2 spec designed the answer, claims that carry a position
([M2 spec](../specs/2026-09-28-m2-contested-design.md), §5.2), and gave it a gate (§13). It was put off. This slice
builds §5.2 as designed, with the departures §4 and §5 list.

## 3. The count, and why it came first

**What is counted.** In the evaluator, the only code that sees the truth, on the state at the end of each tick
([`Evaluator::identity`](../../crates/skein-engine/src/evaluator.rs#L954),
[`names`](../../crates/skein-engine/src/evaluator.rs#L1013)):

- duplicate-custody episodes, those over 30 s, their vehicle-ticks and the longest: the spec's gate figure;
- the same episodes with a gap of less than one allocation round bridged
  ([`Bridged`](../../crates/skein-engine/src/evaluator/identity.rs#L69));
- custodians beyond a vehicle's slots, and drones on duty beyond them with a drone handing over included;
- vehicles with no drone on duty, over the run and from each vehicle's first attended tick;
- names on two vehicles and vehicles under two names, one sample a tick.

Nothing reads the count back. `skein check-identity` prints it for each seed and gates nothing.

**Why it was built and committed first.** Three reasons.

1. *A "before" cannot be made afterwards.* It is a reading of one commit's behaviour. Once the auction changes, the
   runs cannot be made again from the new code. So the count went in first, as a step that changes no decision: by
   the design note, 24 runs across the scenarios and arms were byte-equal on the two builds but for the final digest
   and the new section, and a recount written from the spec's text agreed with the evaluator's on 100 runs.
2. *The gate needs something fixed to pair against.* `before.json` names the commit it was read on (`93c947e`, its
   `code_commit`), and `tools/metrics/identity.test.mjs` pins its SHA-256, so the file the gate pairs against cannot
   change unseen. `node tools/metrics/identity.mjs --check` refuses to remake it now that the code has moved on.
3. *It could be reviewed alone.* A review of the count found four gaps in it as the "before" of a gate, each closed
   on the old code before anything decided differently (design note, first addendum): a drone handing over was in
   neither figure, though hand-over is where the loser of a contended slot goes; the gate's figure moved with the
   tick-by-tick mapping, since a pass can cut one episode in two; the vehicles with no drone on duty were mostly
   vehicles not yet found (1.84 of 1.93 a tick: `before.json`, `cells[0].mean.unattended_vehicles` less
   `unattended_from_first_attended`); and the first file set the arms side by side at scarce fleets, which the
   scarce-fleet note had kept unread. The bridged episodes, the drones on duty with hand-over included and the count
   from first attended are the answers to the first three. The two cells of the fourth were dropped from the file and
   stay in the history at `4def35d`.

**The cells.** `before.json` and `after.json` each hold seven cells of Valley Watch, twenty seeds a cell, run from
launch to the scenario's end (`cells[i].role`, `arm`, `drones`, `seeds`):

| | Role | Arm, channel | Drones | Seeds |
|---|---|---|---|---|
| 0 | the gate's | decentralized, ideal | 50 | 1 to 20 |
| 1 | reported | central, ideal | 50 | 1 to 20 |
| 2 | reported | decentralized, ideal | 16 | 101 to 120 |
| 3 | reported | decentralized, ideal | 12 | 101 to 120 |
| 4 | reported | decentralized, radio | 50 | 1 to 20 |
| 5 | tuning | decentralized, ideal | 50 | 21 to 40 |
| 6 | tuning | decentralized, ideal | 12 | 201 to 220 |

The smaller fleets take seeds above 100 so that the scarce-fleet study's own, 1 to 60 on Cut Off's world at those
sizes, stay unread. The count's cells hold no custody or watch figure at sixteen or twelve drones, and nothing of the
central arm there. On the study's seeds no such figure was computed anywhere in this slice. On the pilot's seeds, 101
to 110 of that world, one was seen once: the pilot's `--check` was run on the changed arms on 2026-11-25 and printed
the team's watch at each fleet size before it compared anything. Nothing was kept
([the scarce-fleet note](../specs/2026-11-23-scarce-fleet.md), its line of 2026-11-28).

**What the count costs.** About 0.03 ms of a browser tick of 2.0 ms: 1.978 ms before the count and 2.009 ms with it on
Valley Watch (contested), each the best of five in one session (`docs/perf/identity/wasm-tick-before.json` and
`wasm-tick.json`, `entries[0].meanTickMs`). That measures the count. The rule's own cost in the tick was not measured
apart (§10).

## 4. The rule

**What a claim carries.** A claim on a slot gains the claimant's own estimate of where the slot's track is, at the
tick the claim is made ([`Claimed`](../../crates/skein-model/src/msg.rs#L61),
[`CustodyBrain::claimed`](../../crates/skein-autonomy/src/custody.rs#L308)). It is 16 bytes. A claim that withdraws
carries none. A claim is stored and passed on as its claimant made it, and a drone's rename of one of its own tracks
moves its own claim and no other drone's ([`ClaimTable::rename`](../../crates/skein-autonomy/src/auction.rs#L165)).
Before this slice a rename rewrote every stored claim on the old name, another drone's too. Whether another drone's
name and one's own are one vehicle is now what the position decides, each round.

**Resolving a reference** ([`Reader::resolve`](../../crates/skein-autonomy/src/resolve.rs#L99),
[`distance2`](../../crates/skein-autonomy/src/resolve.rs#L76)). A reference is a name, a position p_c and the tick
t_c it was made on. The reader holds tracks with state x = (e, n, v_e, v_n) and covariance P, predicted to its own
tick t. With τ = (t − t_c) × 0.1 s, positive for a reference made in the past:

- **Comparison tick.** The reader's track is taken back to the reference's tick along its velocity, and its
  covariance with it, plus process noise over the time between:

$$
\hat p = \begin{pmatrix} e - \tau v_e \\ n - \tau v_n \end{pmatrix}, \qquad
S = \left[ F P F^{\top} \right]_{\text{pos}} + \left( \frac{q\,|\tau|^3}{3} + \sigma_c^2 \right) I, \qquad
F = \begin{pmatrix} I & -\tau I \\ 0 & I \end{pmatrix}
$$

  The position block is, element by element, `P[i][j] − τ (P[i][j+2] + P[i+2][j]) + τ² P[i+2][j+2]` for i, j in
  {0, 1}, which is how the code writes it. q is the tracker's process noise, 10 m²/s³. So σ_c covers the claimant's
  error alone and not the claim's age: the age is in the q term. It is the filter's own prediction read backwards
  (`a_track_is_compared_where_it_was_at_the_claims_tick`).
- **Distance.** d² = (p_c − p̂)ᵀ S⁻¹ (p_c − p̂).
- **Gate.** A track is a candidate when it is confirmed and d² ≤ g. The gate is on the distance alone
  (`the_gate_is_on_d2_alone_and_holds_at_its_edge`).
- **Cost.** d², plus m when the reference names another identity than the track's. A name is evidence between
  vehicles close together, and position decides between vehicles apart
  (`between_two_gated_tracks_the_name_decides_near_and_the_position_far`).
- **Resolution.** The gated track of least cost, a tie going to the lower identity. References resolve one by one,
  so several may resolve to one track.

The three constants are σ_c = 10 m, m = 4.0 and g = 18.42
([`CLAIM_SIGMA_M`](../../crates/skein-model/src/params.rs#L474) and the two lines under it). §5 says how each was
fixed.

**What a resolution is** ([`Resolved`](../../crates/skein-model/src/view.rs#L244),
[`Reader::slot`](../../crates/skein-autonomy/src/resolve.rs#L123)):

| Result | When | The claim is set against |
|---|---|---|
| `Resolved::Track(id)` | some confirmed track gates it | the reader's slot of that track, at the claim's own index |
| `Resolved::Unknown` | no track gates it, and none of the reader's bears its name | the slot under the claimant's name, as in M1 |
| `Resolved::Elsewhere` | no track gates it, though one of the reader's bears its name | none of the reader's slots. It is kept and passed on |

`Elsewhere` is a departure from the spec, which leaves every unresolved claim under its identity. Where the reader
holds a track of that name and the claim's position fell outside its gate, the claim is about another vehicle by the
reader's own evidence. Left under its name it would be read as a claim on the wrong vehicle, which is the fault this
slice is for (`a_claim_under_the_readers_name_for_another_vehicle_is_set_against_none`).

**How two custodians now meet.** The claims a round set against one slot contend: the highest bid stays, a tie going
to the lower drone id ([`contend`](../../crates/skein-autonomy/src/auction.rs#L56),
[`ClaimTable::winners`](../../crates/skein-autonomy/src/auction.rs#L112)). The winners are keyed by the reader's own
slots. So A's claim on X and B's own claim on Y land on B's one slot for V, B sees that it is outbid or that it
outbids, and the loser hands over by the make-before-break rule the auction always had. The contest is the auction's
as it was: the higher bid, the hysteresis, the hand-over. What changed is the slot the claims are compared on.

**One function, three readers.** The fairness rule of the comparison is that no arm resolves by a rule of its own.
Every reader goes through `Reader::resolve`:

1. a drone reading a teammate's claim: [`ClaimTable::read`](../../crates/skein-autonomy/src/auction.rs#L89), from
   the drone's allocation [`round`](../../crates/skein-autonomy/src/custody.rs#L560), at the claim's tick;
2. a drone reading the station's order: [`Order::winners`](../../crates/skein-autonomy/src/central.rs#L284) resolves
   each of the station's slots by the station's position for it, at the tick the station made the order. The drone's
   own slot is not resolved: the station gave it that slot
   (`a_drone_hands_over_to_the_holder_the_station_names_under_another_name`, and
   `a_slot_the_station_names_as_the_drone_names_its_own_is_not_its_own_on_another_vehicle`, in
   `crates/skein-autonomy/tests/central.rs`);
3. the station reading the slot a drone's heartbeat reports:
   [`assign_within`](../../crates/skein-autonomy/src/central.rs#L104) resolves the reported slot, by the drone's own
   position for its track at the heartbeat's tick, to a track of the picture, and the holder's bonus goes to that
   track's slot (`the_slot_a_heartbeat_reports_is_placed_at_the_heartbeats_tick`).

Readers 2 and 3 are the central arm's two places that matched by name what they should match by position. They need
no new bytes: the station's assignment already carried its estimate of every slot's track, and a heartbeat already
carried the drone's estimate of the track it holds. A fourth call,
[`ClaimTable::lapsed_on`](../../crates/skein-autonomy/src/auction.rs#L142), reads a lately expired claim for a
decision record's reason and changes no decision.

**What the evaluator adds for the rule.** Each claim a round read is set against the truth, as the rule read it and
as its name alone would have read it in the same run
([`Evaluator::resolutions`](../../crates/skein-engine/src/evaluator.rs#L1075),
[`ResolutionSummary`](../../crates/skein-engine/src/evaluator/identity.rs#L394)). A claim is *right* when it lands on a track
of the reader's that stands for the claimant's vehicle, *wrong* when that track stands for another, and *missed* when
it lands on none while the reader holds a confirmed track that stands for that vehicle. And a transfer is counted
apart when the claim it displaced named another track than the taker's own for the slot
([`displaced_another_name`](../../crates/skein-engine/src/evaluator.rs#L272)): before the rule that take was a plain
win.

**What else moved with it.** The saved state and the claim's encoding changed, so the snapshot format is 13
(`SNAPSHOT_FORMAT`, `crates/skein-engine/src/sim/persistence.rs`) and every digest moved. Parity has 16 cases, one of
which resumes inside an open duplicate (`tools/parity/cases.txt`, `crossing-open-duplicate`). The bytes moved too: a drone
gossips its own claim and the winning claims it knows once a second, each now 16 bytes longer. Every message a node
sends, a drone-second, on the ideal channel under the decentralized team: 765 bytes in the third reading of the
four-arm study and 926 in the fourth (`ideal_baseline.bytes_per_drone_second.decentralized` in `sweep-third.json` and
`sweep.json`). The two readings differ in behaviour as well as in the claim's size, so that is what the slice cost in
bytes and not a measurement of the 16 alone.

## 5. Tuning: the three constants

| Constant | Value | Where | Where it comes from |
|---|---|---|---|
| σ_c, the claimant's error an axis | 10 m | `custody.claim_sigma_m` | The grid below. The spec proposed 20 m |
| m, the cost of another identity, in units of d² | 4.0 | `custody.claim_mismatch` | The grid below: the chosen point has the spec's value |
| g, the gate on d² | 18.42 | `custody.claim_gate` | The grid below: the chosen point has the spec's value |
| 50 m for "stands for"; 300 ticks for "over 30 s" | | `ON_VEHICLE_M`, `LONG_EPISODE_TICKS` | The M2 spec's §13; M1b measured with the same 50 m |
| 5 s lease; 1 s round; 10 s order life | | `custody.lease_s`, `round_period_s`, `central::ORDER_LIVE_TICKS` | As they were. They bound how old a reference can be when it is read |

**How the three were chosen, and when.** The rule for choosing was written into the design note before the rule for
resolving was built (`d6ce1ee` before `1f68ee0`):

- a grid of 27 points: σ_c of 10, 20 and 30 m, m of 0, 4 and 9, g of 9.21, 13.82 and 18.42;
- two tuning cells, where anything may be read: fifty drones on seeds 21 to 40 and twelve on seeds 201 to 220. No
  seed of the gate's;
- a point's figure: of the claims resolved rightly, wrongly or missed, the share that is wrong or missed, taken in
  each cell and averaged over the two;
- the spec's point (20 m, 4, 18.42) is kept if its figure is within a twentieth of the lowest. Otherwise the point
  chosen is, among those within a twentieth of the lowest, the one with the fewest resolved wrongly.

The figure is about claims, read against the truth. Custody is not in it, and no arm with a controller is in either
tuning cell.

`tuning.json` holds the 27 points, read on `460e085`, and the choice computed from its own counts (`points[]`,
`choice`):

| Point: σ_c, m, g | Wrong or missed | Resolved wrongly |
|---|---|---|
| (30 m, 0, 18.42), the lowest figure | 0.384 % | 67,871 |
| (10 m, 4, 18.42), chosen | 0.393 % | 63,522 |
| (20 m, 4, 18.42), the spec's proposal | 0.411 % | 69,143 |

Over the grid the figure runs from 0.384 % to 0.511 %. Read by name, as the code read claims before, the same claims
in the chosen point's runs are wrong or missed 6.3 % of the time (`figure_by_name`).

Four things about this choice that a reviewer should hear from the author:

1. **The rule's sentence admitted two readings, and which one holds was settled after the grid had been seen.**
   "Within a twentieth of the lowest" does not say a twentieth of what. As a twentieth of the lowest figure, the
   proposed point is 6.8 % above the lowest and is not kept; eight points are within the margin, and of them
   (10 m, 4, 18.42) resolved the fewest wrongly (`choice.within`, `choice.chosen`). As a twentieth of the share, five
   claims in a hundred, all 27 points are within the margin and the proposed point is kept (`choice.absolute`). The
   first reading was taken, because the second can keep nothing out. The file gives both.
2. **When that was settled it was known which point looked better on the rehearsal.** The gate's rows were read on
   the tuning cells as a rehearsal that chooses nothing. The chosen point holds all eight on the fifty-drone cell,
   and the proposed point fails row 7, with 1,278 transfers against a limit of 1,269 (`points[].cells[0].rehearsal`).
   The reading of the sentence does not rest on that. The ruling should be weighed knowing both.
3. **The choice is inside the seeds' noise.** By the review's bootstrap over seeds, a point's figure has a standard
   error of about 8.5 % of itself, and the proposed point's figure over the chosen point's has a 95 % interval of
   0.975 to 1.124 *(review)*. The rule picked a point. The figure does not tell the chosen point from the proposed
   one.
4. **What does tell 10 m from 20 m is outside the figure, and not all of it favours 10 m.** Claims whose claimant's
   track stood for no vehicle when the claim was made are in none of right, wrong or missed. At fifty drones they
   are read 12,049, 29,606 and 39,281 times at 10, 20 and 30 m, as means over the nine points of each: a wider gate
   keeps such a claim in play. Row 5 after, at fifty drones, reads 0.051, 0.062 and 0.069 over the same nine points,
   against 0.099 before. At twelve drones it runs the other way, 0.518, 0.497 and 0.486, and the chosen point reads
   0.561 against the proposed point's 0.476, with 0.710 before.

**The constants were fixed before the gate was read.** They are applied in `04192a4`, which holds the one value that
changed, the tests that assert it and the moments it moved. The code was then fixed at `1b6545d`. Three changes after
the review change what the code does (a bound on the age `lapsed_on` reads, the count beside row 7, and σ_c), and two
checks show they moved nothing the gate reads: the points (20, 4, 18.42), (10, 4, 18.42) and (30, 0, 18.42) were run
again at `85d26e2` and the scenario as committed at `1b6545d`, and each equalled `tuning.json` in every count, figure
and rehearsal row (design note, second addendum).

**What the constants mean on the ground.** These are arithmetic on the formula for a track with 4 m of position error
and 3 m/s of velocity error an axis, the track of `resolve.rs`'s unit tests (`resolve/tests.rs`). They are not measurements.

| | A fresh claim | A claim 5 s old, the lease | An order 10 s old |
|---|---|---|---|
| S, an axis | 16 + 100 = 116 m² | 16 + 225 + 417 + 100 = 758 m² | |
| The gate reaches, √(g S) | 46 m | 118 m | 280 m to 300 m (`central.rs`, `Order::winners`) |
| A name outweighs position under √(m S) | 21.5 m | 55 m | |

The spec's 20 m gave about 86 m and about 40 m in the first column. On static worlds with exact detections the
last row's first figure was found by test: a pair whose names are crossed heals from 20.7 m apart and does not at
20.6 m (`crates/skein-engine/tests/heal_convergence.rs`: the property runs from 21 m and its comment records the two
figures; `at_20_m_a_claims_own_name_outweighs_its_position_unless_a_name_costs_nothing` pins 20 m and 21.5 m).

18.42 is the chi-square gate of two degrees of freedom at 99.99 % in name only. d² is taken with a claimant's error
of 10 m between estimates that differ by a few metres, so it is not chi-square distributed and no test says it is. It
is a constant that was tuned.

## 6. The gate

**The cell.** Valley Watch, ideal channel, fifty drones, decentralized, seeds 1 to 20. Each seed's "after" is paired
with its "before". For a figure, d is before less after on a seed, and with d̄ the mean of the twenty:

$$
\mathrm{SE} = \frac{1}{\sqrt{20}} \sqrt{\frac{\sum_s (d_s - \bar d)^2}{19}}
$$

**Eight rows, written before the rule was built** (`40c6976`; the rule's code is `1f68ee0`):

| | Figure | Rule |
|---|---|---|
| 1 | Duplicate-custody episodes over 30 s: the spec's gate | passes if d̄ − 2 SE > 0 |
| 2 | The same with gaps under one round bridged | passes if d̄ − 2 SE > 0 |
| 3 | Duplicated vehicle-ticks | passes if d̄ − 2 SE > 0 |
| 4 | Drones on duty beyond a vehicle's slots, hand-over included | passes if d̄ − 2 SE > 0 |
| 5 | Vehicles with no drone on duty, from first attended | fails if the mean rise − 2 SE > 0 |
| 6 | Custody in the operator's picture | fails if the mean fall − 2 SE > 0 |
| 7 | Custody transfers | fails if the twenty seeds' sum is more than 10 % above its "before" |
| 8 | Flips | fails if the sum is more than one a seed above its "before" |

The gate passes when all eight hold ([`GATE`](../../tools/metrics/identity-lib.mjs#L147),
[`gate`](../../tools/metrics/identity-lib.mjs#L210)). Row 1 is the spec's. Rows 2 to 8 are there because row 1 alone
can pass with the fault in place: the loser sits in hand-over, or two drones take turns on one vehicle (row 4); a
duplicate is broken for a tick at least every 30 s (rows 2 and 3); custodians give up their vehicles, so that fewer
are doubled and more are unwatched (rows 5 and 6); a claim resolved to the wrong one of two vehicles makes that
vehicle's custodian yield (rows 5 and 6); two custodians trade a slot back and forth (rows 7 and 8).

`node tools/metrics/identity.mjs --gate AFTER.json` computes the table. It was written, and tested on made-up readings
with a holding and a failing case for each row, while no "after" existed (`7e48293`; `tools/metrics/identity.test.mjs`).

**The order of work.** The rule was built at the spec's constants, tuned on the tuning cells, and reviewed by a
reviewer held to the same seeds. The design note's second addendum then wrote down the constants, seven things the
rule does not do, what was expected of the gate, and what had been seen of the gate's seeds: five tests of the suite
that stood on moments of seeds 1, 8, 13 and 16 had failed on their premises, and the churn counts of two partial runs
were printed in those failures and seen by the implementer of that step. The six other gates were run and passed. The
code was fixed at `1b6545d` on 2026-11-25. Only then was the "after" read: once, in one pass over the seven cells, on
`2cb1ecc`, whose code is `1b6545d`'s. `after.json` and `gate.json` were committed as they came (`5f144c1`), before
anything else was run or changed. Had it failed, that was to be the report, and a second attempt was to be a new
addendum read on seeds 41 to 60.

**The gate passes: all eight rows hold** (`gate.json`, `passed` and `rows[]`; a seed's mean unless a sum is said):

| | Figure | Before | After | Mean d | SE | By its rule |
|---|---|---|---|---|---|---|
| 1 | Episodes over 30 s | 4.55 | 0 | 4.55 | 0.70 | d̄ − 2 SE is 3.15: holds |
| 2 | The same, gaps under a round bridged | 3.00 | 0 | 3.00 | 0.45 | d̄ − 2 SE is 2.09: holds |
| 3 | Duplicated vehicle-ticks | 8,666 | 664 | 8,002 | 1,422 | d̄ − 2 SE is 5,158: holds |
| 4 | Drones on duty beyond slots, a tick | 0.850 | 0.106 | 0.743 | 0.122 | d̄ − 2 SE is 0.499: holds |
| 5 | No drone on duty, from first attended, a tick | 0.086 | 0.046 | 0.040 | 0.006 | it fell: holds |
| 6 | Custody | 0.8330 | 0.8357 | −0.0027 | 0.0016 | it did not fall: holds |
| 7 | Transfers, the twenty seeds' sum | 1,193 | 1,155 | | | fails above 1,312: holds |
| 8 | Flips, the twenty seeds' sum | 36 | 39 | | | fails above 56: holds |

Every one of the twenty seeds had an episode over 30 s before, and none has one after. The longest duplicate in any
seed was 1,039 s and is 7.5 s; with gaps under a round bridged, 1,199.9 s and 13.5 s (`before.json` and `after.json`,
`cells[0].mean.duplicate_longest_s` and `duplicate_bridged_longest_s`).

**What stands beside the rows, with no rule.**

- **Duplicates do not start less often, and they are short.** The cell has 105.2 duplicate episodes a seed before and
  105.2 after (105.15 and 105.2: `cells[0].mean.duplicate_episodes`). Of the team's six cells that count falls beyond
  two standard errors on one, the fifty-drone cell the constants were chosen on, 119.25 to 111.35 (`cells[5]`). With gaps under a round bridged it has 82.5
  before and 88.0 after (`duplicate_bridged_episodes`), a rise of 5.5 with a standard error of 1.5, which is 3.7
  standard errors: by that count they start more often. The same count rose at sixteen drones, 63.55 to 72.8, by 3.1
  of its standard errors, and on the radio channel, 81.8 to 87.65, by 3.2 (cells 2 and 4); at twelve drones and on
  the two tuning cells its rise is within two. So two drones still win one slot in the same round at least as often as
  they did. What changed is how long that lasts: 8,666 duplicated vehicle-ticks a seed became 664, about 6 ticks an
  episode. A result that says duplicates are gone is wrong, and so is one that says they start no more often.
- **Row 7's 76.** 76 of the 1,155 transfers after are from a claim under another name (`gate.json`,
  `beside_row_7.after`). They are takes that were plain wins before, which the "before" could not count. Without them
  the "after" has 1,079. The design note said before the read that row 7 counts part of the repair, kept the row as
  written, and said that a failure of row 7 alone would be a failure.
- **Custody's rise is not shown on twenty seeds.** Row 6 asks only that custody not fall. It rose by 0.0027, which is
  1.7 of its standard errors. By the standard rows 1 to 4 are held to, that is not a rise. §8 reads it on sixty.
- **Row 5 as a rate.** From its first attended tick a vehicle has no drone on duty for 0.46 % of its ticks, where it
  had none for 0.86 % (the mean of the seeds' shares, from each seed's `unattended_vehicles` in the two files).
- **The other churn**, the twenty seeds' sums (`cells[0].custody.seeds[].churn`): rapid transfers 675 and 678,
  sub-second 234 and 226, same-tick 146 and 116, chains 7 and 8. Flips rose by three, a third of a standard error.
- **Claims resolved** (`after.json`, `cells[0].resolutions`). Of the 13,245,004 read on the gate's cell, 0.385 % are
  wrong or missed by the rule, and 6.12 % read by name. 770,771 of them, 5.8 %, are resolved rightly to a track
  under another name than the claim's: the claims the rule is for.
- **What was expected**, written before the read: rows 1 to 4 fall as on the tuning cell, row 5 does not rise, and
  custody moves by about a tenth of a point. Rows 1 to 4 fell as there. Row 5 fell, by six of its standard errors.
  Custody moved by 0.27 of a point.
- **The two gates that waited.** Two of CI's gates read custody on seeds the identity gate reads, so they were run
  after it and not before: `check-custody` on Valley Watch reads 0.8357 against its floor of 0.80
  (`docs/perf/m2b/custody.json`, `mean`), and the contested gate's quiet arm passes on each of the radio channel's
  twenty seeds (`docs/perf/m2b/check-interference-quiet.json`).

## 7. The other cells, and the jamming probe

Each seed is paired with its "before". A number in brackets is the mean fall over its standard error. All from
`before.json` and `after.json`, by cell.

| Decentralized, ideal channel | Sixteen drones, seeds 101 to 120 (cell 2) | Twelve drones, seeds 101 to 120 (cell 3) |
|---|---|---|
| Episodes over 30 s, a seed | 4.85 → 0 | 3.25 → 0 |
| Seeds of twenty with one | 18 → 0 | 17 → 0 |
| Duplicated vehicle-ticks | 7,791 → 483 | 5,676 → 315 |
| Longest duplicate in any seed | 628.6 s → 7.1 s | 616.2 s → 9.3 s |
| Drones on duty beyond slots, a tick | 0.762 → 0.061 | 0.502 → 0.038 |
| No drone on duty, from first attended, a tick | 0.446 → 0.237 (2.6) | 0.813 → 0.682 (1.4) |
| The same as a share of those ticks | 4.74 % → 2.43 % | 8.70 % → 7.27 % |
| Vehicles never attended, a seed | 0.25 → 0.20 | 1.25 → 1.00 |
| Claims wrong or missed: by the rule, by name | 0.440 %, 8.26 % | 0.448 %, 8.53 % |

| Fifty drones, seeds 1 to 20 | Decentralized, radio channel (cell 4) | Central, ideal channel (cell 1) |
|---|---|---|
| Episodes over 30 s, a seed | 5.00 → 0 | 0 → 0 |
| Seeds of twenty with one | 19 → 0 | 0 → 0 |
| Duplicate episodes of any length, a seed | 105.6 → 104.8 | 86.2 → 71.3 (2.1) |
| Duplicated vehicle-ticks | 9,576 → 660 | 390 → 354 |
| Longest duplicate in any seed | 1,039 s → 7.5 s | 14 s → 14 s |
| Drones on duty beyond slots, a tick | 0.912 → 0.108 | 0.077 → 0.059 |
| No drone on duty, from first attended, a tick | 0.089 → 0.046 (5.8) | 0.113 → 0.083 (3.7) |
| The same as a share of those ticks | 0.89 % → 0.46 % | 1.13 % → 0.82 % |
| Claims wrong or missed: by the rule, by name | 0.404 %, 6.50 % | 0.328 %, 1.95 % |

- **Scarce fleets.** The repair is as whole at sixteen and twelve drones as at fifty: no episode over 30 s on any
  seed. A fleet of sixteen had 0.76 of a drone a tick on a vehicle whose slots were filled, and has 0.06, and a
  vehicle once found goes without a drone about half as often. At twelve that last figure falls by 1.4 of its
  standard errors, which does not show a fall. No custody or watch figure was computed at these fleets on the study's
  seeds, and the count's cells hold none. On the pilot's seeds the team's watch was printed once and not kept (§3).
  What the freed drones do for the watch is the scarce-fleet study's to read, on a new pilot.
- **The radio channel** reads as the ideal one does.
- **The central arm changed.** It had no episode over 30 s and has none. Its vehicles once found go without a drone
  less often, and it has fewer short duplicates. It reads by the same rule, as the fairness rule requires, so it is
  another arm now, and that is why the four-arm study was run again whole (§8).
- **Names are not shown to converge, and the rule was not built to make them.** Vehicles under two names a tick are
  1.61 before and 1.53 after on the gate's cell, 1.77 and 1.53 at sixteen drones, 1.55 and 1.42 at twelve
  (`mean.vehicles_under_two_names`). The largest of those falls is 1.1 of its standard errors. On the twelve-drone
  tuning cell the figure rose, 0.84 to 1.02, by 1.0 (cell 6). On the fifty-drone tuning cell it fell, 2.15 to 1.64, by
  1.7, and the other count there, names on two vehicles, fell from 1.33 to 0.91, by 2.2 of its standard errors
  (cell 5, `mean.names_on_two_vehicles`). That is the one figure of the fourteen, two counts on seven cells, beyond
  two, and it is on the cell the constants were chosen on. On the gate's cell names on two vehicles are 1.00 and
  0.91, a fall of 0.4 of a standard error. So the files show names a little fewer in six cells of seven and a
  convergence in none that was not tuned on. The rule takes a name as evidence, so names that stay apart cost it
  something.

**The rule mends what is heard.** The gate is on the ideal channel, where a claim is read within a second of being
made. Two probes read the rule off it, on seeds 21 to 40 at fifty drones, with no rule and no part in the choice of
the constants.

- *The radio channel* (`radio-probe.json`): 0.429 % wrong or missed by the rule against 0.432 % on the ideal cell
  (`figure`, `ideal.figure`), and 7.4 % by name; no episode over 30 s on any of the twenty seeds; rows 3 to 5 at 705,
  0.116 and 0.055, against 691, 0.115 and 0.055 on the ideal cell. The count has no reading by a claim's age, and this
  cell reads so nearly like the ideal one that it may hold few old claims. It shows the rule is not broken on the
  radio's path. It does not measure it at 5 s.
- *With the jammers on* (`contested-probe.json`, `paired[]`; the "before" half is a reading of `d6ce1ee`, the last
  commit before the rule, and the "after" half of `bf4f952`, whose code is the gated code's):

  | | Figure | Before | After |
  |---|---|---|---|
  | 1 | Episodes over 30 s | 14.15 | 7.65 |
  | 2 | The same, bridged | 11.80 | 7.15 |
  | 3 | Duplicated vehicle-ticks | 23,372 | 14,104 |
  | 4 | Drones on duty beyond slots, a tick | 4.04 | 2.69 |
  | 5 | No drone on duty, from first attended, a tick | 0.104 | 0.052 |

  Row 1's mean fall is 6.50 with a standard error of 1.16. The claims that are read there are resolved as well as on
  the quiet channel: 0.52 % wrong or missed by the rule, 14.5 % by name (`after.figure`, `after.figure_by_name`). The
  fall is about the whole of the fault on the ideal channel on the same seeds (6.05), and what remains is about what
  the jammers add to the "before" (14.15 against 6.05). The reading the design note offers is that what remains is
  custodians that do not hear each other's claims, which no way of reading a claim can mend. That is an inference
  from these sums. The count does not say whether a duplicate's two custodians heard each other.

So the gate measures the repair where every claim is heard. Under jamming about half of the long duplicates remained
on this probe, and that belongs beside the result wherever the result is given.

## 8. The four-arm study, run again

**Why it ran again.** The study's own rule is that when an arm changes, every arm runs again. All four arms read a
reference by position now, the three with a controller through readers 2 and 3 of §4. The third reading is kept as it
was measured, as `sweep-third.json` (`70cf891`).

**The prediction**, in the identity design note before the fix was built (`614a1d2`): the decentralized team's custody
rises, and the controller's lead over it at the undisturbed settings is smaller than a third of a point. And: "If the
lead is unchanged, diverged names were not its cause, and that is the finding."

**The rule for reading it, set before the run** (`218d692`, the study's fourth addendum). A third of a point is what
the lead was, so "smaller than a third of a point" would hold to the letter if nothing moved. It is read as a change:

- *The cell.* Valley Watch on the ideal channel, seeds 1 to 60, by custody in the operator's picture over the run.
- *The rise.* Each seed's decentralized custody in the new reading less the same seed's in the third. Shown if the
  mean is above two of its standard errors.
- *The lead.* Each seed's decentralized minus central in the new reading, less the same seed's in the third. Shown
  smaller if that mean is above two of its standard errors, larger if below minus two, and otherwise not shown to
  have moved.
- *Four outcomes, each with its meaning written down:* smaller with what remains within two standard errors of zero;
  smaller with a lead remaining; not shown to have moved; larger.

The addendum also said what was already known, and so no prediction: the identity gate had read twenty of the
study's sixty baseline seeds, and there the team's custody rose by 0.0027 with a standard error of 0.0016. The study's
tool had not been run on the new code, in whole or in sample.

That list was short, and the study's design note now says so (its correction of 2026-11-28). The tuning of the
identity rule had read the team's custody at the chosen constants on the same cell at seeds 21 to 40: the
rehearsal's row 6 in `tuning.json`, whose twenty "after" values are the fourth reading's on those seeds, seed for
seed. So when the rule for reading was written the team's custody on the new arms was known on forty of the cell's
sixty seeds, 1 to 40, and the controller's on none. On those forty the team's rise is 0.0019 ± 0.0009, which is 1.98
of its standard errors: the test of the rise stood a hair under its bar on two thirds of its data when the bar was
set. The team's custody over the run on Cut Off's seeds 1 to 20, with the cut and without, two of the study's
settings, had been read too, when M2a's paired arms were made again (`31a1660`).

**The run.** Once, whole, 3,360 runs, at `70cf891`. Its files were committed as they came (`1a4e2ee`), before anything
was written about them.

**The outcome**, at the cell the rule names (`sweep.json` and `sweep-third.json`, `ideal_baseline.by_seed.custody`):

- *The rise.* The team's custody was 0.8321 and is 0.8346. Seed by seed the rise is 0.0025 ± 0.0009, which is 2.9
  standard errors. A rise is shown. Twenty seeds did not show one. Sixty do.
- *The lead.* Decentralized minus central was −0.0032 ± 0.0011 and is −0.0002 ± 0.0012. Seed by seed its change is
  +0.0030 ± 0.0013, which is 2.3 standard errors. The lead is shown smaller.
- *What remains* is within two standard errors of zero. The team is higher in 29 seeds and lower in 31.

By the rule that is the first of the four outcomes. What the reading shows is narrower than the outcome's name: the
team's custody rose, and a lead is no longer seen on these sixty seeds. That names which had diverged account for the
lead was the likely reading and was not settled by these sixty seeds; it has since been read again on others, below.
This note first said they did, "as far as sixty seeds can show", and
the study's design note said the comparison "had been measuring that fault". The design note has withdrawn that
sentence (its correction of 2026-11-28), and this note follows it.

**How far that is.** Five things must be said with the result when it is given in full.

1. *On sixty seeds the controller's lead is no longer seen in any setting, the team is ahead in none, and all
   fourteen differences keep the controller's sign.* The result is not "the auction matches the controller", and it
   is not "no difference". In these scenes a difference is not shown at the sizes the cells could show.
2. *The null alone would not carry it.* A cell could have shown, four times in five, a difference of 2.8 of its
   standard errors. On the ideal channel that is 0.0035, and the lead it had was 0.0032. Sixty seeds could only just
   have shown a lead of the old size.
3. *The test of the lead's change was the weaker of the two.* Its standard error is 0.0013, so by the same measure it
   could have shown a change of 0.0037, which is more than the whole lead. Had the repair removed all of the lead,
   the test would have shown it about two times in three. It passed at 2.3 standard errors. The rise, at 2.9, is
   what the reading shows.
4. *Forty of the sixty seeds were not unread.* On seeds 1 to 40, where the team's custody was known before the rule
   was written, the lead's change is +0.0016 ± 0.0014. On seeds 41 to 60 it is +0.0060 ± 0.0027, and the rise there
   is 0.0039 ± 0.0019. Most of the change the rule read is on twenty seeds, and they are the twenty that had not been read: the reading
   beforehand is not what carries it.
5. *On other seeds a review found less.* The review of this reading ran the rule's cell on both codes on 120 seeds
   that no document named. Those runs were not committed then and are no reading of this study (they have been made
   again since and are in `replication.json` under `seen`, kept apart from the reading). The design note's
   correction of 2026-11-28 reports them, and is the source for this: the rise came again, +0.0021 ± 0.0006; the
   lead on the old code was half the size, −0.0016 ± 0.0007; and its change was +0.0014 ± 0.0008, which by the rule
   is the third outcome, a rise shown and the lead not shown to have moved. The central arm did not fall there, so
   the arm compared against was not made worse. With the study's sixty, 180 seeds give +0.0019 ± 0.0007, which is
   2.8 standard errors, on a pool that holds the seeds the lead was found on: it is no test, and the correction
   says so.

So the cell was read again on both codes, and the fourteen settings on the new one, on seeds nothing had read, by a
rule in an addendum committed before the tool that made the runs existed.

**Read again on other seeds** (2026-11-29;
[`replication.json`](../perf/why-decentralized/replication.json), and
[the study's design note](../specs/2026-11-22-why-decentralized.md#the-fifth-reading-read) has it whole). Seeds 3001
to 3480, which no tool, test, scenario or note had named. The cell ran on both codes, the old one built from
`4bef17a`. With the fourteen settings and the review's seeds it is 8,760 runs, made once.

| Custody in the operator's picture | Mean ± standard error | By the rule | The cell could have shown |
|---|---|---|---|
| The rise | +0.00322 ± 0.00035 | shown | 0.00097 |
| The lead before | −0.00295 ± 0.00040 | shown, the controller's | 0.00113 |
| The lead's change | +0.00230 ± 0.00045 | shown | 0.00125 |
| What remains | −0.00065 ± 0.00037 | not shown | 0.00103 |

That is the first of the addendum's five outcomes: the repair accounts for the lead, to within what the cell can
show, on seeds the lead was not found on. It answers the doubts above that were about the seeds and the test. The
lead was no accident of the sixty seeds it was found on: it reads 0.0030 where they gave 0.0032. The test of its
change is no longer the weaker one: the change is 5.1 standard errors. And no seed of these had been read for
anything.

It does not say the lead is gone. What remains is on the controller's side at 1.8 standard errors, and a lead of
its own size is smaller than 480 seeds could have shown. With the two seeds left out where the team is furthest
ahead it would read 2.1 and be the second outcome, the repair accounting for part of the lead. The lead fell by
less than the team rose because the central arm's custody rose too on these seeds, by 0.00092 ± 0.00032, which the
sixty seeds had not shown.

And one setting now tells the arms apart. With the station lost to 30 of the 50 drones, which the addendum named
for a claim before the run, the controller is shown ahead: −0.00509 ± 0.00154 on 240 seeds. By what the team itself
watches the two are not told apart there (+0.00135 ± 0.00102, where 0.00284 could have been shown). The other
twelve settings are description, and the table below is still the sixty seeds'.

**The fourteen settings, in short.** Decentralized minus central, custody in the operator's picture over the run,
paired by seed ± its standard error, seeds 1 to 60; the last column is the fourth reading's difference less the
third's, seed by seed (`families[].points[].by_seed.custody` in the two files). The study's design note has the whole
table, with each arm's custody and the seeds on each side.

| Setting | Third reading | Fourth reading | Its change |
|---|---|---|---|
| Ideal channel | −0.0032 ± 0.0011 | −0.0002 ± 0.0012 | +0.0030 ± 0.0013 |
| Cut Off, 0 s (k = 0) | −0.0048 ± 0.0019 | −0.0001 ± 0.0020 | +0.0047 ± 0.0023 |
| Cut Off, 60 s | −0.0052 ± 0.0018 | −0.0012 ± 0.0021 | +0.0040 ± 0.0023 |
| Cut Off, 120 s | −0.0050 ± 0.0016 | −0.0019 ± 0.0022 | +0.0032 ± 0.0024 |
| Cut Off, 240 s (k = 15) | −0.0079 ± 0.0020 | −0.0007 ± 0.0025 | +0.0073 ± 0.0028 |
| Cut Off, 360 s | −0.0081 ± 0.0021 | −0.0007 ± 0.0026 | +0.0075 ± 0.0029 |
| Contested, 0 s | −0.0031 ± 0.0011 | −0.0002 ± 0.0012 | +0.0029 ± 0.0014 |
| Contested, 150 s | −0.0036 ± 0.0011 | −0.0002 ± 0.0013 | +0.0034 ± 0.0014 |
| Contested, 300 s | −0.0038 ± 0.0011 | −0.0002 ± 0.0013 | +0.0036 ± 0.0014 |
| Contested, 600 s | −0.0041 ± 0.0011 | −0.0002 ± 0.0013 | +0.0039 ± 0.0014 |
| Contested, 900 s | −0.0038 ± 0.0011 | −0.0002 ± 0.0013 | +0.0037 ± 0.0014 |
| Station lost to k = 30 | −0.0078 ± 0.0027 | −0.0056 ± 0.0034 | +0.0023 ± 0.0038 |
| Station lost to k = 45 | −0.0204 ± 0.0062 | −0.0025 ± 0.0059 | +0.0180 ± 0.0067 |
| Station lost to k = 50 | −0.0015 ± 0.0007 | −0.0001 ± 0.0008 | +0.0014 ± 0.0006 |

- In the third reading the central arm was higher beyond two standard errors in all fourteen settings. In the fourth
  it is in none, and the team is higher beyond two in none.
- All fourteen differences are still below zero, from −0.0001 to −0.0056. Fourteen settings of one world on one set
  of seeds are not fourteen findings, and a sign in every one of them is not nothing either. No claim is made from
  it.
- The change is beyond two standard errors in eleven of the fourteen. It is not at Cut Off's 60 s and 120 s, nor at
  k = 30.
- **k = 30 was the least settled on sixty seeds.** With the station lost to 30 of the 50 drones it is the one setting
  where the team's custody is lower than it was (−0.0008 ± 0.0033), its lead is not shown to have moved, and what
  remains is the largest of the fourteen, −0.0056 ± 0.0034, which is 1.7 of its standard errors: sixty seeds cannot
  tell it from a real lead. The review ran sixty further seeds of that setting (made again since, and in
  `replication.json` under `seen`), and the design note's correction of 2026-11-28 reports them: −0.0052 ± 0.0032
  there, the same size again and within two standard errors by itself, and −0.0054 ± 0.0023 on the 120 together,
  which is beyond two on a pool that holds the sixty seeds this setting was picked out on. On those seeds a lead
  there was likely and not shown. On 240 seeds nothing had read it is shown, −0.00509 ± 0.00154 (above). By what the
  team itself watches the two arms do not differ on the 120 (+0.0002 ± 0.0015, the same correction), and are not
  shown to on the 240. "Not told apart in any setting" is true of sixty seeds.
- What a cell could have shown, at 2.8 of its standard errors, runs from 0.0023 at k = 50 to 0.0165 at k = 45.

**Arm by arm.** Each arm's custody in the fourth reading less the same seed's in the third.

- The decentralized team rose beyond two standard errors in twelve of the fourteen settings. It did not at Cut Off's
  120 s (+0.0029 ± 0.0017) or at k = 30.
- On these sixty seeds no arm with a controller is shown to have moved in any setting (on the 480 read since, the
  central arm's custody rose at the baseline, by 0.00092 ± 0.00032). The central arm's change is below zero in thirteen
  of the fourteen, from −0.0003 to −0.0062, each within two standard errors. At the baseline the lead fell by 0.0030,
  of which 0.0025 is the team's rise and 0.0005 is the central arm's fall, which is not shown.
- Where every order arrives the three arms with a controller still end on one state digest in 60 of 60 seeds
  (`seeds_where_the_controller_arms_are_one_run`), at the baseline and at each family's undisturbed step.

**Questions 1 to 3, by their own rules.** The fourth addendum fixed, before the run, how question 1's answer could
change: only if the team were ahead beyond two standard errors at more than one step of a family.

- *Question 1, does the team hold more than the central arm as disruption grows: on the study's sixty seeds, no, at
  no step, and the central arm leads at none.* The answer changes for no family. What changed is what the third reading said beside it. By what
  the team itself watches, as description, decentralized minus central is within two standard errors at every
  setting, as it was: −0.0010 to +0.0004, where the third reading had −0.0031 to −0.0015. That range moved, and the
  two ranges alone say more than the move bears. By that measure the change is beyond two standard errors at no
  setting, the largest being 1.7. At the rule's cell it is +0.0021 ± 0.0016, and most of it is the central arm lower,
  −0.0014 ± 0.0011, with the rest the team higher, +0.0006 ± 0.0010; the central arm's change is below zero in all
  fourteen settings (`by_seed.watched` in the two files; the design note's correction of 2026-11-28).
- *Questions 2 and 3, what a drone's own initiative buys and what coordinating buys beyond that: as before.* All
  eight claim cells are within two standard errors of zero, the largest of them 0.00105 ± 0.00070. The cells at
  k = 45 and 50 are wider than they were: they could have shown 0.0004 to 0.0008 and now could show 0.0020.

**What the fourth reading does not say.** It does not say the auction is as good as the exact assignment. It does
not say what the exact assignment, the absence of hysteresis or one fused picture is each worth: with no lead shown
there is nothing to separate them by. The reviews' figures on how often each arm was outbid, and on drone-time spent
on custody duty, were measured on the old arms and not again. And the third reading is not withdrawn. It is what
those arms did.

## 9. What a change of behaviour costs

The auction decides differently, so every run became another run. Every committed digest moved, and with the digests
every reading made on the old code, every test that stood on a moment of one run, every caption of the tour that names
a moment, and every picture in the README. The slice's rule for this was the one M2a used when it changed which
custodian keeps a vehicle: make each reading again by its own command, and find each moment again by its premise.
How that was done is part of what was built, and each commit's message says what it found.

**The readings, made again** (`9127668` to `e26ea41`).

- The thirteen per-scenario summaries under `docs/metrics/` (`9127668`), M2a's paired arms (`31a1660`), M2c's four
  reconnect arms, its order gate and its paired arms (`62aae08`), five files of gate output (`8e82515`), one report of
  alarm causes (`18c7766`), and the alert count with the event logs its tests read (`4a0041f`). Each by the command
  that makes it, each commit listing what moved before to after.
- **No gate's bound moved.** Stranded's reconnect is gated at a median of 20 s and a 90th percentile of 26 s, set from
  its first baseline, and reads 19.1 s and 23.3 s where it read 18.7 s and 23.1 s
  (`docs/perf/m2c/check-reconnect.json`, `median_s` and `p90_s`; the earlier reading is the file as `325a67b` holds
  it). The bounds are constants in CI.
- Four files were run again and came out byte for byte what was committed, so they were not touched (`8e82515`).
- Making one reading again found its tool stopping on its own assertion: it held a frame layer to the width the
  layer had before M2c added a column (`18c7766`).
- **Readings that cannot be made again are held to themselves.** `before.json` and `after.json` are pinned by their
  SHA-256, and `gate.json` is held to what `--gate` prints from the two (`2d985b3`). The jamming probe, which the
  design note first cited from no file, was committed with a `--verify-contested` of its own (`eb9bbe1`). CI's
  `parity` job runs the five `--verify` modes, none of which needs a run (`e26ea41`). The scarce-fleet pilot's
  `--check` refuses to run (`c84ae23`). A `--check` never writes: on this code it would run the pilot's seeds on
  another behaviour and print their reading before comparing, which it did once (§3). `--pilot` and `--behaviour`
  without `--check` do write, and until the review of this slice they did not refuse: a run would have put another
  behaviour's figures over the reading. Both now refuse either way, before anything is built, and tests pin the
  bytes of `pilot.json`, `behaviour.json` and `sweep-third.json` as they pin `before.json` and `after.json`. The
  jamming probe's "before" half is pinned too, and `--contested --before` no longer puts another in its place.
- **Records stay as written.** A study note of an earlier milestone is the record of what was read then. Five of
  them gained a dated line under the title and a table at the end, "Since this note", of what each figure reads now,
  its file and the commit that last held the note's figure (`e1ca54e` to `4e8784d`). The M1, M1b and v0.3 notes
  gained theirs after this note was first written, and the M1a note last, for the figures of its "Numbers to know"
  that `docs/metrics/` no longer gives.

**Tests, found again by premise.** A test that pins a moment of a run says, when it fails after a change of
behaviour, only that the moment is gone. Each such test was restated by what it is for, and the moment found again.

- Five tests on seeds the gate was to read failed on their premises when the rule was built. They were ignored, left
  so until the gate had been read, and then found again (`bf4f952`). One example: a test of the churn count needs a
  run that flips and chains. It stood on Valley Watch seed 13 and stands on seed 91, and a premise of it that had
  been a comment is now asserted.
- **Two release-only tests had failed unseen.** Seven tests are ignored in the debug run for their length, and no CI
  job ran them. Two failed on the new code and were found only by hand. One was a pinned count of Cut Off seed 1's
  takes. The pin went, and what it stood for is asserted on three seeds (`bf4f952`). The other asserted that the log
  names every win within a heartbeat period, with one stated exception. On the new seed 1 two wins are named late or
  never, each a win the station cannot place: no operator track stands near the drone's own estimate of the track it
  won. The kind is not new. A probe on seeds 1 to 20, not kept, found 8 such wins of 2,673 on this code and 9 of
  2,805 on the code before (`0305220`). The test now states that second exception by its premise and pins no count.
  A CI job of its own now runs the seven (`c5c805f`, the `release-only` job in `.github/workflows/ci.yml`).
- Eight tests of the default browser run failed on the new code. Six were found again by their premises in one
  commit (`72bb073`). The other two were left for a ruling and settled after it (`a3d8427`, `5cfb656`). One of the
  two is §10's label limit.

**The tour's scenes, found by a committed search.** The five scenes were first found by hand and by a search that
was not kept. `tools/tour/scenes.mjs` now states each step's premise in the engine's own record, searches seeds 1 to
20 of the step's scenario in order, and writes what it finds to `docs/perf/tour/scenes.json` (`47805c2`). The steps'
unit test holds every caption that names a moment to that file, and `--check` fails when a scene has moved. What
moved (`steps[]` in that file, and [the tour's design note](../specs/2026-11-20-guide-and-tour.md), its addendum of
2026-11-28):

- step 1 moved from Valley Watch seed 1 to seed 7, because seed 1 now confirms a duplicate track 6.5 s after its
  twelfth vehicle and shows a count the captions do not teach (`69e56ba`);
- step 2 moved from seed 9, which has no such handover left, to seed 5. It ends earlier than it did: on seed 5 the
  count the step teaches stands for 12.9 s after the handover and then reads otherwise for a tick, and no seed of 1
  to 20 holds it for the 33 s the step played on. Its last two captions are one now, on which the run stops (the
  tour's design note, the section after its addendum);
- step 3 did not change, and step 4 kept its times and changed what its last caption reads;
- step 5 keeps its seed, and its climb comes at 32.7 s where it came at 29.0 s (`climb_tick` 327).

CI's `parity` job runs the search again after the parity script (`4eee2ed`). Since the merge with `main` each step
opens from a checkpoint of the engine's state at its start (`web/tour/step-*.bin`). The same job builds the five
again and compares them byte for byte, because the page takes a checkpoint by its scenario, seed, inputs and the
engine's version string, and that string does not change when behaviour does.

**The README's pictures, made by a suite that asserts their alt text.** The five pictures had been captured by hand
on runs that no longer happen. `web/e2e/capture-readme.spec.ts` makes them now: each test opens the scene its
picture's alt text names, holds the page to what the alt text says is on it, and only then writes the file
(`9a66662`, `37a0f3e`). When one fails, the alt text and the assertion are rewritten together.

**The comparison, run again whole** (§8), with About and the README following the new file (`287b0c7`, `783035d`).

## 10. Limits

| Limit | Evidence | What would lift it |
|---|---|---|
| One scenario, twenty seeds a cell, every claim heard | The gate's cell is Valley Watch on the ideal channel (§6) | The same gate on another world. Not run |
| Under jamming about half of the long duplicates remain | `contested-probe.json`: 14.15 episodes over 30 s a seed before, 7.65 after. The gate does not reach there | First, a count that says whether a duplicate's two custodians heard each other. If §7's inference is right, no way of reading a claim mends the rest |
| Duplicates start at least as often as before | 105.2 episodes a seed before and after. With gaps under a round bridged, 82.5 and 88.0, a rise of 3.7 standard errors, and of 3.1 at sixteen drones (§6) | A rule that stops two drones winning one slot in one round. Not designed |
| Crossed names nearer than about 21 m are resolved by name, wrongly, for good | On static worlds a crossed pair up to 20.6 m apart leaves one vehicle with two custodians and the other with none. With 5 m of noise an axis, 35 m to 150 m is clean and 25 m to 35 m has later episodes of a round or less (`heal_convergence.rs`, its tests pin each) | The spec's §5.4, an identity's originator has authority over it. Not built |
| The gate reaches further the older the thing it places | 46 m fresh, 118 m at 5 s, 280 m to 300 m for an order at 10 s (§5; the last is pinned by `at_the_orders_age_limit_the_gate_reaches_nearly_300_m`). Computed, not measured. The radio probe does not measure the rule at 5 s (§7) | A reading of resolutions by a claim's age |
| Names are not shown to converge | Vehicles under two names: 1.61 to 1.53 on the gate's cell, no fall shown; a rise from 0.84 to 1.02 on the twelve-drone tuning cell. One figure of fourteen is beyond two standard errors, names on two vehicles from 1.33 to 0.91, on the fifty-drone cell the constants were chosen on (§7) | The spec's §5.4. Not built |
| An operator's order is still matched by name | The spec's §5.3 is not built. On Crossing seed 3, high priority on a name that stands for one vehicle at the station and another at a drone gives the name's second slot on both, over 400 m apart (`crossing_parity_inputs_change_the_digest_and_do_what_they_are_for`) | §5.3: a high-priority reference that carries the station's estimate |
| The tracker still lets a passing vehicle capture a track | Not in this slice. The rule makes the team recover when that leaves two custodians on one vehicle. It does not stop it | Association through a pass, a slice of its own |
| The constants' choice is inside the seeds' noise | §5, points 1 to 3. On the rehearsal the chosen point and the proposed one differ in row 7 alone | A larger tuning set. Not planned |
| On a perfect network the repair accounts for the controller's lead only to within what 480 seeds can show, and the controller is ahead with the station lost to 30 of the 50 drones | On seeds nothing had read (§8, "Read again on other seeds"): the lead before −0.00295 ± 0.00040, its change +0.00230 ± 0.00045, and what remains −0.00065 ± 0.00037, not shown where 0.00103 could have been. With the station lost to 30 of the 50, −0.00509 ± 0.00154 on 240 seeds, and what the team itself watches not told apart | About 1,200 seeds for a remainder of that size, under an addendum of its own. For the half point, arms that separate the exact assignment, hysteresis and the fused picture. Neither is planned |
| The scarce-fleet study is not run, and its pilot's seeds have been seen once | Its design note's addendum stops it, and its tool refuses `--pilot` and `--behaviour` on this code, with `--check` and without (§9). At sixteen and twelve drones this slice counts duties and computed no custody or watch on the study's seeds. On the pilot's seeds the team's watch on the changed arms was printed once, on 2026-11-25, and not kept (§3) | A second addendum that defines the family again, which says so and takes its new pilot on other seeds or says why not |
| What the count of resolutions covers | Every claim a drone's round read, in rounds under a live order too, where the reading decides nothing. Not the order's own resolutions at a drone, and not the station's of a heartbeat. The reading by name beside it is made inside the new run, and is not exactly what the old code read | A count at readers 2 and 3 |
| The rule's own cost in the tick is not measured apart | The count's is (§3). The M2c tick gate was read again on the merged tree and holds: 1.950 ms on Valley Watch (contested) against 3.0 ms, the best of five on 2026-11-28 (`docs/perf/identity/wasm-tick-merged.json`). The count's readings, 1.978 ms before it and 2.009 ms with it, were made on another day, and the three are within a day's spread of each other | The code before the rule and the code after it timed in one session |
| At T+05:10 of the default run an area's label is crowded out | Junction watch, a P1 area 70 px across at that fit with three drones inside, has no legal place for its label under design rule 4: all 56 places are refused. The smoke suite's swarm gate holds that by the solver's record of the frame, and holds the record to the candidate rule's count of places and to the frame's own geometry for each refusal it gives ([build notes](../specs/2026-09-29-m1-5-c2-frame-build-notes.md), the sentence dated 2026-11-28; `5cfb656`) | A place the rule allows, or a rule for an area smaller than its label. Not designed |
| The gated capture and readability suites of past milestones pin moments of runs that no longer happen | They are not in CI's default run and were not found again in this slice. Several of their tests fail on the code as it stands, by a run of the suites that is in no committed file | Each found again by its premise, as the default suite's were (§9) |
| Two release-only tests found again hold less than they did | The Cut Off test pinned seed 1's takes and transfers. It now asserts, on three seeds, that the regains after the heal name no previous holder and that some takes and not all are transfers, so a change in how many takes the log names passes it, a link's move logged as a take among them. The Valley Watch test exempts a win the station cannot place from being named within a heartbeat period, or at all, and asserts that seed 1 has one; how many there are is held by nothing. The figures 8 of 2,673 and 9 of 2,805 (§9) are from a probe on seeds 1 to 20 that was not kept, and no command gives them | The probe as a committed check with a bound on the share of such wins, and the link moves counted apart in the Cut Off test. Not done |
| What had been seen of the gate's seeds | Five tests' failures on seeds 1, 8, 13 and 16, and the churn counts of two partial runs, 100 s and 10 s of two runs' 1,200 s, printed in them (design note, second addendum). They bear on rows 7 and 8 alone | Nothing: it is stated |

## 11. Questions to be able to answer

**1. Did you tune the team until it matched the controller?** No, and the order of the commits is the evidence. The
prediction was written before the fix was built (`614a1d2`). The count and its "before" were committed before any
decision changed (first in `4def35d`; the file the gate pairs against was read on `93c947e`). The gate's eight rows
were written before the rule was built (`40c6976` before `1f68ee0`), and so was the rule for choosing the constants
(`d6ce1ee`). The constants were chosen on two cells of the decentralized team alone, by how claims resolved against
the truth: custody is not in that figure, no controller is in those cells, and none of their seeds is the gate's.
The code was fixed (`1b6545d`) before the gate's seeds were read, and the gate was read once (`5f144c1`). The rule
for reading the study was committed (`218d692`) before the study ran, and the study ran once (`1a4e2ee`). What was
not blind, in four parts. The reading of the sentence that chose 10 m over 20 m was settled after the grid had been
seen (§5). Five tests' failures touched the gate's seeds (§10). The team's custody had been read on forty of the
study's sixty baseline seeds before the study's rule was written: twenty by the identity gate, which the addendum
lists, and twenty by the tuning's rehearsal, which it did not (§8). And the scarce-fleet pilot's seeds were seen once
on the changed arms, by the implementer who made the readings again (§3). No controller's figure was read before
its rule, on any seed, as far as the committed files show. So the answer stands, and it is an answer about tuning:
it does not carry the sentence this note first drew beside it, that the repair accounts for the lead (§8). Up to
the study's run nothing under `crates/` changed but tests since the code was fixed
(`git diff 1b6545d 4eee2ed -- crates scenarios`). The merge with `main` after it moved code between files, and the
checks that hold the committed readings to the code pass on the merged tree (`tools/metrics/summaries.sh --check`,
`why-decentralized.mjs --sample`, `tools/tour/scenes.mjs --check`, the parity script).

**2. Why position, and not a shared global name?** A name here is `(origin, seq)`, given by each node alone. A name
the whole team shares needs someone to hand it out or a way to agree on it, and neither is there when it is needed:
each side of a partition names new tracks by itself. Position is something every node already has for every track it
holds, at the cost of 16 bytes a claim, and the central arm needed no new bytes at all. A name is still used, as
evidence: between two gated tracks the claim's own name is worth 4.0 in units of d². The spec's other half, an
identity's originator having authority over it (§5.4), is the part meant to stop a collided name circulating. It is
not built, and the count does not show names converging on any cell that was not tuned on (§7).

**3. What stops a claim resolving to the wrong vehicle, and how often does it?** Three things: the gate, which a
claim on a vehicle far away fails against every track; the cost of another name, which keeps a claim on its own
track between two vehicles close together; and `Elsewhere`, which sets a claim against no slot when it fails the gate
of the reader's own track of that name. How often it goes wrong, against the truth, on the gate's cell
(`after.json`, `cells[0].resolutions.by_rule`): of 13,245,004 claims read, 49,618 are resolved to a track that stands
for another vehicle and 1,355 are missed, which is 0.385 % of the claims resolved rightly, wrongly or missed. Read by
name the same claims are wrong or missed 6.12 % of the time. What a wrong resolution costs each time is not counted.
Rows 5 and 6 are there to catch it in sum, a custodian yielding to a claim that was not on its vehicle, and both
moved the repair's way. The known hole is two vehicles nearer than about 21 m whose names are crossed (§10).

**4. Why did custody rise so little if duplicates fell so much?** Because a duplicate wastes a drone and not a
vehicle. The doubled vehicle was held either way. What the fix frees is 0.74 of a drone a tick out of fifty
(`gate.json`, row 4), in a fleet where a searcher is always passing. Where it shows is in vehicles left with no drone
after they were found: 0.086 of a vehicle a tick became 0.046 (row 5). A fall of 0.040 of twelve vehicles is a third
of a point of the vehicle-ticks, which is the size of the rise in custody, 0.27 of a point on these twenty seeds and
0.25 on sixty. The two are different measures, one by the drones' own duties and one in the operator's picture, so
that is a comparison of sizes and no more. Whether the freed drone is worth more at twelve drones is what the
scarce-fleet study asks. This slice computed no custody there on the study's seeds, and kept none from the pilot's
(§3).

**5. Is "no difference" a finding or a lack of power?** At the baseline, close to a lack of power, and the note says
so. The cell could have shown 0.0035 and the old lead was 0.0032. A reader shown only "−0.0002 ± 0.0012" should not
conclude the lead is gone. What is a finding is the rise: on the same sixty seeds the team's custody rose by
+0.0025 ± 0.0009. The difference moved by +0.0030 ± 0.0013, which passed the rule, on the weaker test: it could be
relied on to show only a change of 0.0037 or more, and the lead was 0.0032 (§8). On the 480 seeds read since, the
cell could have shown 0.0010 and reads 0.0007 on the controller's side: still not "no difference", and no longer a
null the size of the old lead. For questions 2 and 3 the answer is
the v0.3
note's: the cells are tight, and the measure cannot see what a cut-off drone does until the cut is over.

**6. The central arm changed too. Is the comparison still fair?** It is the fairness rule that changed it: one rule
for resolving by position, shared in code, so that no arm resolves by a rule of its own. The alternative, the team
reading by position and the station by name, would have left the controller with the fault of §4's readers 2 and 3
and credited the team with it. What the change did to the arm is reported: on the identity count its vehicles once
found go without a drone less often (0.113 to 0.083 a tick), and in the study its custody is not shown to have moved
in any setting (−0.0005 ± 0.0009 at the baseline). On the 480 seeds read since, its custody at the baseline rose, by
0.00092 ± 0.00032 (§8). The three arms with a controller are still one run where every
order arrives, in 60 of 60 seeds. The two arms that read no claim after a lapse gain nothing from the rule there, by
their definitions.

**7. What would change your mind?** About the repair: an episode over 30 s on the ideal channel on seeds not yet
read, or row 5 or row 6 going the wrong way on another world. About the comparison this note first named two
things: the lead back beyond two standard errors on new seeds, or k = 30's −0.0056 holding up on more seeds, which
would say a lead remains where thirty drones lose the station. A review then ran other seeds, and by the design
note's correction of 2026-11-28 the second came again in size and not beyond doubt: sixty further seeds gave
−0.0052 ± 0.0032 at k = 30, within two standard errors by themselves and beyond two with the study's sixty. At the
rule's cell the lead on the old code was half its size there, and its change did not pass the rule by itself, though
with the study's sixty it is 2.8 standard errors. Those runs were not committed then, so they changed what this note
claimed and not what it had measured: it stopped saying that the repair accounts for the lead, and that no setting
tells the arms apart beyond these sixty seeds. Both were then read on seeds nothing had read (§8, "Read again on
other seeds"). The lead on a perfect network is not back beyond two standard errors: what remains is
0.00065 ± 0.00037 on the controller's side. And k = 30 held up, −0.00509 ± 0.00154 on 240 seeds: a lead does remain
where thirty drones lose the station, in the operator's picture, while what the team itself watches is not shown to
differ there (+0.00135 ± 0.00102). About the mechanism under
jamming: a count that shows the two custodians of a long
duplicate did hear each other, which would mean the rule is failing and not the radio.

**8. What is the weakest part?** For the repair, that the gate is one scenario where every claim is heard, and that
half of the long duplicates remain under jamming for a reason that is inferred and not counted. For the comparison,
it was what the note said of the lead on sixty seeds: a change of 2.3 standard errors, by a test that could not be
relied on to show a change the size of the lead, with forty of the seeds read for the team before the rule for
reading was set. Read again on 480 seeds the change is 5.1. What is weak now is the remainder: 1.8 standard errors
on the controller's side, which those seeds cannot tell from none, nor from a lead of 0.0014, nearly half the old
one, in one world, and two chosen seeds from the outcome in which the repair accounts for part of the lead.
Next is the choice of
10 m: the rule's sentence was read after the grid was seen, and the figure does not tell 10 m from 20 m.

## 12. Try it

```bash
cargo test -p skein-autonomy resolve                        # the rule: resolve.rs's unit tests and its property
cargo test -p skein-autonomy --test custody another_name    # the fault's halves, through the brain's own decisions
cargo test -p skein-engine --test heal_convergence          # the heal row, crossed names, and where the limit lies
node tools/metrics/identity.mjs --verify docs/perf/identity/after.json   # no run: a sound reading, and its SHA-256
node --test tools/metrics/identity.test.mjs                 # the gate's rows on made-up readings; gate.json as printed
node tools/metrics/why-decentralized.mjs --sample           # two steps run again in every arm, the rest re-derived
```

Do not run `identity.mjs` or `identity-tuning.mjs` with no flag: each would overwrite a reading of a commit that this
code cannot make again.

**Read the gate yourself.** From `rows[5].pairs` in `gate.json`, compute after less before for each seed, the mean,
and the standard error with 19 below the line: 0.0027 and 0.0016. Then do the same on sixty seeds from
`ideal_baseline.by_seed.custody.decentralized` in `sweep.json` and `sweep-third.json`: 0.0025 and 0.0009. That is
§6's "not shown on twenty seeds" and §8's "sixty do".

**Find the limit by hand.** Take S = 116 m² an axis and two tracks r metres apart. A claim stands exactly on the
first, which bears another name than the claim's: its cost there is 0 + 4.0. The second bears the claim's own name:
its cost there is r² / 116. The name wins while r² / 116 < 4.0. Solve for r, then open
`at_20_m_a_claims_own_name_outweighs_its_position_unless_a_name_costs_nothing`, which pins 20 m and 21.5 m on a
static world.
