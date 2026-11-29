# M1b Search and Custody — study note

2026-11-28: this note's figures are as read when it was written. The committed metrics it cites have
been made again since, on later code, and the table at the note's end,
[Since this note](#since-this-note), lists what moved in the Valley Watch figures.

2026-11-28: the code links were anchored again. Each opens on its symbol as the tree stands after
the merge with `main` (`ac62861`), which moved code and unit tests into module files; the line
numbers are no longer those of the commit named below.

A study note explains one milestone's mechanisms well enough to explain and defend them: the
idea, the key equations, the tuning, the measured results, and where each piece
breaks. This one describes the M1b branch at `36840c7`; code links point at that commit's line
numbers. Every number comes from the committed metrics ([`docs/metrics/`](../metrics/)), a test's or
check's printed output, the [M1b release note](../releases/m1b.md) or its two attribution records
([identity](../releases/m1b-attribution.md), [maneuvering NEES](../releases/m1b-nees-attribution.md)).
A few figures come from the M1b plan's recorded
prototype measurements (`2026-09-24-m1b-search-and-custody.md`, kept in the plans folder of the
`archive/build-history` branch since the plans left `main`, a local branch that is not on the remote),
and each one is marked as such where it appears; no command in this release reproduces them.

**How to use it.** Read a section, open its code links, run its test, then answer the questions in
§12 aloud before expanding the answers. If you can't explain a number in §10, reread the section
that produced it. The [M1a study note](m1a-sense-and-track.md) covers the sensing, tracking and
fusion this milestone builds on.

1. [The 60-second answer](#1-the-60-second-answer)
2. [One tick, end to end](#2-one-tick-end-to-end)
3. [Search: a coverage map that merges by maximum](#3-search-a-coverage-map-that-merges-by-maximum)
4. [Allocation: an auction with leases and hysteresis](#4-allocation-an-auction-with-leases-and-hysteresis)
5. [Anticipatory handoff](#5-anticipatory-handoff)
6. [Who reports, and identity collisions](#6-who-reports-and-identity-collisions)
7. [What counts as custody](#7-what-counts-as-custody)
8. [Flight that behaves like a multirotor](#8-flight-that-behaves-like-a-multirotor)
9. [Measuring it](#9-measuring-it)
10. [Numbers to know](#10-numbers-to-know)
11. [Where it breaks and what comes next](#11-where-it-breaks-and-what-comes-next)
12. [Questions to be able to answer](#12-questions-to-be-able-to-answer)
13. [Try it](#13-try-it)
14. [Further reading](#14-further-reading)

---

## 1. The 60-second answer

"Walk me through what you built in M1b":

> In M1a the drones could see and track vehicles, but they flew random patrols. M1b gives them a
> job: find the vehicles in the mission areas and keep every one in sight, with no central
> controller. Each drone keeps a map of when every 100 m cell was last observed and gossips it;
> merging takes the maximum, so the order and duplication of messages don't matter. Searchers fly
> to stale, high-priority cells, spread out by a penalty near each other's goals. Every confirmed
> track becomes a custody slot, and the drones run a decentralized auction for the slots, CBBA with
> a bundle of one: a drone bids how well it could watch the vehicle over the next 20 seconds, claims
> expire unless refreshed, and a challenger has to beat the holder by 10 %. The bid looks ahead: it
> forecasts the vehicle along the road graph and checks terrain line of sight from candidate
> observation points, so a drone beyond a ridge outbids the current custodian before the ridge cuts
> its view, and the old custodian keeps watching until the new one reports. Only custodians report
> the tracks they hold, which cuts the message load, and identity matches in fusion are now gated,
> so an identity collision no longer blends two vehicles, though collisions still happen and can
> leave one vehicle with two custodians. Every drone explains its choice in a decision record. On
> Valley Watch, seed 1, custody rose from 0.7832 under patrol to 0.8665, and at the ridge the
> vehicle stayed in sight in 100 of 100 seeds.

---

## 2. One tick, end to end

The tick order is M1a's ([`Sim::step`](../../crates/skein-engine/src/sim.rs#L878)); what changed is
step 5, where every drone now runs the custody brain
([`decide`](../../crates/skein-autonomy/src/custody.rs#L1086)):

```
5. every drone decides
   a. perception          predict -> fuse reports -> associate detections -> lifecycle -> merge
   b. follow renames      the held slot follows its track to a new identity
   c. gossip in           merge coverage (max), claims (latest per holder) and teammates' goals
   d. rename claims       stored claims follow this step's renames, after the merge
   e. duty check          held track lost? handover finished or timed out?
   f. on its 1 Hz phase   test half the sensor footprint for coverage, gossip it
                          allocation round: release an outgrown slot; re-bid or hand over;
                          bid for a slot; or search
                          gossip own claim, known winners and search goal
   g. motion              searcher: goal cell at 250 m, cruise; custodian: observation point, max speed
   h. every second        heartbeat, as in M0
   i. on its 2 Hz phase   report the held track, and unclaimed tracks at least 0.5 s old
   j. decision record     activity, slot, reason, alternatives scored (§4), claims, NIS
```

Phases are staggered by drone id ([`LocalView::on_phase`](../../crates/skein-model/src/view.rs#L93)),
so the fleet's periodic work spreads evenly over the ten ticks of a second. The engine counts a
custody transfer whenever a drone wins a slot another drone held
([`custody_transfers`](../../crates/skein-engine/src/sim.rs#L134)).

---

## 3. Search: a coverage map that merges by maximum

**Key idea:** share *when* each place was last seen, and merge by taking the later time. That merge
can't go wrong, whatever the network does.

**The map.** The mission's grid is public: 100 m cells over the whole tile, numbered row by row
([`CellGrid::covering`](../../crates/skein-model/src/mission.rs#L102)). The Valley of Fire tile is
1,023 × 10 m = 10,230 m on a side, so the grid is ⌈10,230 / 100⌉ = 103 cells a side, 103 × 103 =
10,609 cells. The search cells are those whose centers lie in a mission area, each with the highest
priority among the areas containing it
([`search_cells`](../../crates/skein-model/src/mission.rs#L194)). Each drone keeps, for every cell,
the last tick it or a teammate observed it (`u32`, 0 for never).

**Observing.** Once a second a drone tests the cells whose centers lie within 600 m for
observability (field of regard plus terrain line of sight, the same `observable` the engine senses
with), marks the visible ones and gossips exactly those
([`Coverage::observe`](../../crates/skein-autonomy/src/search.rs#L104)). It tests one checkerboard
half per update, `(col + row + update) mod 2`, so a cell under a hovering drone is tested every two
seconds at half the line-of-sight cost.

**Merging** ([`Coverage::merge`](../../crates/skein-autonomy/src/search.rs#L69)):

$$
\text{seen}[c] \leftarrow \max(\text{seen}[c],\ t)
$$

Maximum is commutative, associative and idempotent: the coverage maps form a *join-semilattice*.
So any two drones that have received the same set of updates hold the same map, whatever order the
updates arrived in and however many times each arrived. This is a state-based CRDT (conflict-free
replicated data type), and the same property M1a's identity rule has: "the lower identity wins" is
a merge by *minimum*.

**Choosing a cell** ([`best_cells`](../../crates/skein-autonomy/src/search.rs#L131)). With staleness
`s` seconds, priority `p` and distance `d`:

$$
\text{score} = u(s)\cdot\frac{p}{1 + d/1000\,\text{m}}\cdot \pi,\qquad
u(s) = \frac{s}{s + 300\,\text{s}}\ \ (u = 1 \text{ if never seen}),\qquad
\pi = \begin{cases}0.25 & \text{within 600 m of a teammate's goal}\\ 1 & \text{otherwise}\end{cases}
$$

The spec's "staleness × priority ÷ travel cost" is unbounded in `s` and undefined for a cell never
seen; the saturating [`urgency`](../../crates/skein-autonomy/src/search.rs#L161) fixes both and puts
a search option on the same scale as a custody bid (priority times factors between 0 and 1), so one
decision record can rank them together (M1b's records rarely hold both; §4). A drone keeps its goal until someone observes that cell or
another scores 1.5× higher ([`reselect`](../../crates/skein-autonomy/src/custody.rs#L973)): without
that ratio, two cells with nearly equal scores make a drone dither between them.

**Tuning and why.**

| Parameter | Value | Why |
|---|---|---|
| Cell | 100 m | Well under the 600 m footprint; 10,609 cells (103 × 103) on the Valley of Fire tile |
| Footprint | 600 m, 2 interleaved halves | Tests what the sensor can see from search altitude at half the ray cost |
| Gossip | 1 Hz | Coverage changes slowly; merging makes delay harmless |
| Half-staleness | 300 s | A cell unseen for 5 minutes is half as urgent as one never seen |
| Travel scale | 1,000 m | A cell 1 km away scores half of one here |
| Teammate penalty | × 0.25 within 600 m | Spreads searchers without forbidding overlap |
| Reselect ratio | 1.5 | Hysteresis against dithering |

**Where it breaks.** Staleness is not probability: a vehicle that just vanished near a junction is
searched for like any stale cell. Spec §6.10's upgrade is a road-aware probability map, triggered
when reacquisition after a lost track is slow. The grid also costs memory: every drone carries all
10,609 cells as `u32`s ([`Coverage`](../../crates/skein-autonomy/src/search.rs#L17)), and postcard,
which encodes snapshots, writes a `u32` as a varint of 1 byte below 128 and 2 bytes below 16,384.
Every cell holds 0 or a tick of at most 12,000, so at the end of Valley Watch the 50 grids' cells
take between 530,450 and 1,060,900 bytes of a 1,111,624-byte snapshot (47.7–95.4 %).

---

## 4. Allocation: an auction with leases and hysteresis

**Key idea:** every drone applies the same deterministic winner rule to the claims it has heard. If
two drones have heard the same claims, they agree on every winner, with no coordinator. They agree
per slot. A slot is named by a track identity, and one identity can name different vehicles at
different nodes (§6), so two drones can agree on a slot's winner and still mean different vehicles.

**Slots.** Each confirmed track has one custody slot, two when its position lies in a mission area of
priority at least 2 ([`priority`](../../crates/skein-autonomy/src/custody.rs#L389)); outside every
area its priority is 0.5, half an ordinary area's: it is still held, but its bids are halved.

**The bid** ([`bid`](../../crates/skein-autonomy/src/custody.rs#L416)):

$$
b = p \cdot V \cdot T \cdot (1 + c),\qquad T = \frac{1}{1 + d/500\,\text{m}},\qquad
c = 0.05 \text{ for the current holder, else } 0
$$

where `V` is the predicted visibility of §5 from the best observation point and `d` the distance to
it. A product, not a sum: a drone that cannot see the vehicle at all bids zero however close it is.

**Claims and winners.** A claim is `(holder, slot, bid, tick)`
([`Claim`](../../crates/skein-model/src/msg.rs#L70)). Each drone keeps the latest claim from every
drone ([`ClaimTable::merge`](../../crates/skein-autonomy/src/auction.rs#L67)): a claim replaces its
holder's stored one only when its tick is strictly newer. Every holder makes at most one claim per
tick, so while all copies of a claim are identical this is last-writer-wins per holder, another
semilattice: drones that have received the same claims store the same table. Copies can differ,
though. Drones re-gossip the winners they know, and a drone that renames a track rewrites its stored
claims (below), so two copies of one claim with the same tick can name different identities; then
the first to arrive stays. On M1b's ideal channel the holder's own copy always arrives first, a tick
before any re-gossiped copy, so the outcome is fixed; under M2's delays it is not, and the release
note carries that forward. The winner of a slot is the highest unexpired bid, ties to the lower
drone id ([`winners`](../../crates/skein-autonomy/src/auction.rs#L112)). A claim expires when
`now − tick > lease` (5 s).

**Bidding.** A drone without a slot considers the slots of confirmed tracks within 3 km, nearest
first ([`bid_for_slot`](../../crates/skein-autonomy/src/custody.rs#L905)), and claims the best one it
can win ([`choose`](../../crates/skein-autonomy/src/auction.rs#L207)):

$$
\text{to\_beat}(s) = \begin{cases} 0 & s \text{ unclaimed}\\ b_{\text{winner}}(1 + h) & \text{otherwise}\end{cases},\qquad h = 0.10
$$

([`to_beat`](../../crates/skein-autonomy/src/auction.rs#L192)). The bid to beat (or the best bid so
far, if higher) is passed to the observation planner as a floor, so the planner drops a candidate
point as soon as it can no longer beat it.

**What the decision record lists.** A record's `alternatives` are the options the drone scored at
its latest round, best first, at most three: not its three best options overall. A custodian scores
only its own slot, so its record holds its own rebid. Custody rounds also include the round in which
a searcher wins a slot, and that record holds the slot bids it scored. On Valley Watch (M1), seeds
1–3, 45,588 of 45,603 custody rounds hold one entry and the other 15 hold two, which only a round
that wins a slot can ([`custody_quality`](../../crates/skein-engine/tests/custody_quality.rs), reported, not gated). A
search round's record holds three entries, usually three search cells; a slot option is one of them
in only 213 of 133,282 search rounds, because bidding passes the planner the bid to beat as a floor,
so a slot the drone cannot win yields no option, and one it can win makes it a custodian. The M1c
"Why?" panel needs what a drone passed over, so M1c records the unpruned alternatives: the best
search cell and the best other slot.

A custodian re-bids its own slot every round with the 5 % continuity bonus
([`rebid`](../../crates/skein-autonomy/src/custody.rs#L447)). If another drone's claim now wins the
slot, the custodian keeps it only with a bid beyond that winner's by the same 10 % margin; otherwise
it is outbid.

**Why it settles.** Take static bids. A drone takes a held slot only with a bid above the winner's by
the 10 % margin, and a holder lets go only when outbid, so each slot's winning bid only rises, and
strictly at every change of hands. Each drone has one fixed bid per slot, so no bid can win the same
slot twice: a slot changes hands fewer times than there are drones, and the auction stops. (Shipped
bids are `p · V · T · (1 + c)`: up to 2.1 in Valley Watch's priority-2 area, with no positive lower
bound. The property test draws bids from [0.01, 1], where the margin alone also bounds it: at most
⌊ln 100 / ln 1.1⌋ = 48 changes per slot.) In practice it is much faster: the property test
([`the_auction_converges_to_a_stable_conflict_free_assignment`](../../crates/skein-autonomy/src/auction/tests.rs#L629))
checks settling within `drones × slots + 2` rounds, no reassignment afterwards, no slot held twice,
agreement between drones and maximality (an idle drone could not have won anything), and
[`the_auction_settles_within_a_few_rounds`](../../crates/skein-autonomy/src/auction/tests.rs#L591) prints:

```text
auction: 5000 static cases of 1–12 drones × 1–10 slots settled after 2.16 rounds on average, 5 at worst
```

**Why leases.** Without expiry, a drone that falls silent (a partition in M2, a loss in M4) would
hold its slot forever. Five seconds is five allocation rounds, as long as the worst settling above.

**Why hysteresis.** Bids move every round as drones and vehicles move. Without a margin, two drones
with nearly equal bids would trade the slot back and forth, and every trade costs a transit and a
handover. On the Crossing world over seeds 1–10, setting the margin to 0 raises custody transfers
from 155 to 294, higher on every seed, and lowers mean custody from 0.9820 to 0.9723 (§13). Identity
changes and swaps did not rise without it (349 and 305, against 390 and 339 with it): what the
margin buys is fewer handovers and a little custody, not better association.

**Simultaneous claims.** Two drones whose rounds share a phase can claim the same free slot in the
same round. Next round both see both claims and agree on the winner. The loser hands over only if
its own sensor updated the track in the last second
([`watching`](../../crates/skein-autonomy/src/custody.rs#L437)); otherwise it lets go at once
([`an_outbid_drone_that_never_saw_the_vehicle_lets_go_at_once`](../../crates/skein-autonomy/tests/custody.rs#L658)).

**A slot that stops existing.** A track's second slot exists only while the track is in a priority-2
area. When the track leaves, the drone holding or handing over slot 1 releases it at its next round
and returns to search ([`slot_retired`](../../crates/skein-autonomy/src/custody.rs#L398)), and its
record says [`Reason::SlotRetired`](../../crates/skein-model/src/view.rs#L158). Slot 0 never
retires, so no make-before-break is needed. The check uses the same slot count as bidding, so the
two cannot disagree. Test:
[`a_second_slot_is_retired_when_the_track_leaves_the_high_priority_area`](../../crates/skein-autonomy/tests/custody.rs#L835).
This was added during execution (the plan let the second custodian follow the vehicle until the
track dropped). Over seeds 1–10 it saves 29.5 of 493.8 bytes per drone-second (5.9 %), because the
drone that held slot 1 stops reporting the track; it leaves identity changes, swaps and custody within noise
([attribution record](../releases/m1b-attribution.md)).

**Claims follow renames.** Tracks change identity (§6). The custodian's own slot follows its track
([`follow_renames`](../../crates/skein-autonomy/src/custody.rs#L271)), and so must every stored claim
([`ClaimTable::rename`](../../crates/skein-autonomy/src/auction.rs#L165)), or a teammate that renamed
the same track sees the new identity's slot as unclaimed and wins it for free before the holder's
next round. Order matters: [`rename_claims`](../../crates/skein-autonomy/src/custody.rs#L286) runs
after the inbox is merged. A claim naming the old identity can arrive in the very inbox whose report
causes the rename, and `merge` keeps a claim only when it is strictly newer, so renaming before the
merge would store the old identity again. Tests:
[`a_renamed_slots_claim_still_shows_its_holder_to_a_teammate`](../../crates/skein-autonomy/tests/custody.rs#L890)
and
[`a_claim_arriving_with_the_renaming_report_still_shows_its_holder`](../../crates/skein-autonomy/tests/custody.rs#L941).
Also added during execution.

**Why not a central optimal assignment?** M1a's Hungarian solver would give the optimal assignment
of the same bids, but it needs one node that hears everything and a round trip to it. The auction
degrades gracefully when messages are late or lost. M5 compares both on the same bids.

---

## 5. Anticipatory handoff

**Key idea:** score where the vehicle *will* be, not where it is, so the next custodian is in
position before the current one's view is cut.

**The forecast** ([`forecast`](../../crates/skein-autonomy/src/forecast.rs#L18)). Snap the track to
the nearest road if it is within 100 m; otherwise move it at constant velocity. Walk the road graph
at the estimated speed; at a junction take the branch that best continues the direction of travel,

$$
\text{next} = \arg\max_{e \ne \text{arriving}} \ \hat{u}_{\text{arriving}} \cdot \hat{u}_{\text{leaving}}(e),
$$

stop at dead ends, and keep a track slower than 0.5 m/s where it is. Samples every 2 s over 20 s
(11 points). The Kalman filter itself stays unconstrained; the road only shapes the forecast.

**Predicted visibility** ([`visibility`](../../crates/skein-autonomy/src/observe.rs#L31)). From a
candidate sensor position `x`:

$$
V(x) = \frac{1}{n}\sum_{k=1}^{n} \mathbf{1}[\text{observable}(x, p_k)]\ \frac{P_d(r_k)}{P_{d,\max}},\qquad
P_d(r) = 0.95\left(1 - (r/R)^2\right)
$$

Weighting by detection probability matters: an unweighted fraction ties a point seen at 1,400 m
(P_d ≈ 0.12) with one seen at 300 m (P_d ≈ 0.91), and custodians would settle at the edge of range.

**Observation points** ([`Planner::best_point`](../../crates/skein-autonomy/src/observe.rs#L143)).
Candidates: stay where you are, or a point on a ring of 350 m or 700 m around the forecast position at
mid-horizon, at 8 bearings and 150, 250 or 350 m above ground. Score `V × T`. Candidates are tried in
order of falling `T`; once `T` alone cannot beat the best score, the search stops (branch and bound).
Planning uses a sensor whose minimum depression is 3° larger than the real one
([`Planner::new`](../../crates/skein-autonomy/src/observe.rs#L83)): a point chosen exactly at the
edge of the field of regard loses the vehicle to a few metres of error.

The planner decides *where to watch from* and knows nothing about *how the drone flies there*. M4's
fixed-wing aircraft keep the planner and replace the flight model with an orbit around the point.

**Make-before-break.** When a drone beyond the ridge outbids the custodian, the custodian becomes
`Handover` ([`Duty`](../../crates/skein-autonomy/src/custody.rs#L87)) and keeps watching. The
handover ends when the successor's report fuses into the handed-over track (the perception's
`fused()` log), or after 30 s ([`check_duty`](../../crates/skein-autonomy/src/custody.rs#L347)).
The successor only reports tracks its own sensor refreshed, so a fused report is exactly spec §6.6's
"confirmed contributing detection". Both custody links show meanwhile. The `Outbid` reason carries
[`los_loss_s`](../../crates/skein-autonomy/src/observe.rs#L55), the time until the forecast leaves
the old custodian's line of sight, so the record reads like "outbid by D07, line of sight predicted
lost in 14 s". Test:
[`an_outbid_custodian_keeps_watching_until_the_new_one_reports`](../../crates/skein-autonomy/tests/custody.rs#L553).

**Terrain limit or algorithm miss?** When a crossing fails, there are two possible causes. Either
the terrain made the vehicle invisible from everywhere the drones may fly, or the drones were in the
wrong place. The tall-ridge diagnostic ([`feasible`](../../crates/skein-engine/src/handoff.rs#L87))
separates them. For every lost tick it asks whether *any* observation point the planner may choose
could have seen the vehicle: a ring point around its true position at every bearing and altitude, or
a drone's own position. It uses the real sensor rather than the planning margin, and reads truth,
which is why it lives in the engine beside the evaluator. A tick nobody could have covered is
*infeasible*: the fix is terrain-aware mission planning or a different platform, not better
allocation. A tick some point could have covered is *missed*: the allocation or the positioning
failed. "Missed" does not promise the point was reachable in time; it says the terrain did not
forbid it.

On a 350 m ridge the vehicle stayed in view in 97 of 100 seeds. The three losses were all missed,
with 0 infeasible ticks, and in each only one drone held custody. The M1b plan's trace analysis found
the same three failures (same seeds, windows and lost ticks) and why: a lone custodian following the
vehicle toward the crest dropped out of view while flying to a lower observation point. The drone is
commanded to the point's height as soon as it picks the point, so it sinks while still short of it:
behind the crest, or below the 10° depression line of a vehicle climbing ahead of it. At 450 m the
vehicle stays in view in 71 of 100 seeds (one seed has no held crossing), again with no infeasible
tick. The plan tried two fixes, holding height in transit and climbing to 350 m for the transit. By
its recorded prototype measurements they reached 98 and 100 of 100 at 350 m, but raised Valley Watch
identity changes over seeds 1–10 to 135.8 and 135.0 against 123.2 under the plan's code. So neither
shipped, and the limit is recorded instead: score a point by what the drone sees on the way there.

---

## 6. Who reports, and identity collisions

**Reporting authority** ([`wants_report`](../../crates/skein-autonomy/src/custody.rs#L1004)). In M1a
every drone that saw a vehicle reported it, so fusion cost grew as reporters × receivers. Now a drone
reports the track it holds or is handing over, plus any confirmed track nobody holds once the track
is 0.5 s old: long enough for a custodian's report to arrive first and give the track the
custodian's identity. Valley Watch runs at 3.52 messages and 478.97 bytes per drone-second, seed 1.
Heartbeat, coverage and claim gossip are one message each per drone-second, so track reports are
0.52 per drone-second, against 1.98 under patrol on Valley Watch (M0).

**The collision bug.** Identities are `(origin drone, sequence)`. Two nodes can end up using one
identity for different vehicles, for example after merges resolved differently at each. M1a fused a
report into the local track with the same identity, with no distance check, so it could average two
vehicles hundreds of metres apart.

**What the gate fixes** ([`ingest_source`](../../crates/skein-autonomy/src/track/tracker.rs#L284),
[`fuse`](../../crates/skein-autonomy/src/track/tracker.rs#L348)):

1. An identity match fuses only inside a position gate,
   [`identity_gate`](../../crates/skein-model/src/params.rs#L204) = 18.4207, the 99.99 % point of a
   chi-square with 2 degrees of freedom: `−2 ln(0.0001)`.
2. Everything else associates by position (gated global nearest neighbour), as unmatched reports did
   before.
3. A leftover report starts a track under the reporter's identity, or under a fresh local identity
   when a local track already holds that one. The fresh identity is *private*: no other node knows
   it, so it must still be able to yield. A fresh identity marked public would win every later
   lower-wins contest if it were low, and the ground station's (origin 0) are the lowest there are:
   the operator picture would keep station-only identities that no drone shares. Test:
   [`a_report_born_track_under_a_fresh_identity_is_private_and_still_yields`](../../crates/skein-autonomy/tests/fusion.rs#L299)
   (a change made during execution; the plan marked these tracks public).
4. A *private* identity (never reported or adopted) yields to a report's identity; between *public*
   identities the lower wins (spec §6.3). Merges follow the same idea: the public identity survives
   when exactly one of the two is public, the lower one otherwise
   ([`merge_duplicates`](../../crates/skein-autonomy/src/track/tracker.rs#L492)).
5. Every rename is logged. A custodian's slot follows its track to the new identity
   ([`follow_renames`](../../crates/skein-autonomy/src/custody.rs#L271)), and so does every stored
   claim (§4).

Test: [`one_identity_naming_two_vehicles_never_blends_them`](../../crates/skein-autonomy/tests/fusion.rs#L70).
A merge whose Covariance Intersection fails now changes nothing
([`merge_into`](../../crates/skein-autonomy/src/track/tracker.rs#L551)).

**What the gate does not fix.** The gate stops a collision from blending two vehicles. It does not
stop collisions, and nothing in M1b repairs a collided identity, one that names different vehicles
at different nodes. Claims name slots by identity, so a collision reaches the auction. A drone holds
slot 0 of identity X on vehicle A; a teammate whose X is another vehicle reads that claim as a claim
on the other vehicle, sees its own track on A unclaimed, and takes it. One vehicle now has two
custodians, and the auction, which agrees per slot, sees no conflict.

[`custody_quality`](../../crates/skein-engine/tests/custody_quality.rs) measures it on Valley
Watch (M1), seeds 1–3 (reported, not gated). It maps each slot-0 custodian's held track to the
nearest true vehicle within 50 m, counts the stretches in which two custodians sit on one vehicle,
and classifies each such vehicle-tick by how the custodians' identities relate. It prints (the
command is in §13):

```text
Valley Watch (M1), seed 1, 12000 ticks × 12 vehicles:
  (a) duplicate slot-0 custody: 235 episodes, 8805 vehicle-ticks; 5 over 30 s covering 7281 vehicle-ticks; longest 3262 ticks (326.2 s)
      over-30 s vehicle-ticks by class: one identity 34, identity elsewhere at another custodian 7211, identity unknown to another custodian 36, identity on this vehicle at both 0
Valley Watch (M1), seed 2, 12000 ticks × 12 vehicles:
  (a) duplicate slot-0 custody: 181 episodes, 12137 vehicle-ticks; 9 over 30 s covering 10353 vehicle-ticks; longest 1870 ticks (187.0 s)
      over-30 s vehicle-ticks by class: one identity 122, identity elsewhere at another custodian 10158, identity unknown to another custodian 73, identity on this vehicle at both 0
Valley Watch (M1), seed 3, 12000 ticks × 12 vehicles:
  (a) duplicate slot-0 custody: 239 episodes, 16749 vehicle-ticks; 10 over 30 s covering 14710 vehicle-ticks; longest 5520 ticks (552.0 s)
      over-30 s vehicle-ticks by class: one identity 99, identity elsewhere at another custodian 14552, identity unknown to another custodian 44, identity on this vehicle at both 15
```

24 of the 655 episodes lasted more than 30 s, covering 32,344 vehicle-ticks (7.4 % of the three
runs' 432,000), the longest 552.0 s. In 31,921 of those vehicle-ticks (98.6 %) another custodian's
track under the first custodian's identity lay more than 50 m from the vehicle: a cross-node
collision. Each episode wastes a custodian for as long as it lasts. The measurement times
duplicate-custody episodes (631 of the 655 end within 30 s), not how long a collided identity
persists. The design is carried to M1c or M2: a track whose identity match is gated out goes private
and yields, so the collided identity stops circulating, or claims carry a position, so duplicate
custody is detectable. It will be judged by this measurement and by Valley Watch identity changes
over at least 20 paired seeds, since one seed cannot resolve a change smaller than about 20 (§9).

The same collision misdrew custody links: the web app matched a custodian's track to the operator
picture by identity, so a link could point at another vehicle.
[`operator_track_for`](../../crates/skein-engine/src/frame.rs#L285) now matches by position: it takes
the operator track nearest the custodian's own estimate within 100 m, and identity breaks only exact
ties, since identities can collide across nodes. Position is not truth, though. `custody_quality`
counts 0 of 462,857 link-ticks beyond 100 m, but 1,247 (0.26 %) on a neighbouring vehicle: the
operator track's nearest true vehicle is not the custodian's own track's. 1,232 of them fall while
the two vehicles are within 50 m of each other. The branch's earlier rule, the identity match
whenever it lay within 100 m, gave 4,161 (0.89 %). The residual is carried to M1c or M2 with the
identity-collision design and will be judged by the same count.

---

## 7. What counts as custody

M1a's evaluator counted a vehicle as held while it lay inside an operator track's 3σ gate. That gate
grows with the track's covariance, so a track coasting on no data "holds" a vehicle hundreds of
metres away: the committed summaries before the rule changed (`316b174`) showed held-track errors up
to 418.6 m on test ridges and 563.0 m on Valley Watch (M0); under the rule below the maxima are
41.1 m and 75.1 m.

The evaluator adds a rule on top of the gate ([`CustodyRule`](../../crates/skein-engine/src/evaluator.rs#L60)):
the owner chose [`CUSTODY_RULE`](../../crates/skein-engine/src/evaluator.rs#L89) = a contributing
measurement at most 5 s old, the spec's own "fresh" line for the staleness ramp (§7.2), and spec §6.8
now says so. The summaries also report every candidate rule side by side (Valley Watch, seed 1):

| Rule | Custody |
|---|---|
| 3σ gate alone | 0.8680 |
| **Measurement at most 5 s old** | **0.8665** |
| At most 10 s old | 0.8676 |
| Largest position σ at most 25 m | 0.8654 |
| At most 50 m | 0.8666 |

On Valley Watch the rules barely differ, because custodians keep held tracks fresh; the rule matters
where a vehicle goes unobserved (test ridges, patrol: 0.9660 under the gate alone, 0.9392 under the
rule).

**The threshold.** The M1 threshold is set from the first recorded baseline: the mean over seeds
1–20 (`skein check-custody`) minus two standard errors, rounded down. The owner set 0.80 from the
plan's baseline (the plan's printed values: mean 0.8275, threshold 0.8085). The shipped code's
baseline is mean 0.8283, standard
deviation 0.0401, range 0.7737–0.9188, and mean minus two standard errors 0.8104, which the same
formula rounds down to 0.81. The gate keeps the owner's 0.80, which the data supports; raising it to
0.81 is an open owner decision.

---

## 8. Flight that behaves like a multirotor

M0's drones turned at a fixed heading rate, like aircraft. A multirotor tilts to accelerate in any
direction, so the flight model is now an acceleration-limited point mass
([`DroneParams`](../../crates/skein-model/src/params.rs#L13),
[`kinematics::step`](../../crates/skein-engine/src/kinematics.rs#L31)): cruise 15 m/s, maximum
20 m/s, 5 m/s² horizontally (a conservative figure for the class, about 27° of tilt), climb 6 m/s,
descent 4 m/s: public figures for two Blue UAS-cleared aircraft, Skydio X10D and Parrot ANAFI USA. A
turn at cruise has radius v²/a = 45 m, and reversing is a straight stop within v²/2a = 22.5 m. The
old model made custodians circle their observation points instead of stopping on them; by the M1b
plan's recorded prototype measurements, Ridge Handoff held in at best 283 of 300 seeds with it and in
300 of 300 with the new one. Every command is clamped to the operating band, 120–400 m above ground.

---

## 9. Measuring it

**Ridge Handoff** ([`ridge_crossing`](../../crates/skein-engine/src/handoff.rs#L122), world:
[`ridge_handoff_files`](../../crates/skein-engine/src/testworld.rs#L261)). A 150 m ridge splits a
4 × 2 km tile; one road crosses it; five custody drones. The window runs from 300 m before the crest
to 400 m past it, while the vehicle is held. Success: at every tick of the window some custodian
(holding or handing over) can observe the vehicle. That is the spec's criterion, amended in M1b from
"new custodian in position before line of sight is lost" to the outcome that sentence protects. It
is evaluator code: it reads truth and feeds nothing back.

```json
{"seeds": 100, "crossings": 100, "successes": 100, "handoffs": 49, "handoffs_in_time": 49, "no_crossing": 0, "failed_infeasible": 0, "failed_missed": 0, "infeasible_ticks": 0, "missed_ticks": 0, "success_fraction": 1.0, "failures": []}
```

`handoffs` counts the seeds in which more than one drone held custody inside the window, including
drones already holding it when the window opened; `handoffs_in_time` counts those that also kept the
vehicle in sight. In 51 seeds one drone held custody through the whole window. Everything the check
says about handoffs rests on the other 49. The tall-ridge diagnostic runs the same world with a 350 m
ridge (`skein handoff --ridge-height 350`) and is reported, not gated:

```json
{"seeds": 100, "crossings": 100, "successes": 97, "handoffs": 27, "handoffs_in_time": 27, "no_crossing": 0, "failed_infeasible": 0, "failed_missed": 3, "infeasible_ticks": 0, "missed_ticks": 140, "success_fraction": 0.97, "failures": [
    {"seed": 5, "window": [2034, 2515], "infeasible_ticks": 0, "missed_ticks": 36, "custodians": [3]},
    {"seed": 22, "window": [1190, 1664], "infeasible_ticks": 0, "missed_ticks": 67, "custodians": [2]},
    {"seed": 59, "window": [1197, 1746], "infeasible_ticks": 0, "missed_ticks": 37, "custodians": [2]}
] }
```

**Crossing** ([`crossing_files`](../../crates/skein-engine/src/testworld.rs#L359),
[test](../../crates/skein-engine/tests/crossing.rs#L11)). Two roads cross; four vehicles; six
custody drones; identity swaps are counted and reported, not gated:

```text
crossing, 10 seeds × 4 vehicles × 600 s: custody 0.9821, identity changes 390, swaps 339 (339 with another vehicle within 100 m), custody transfers 155
```

(The test prints custody rounded to four decimals; the exact mean over seeds 1–10 is
0.9820958333333334.)

**Valley Watch** (seed 1, [`docs/metrics/`](../metrics/)):

| | M1 custody | M0 patrol |
|---|---|---|
| Custody | 0.8665 | 0.7832 |
| Breaks | 262 | 312 |
| Identity changes / swaps | 139 / 116 | 161 / 107 |
| Vehicles detected | 12 of 12 | 11 of 12 |
| Mean time to first detection | 143.01 s | 117.06 s |
| Mean / maximum position error | 4.83 m / 77.32 m | 4.75 m / 75.15 m |
| Messages / bytes per drone-second | 3.52 / 478.97 | 2.98 / 390.09 |
| Custody transfers | 262 | 0 |

Patrol finds the vehicles it happens to cross sooner on average, but never finds one of them;
search finds all twelve. Custody sends more messages than patrol, because coverage and claim gossip
add two messages per drone per second, while track reports fall from 1.98 to 0.52 per drone-second.

Read the identity row with care: one seed is noisy. The attribution record ran the shipped code and
the plan's code on the same 20 seeds. Seed 1 alone swung from 111 to 177 identity changes across
small code variants, while the 20-seed means differed by only +0.9 ± 4.1 identity changes (about 128
per run for both). One seed cannot resolve a change smaller than about 20, so identity metrics are
compared over at least 20 paired seeds.

---

## 10. Numbers to know

| What | Value |
|---|---|
| Drone | 15 m/s cruise, 20 m/s max, 5 m/s², turn radius 45 m at cruise, 120–400 m above ground |
| Coverage | 100 m cells (103 × 103 = 10,609 on Valley of Fire); 600 m footprint in two halves; 1 Hz gossip; merge by maximum |
| Search score | u(s) · p ÷ (1 + d / 1 km) · (0.25 near a teammate's goal); u = s / (s + 300 s) |
| Slots | 1 per track, 2 in areas of priority ≥ 2 (the second released when the track leaves); priority 0.5 outside every area |
| Bid | p · V · T · (1 + 0.05 for the holder); T = 1 / (1 + d / 500 m) |
| Visibility | 11 forecast samples over 20 s, weighted by P_d; planning margin 3° |
| Auction | 1 Hz rounds, 5 s lease, 10 % hysteresis; settles after 2.16 rounds on average, 5 at worst |
| Handover | ends when the successor's report fuses; 30 s timeout; only if the old custodian's sensor updated within 1 s |
| Identity gate | 18.4207 (chi-square, 2 degrees of freedom, 99.99 %) |
| Custody rule | 3σ gate and a measurement at most 5 s old |
| Valley Watch, seed 1 | custody 0.8665 (patrol 0.7832); 139 identity changes; 262 custody transfers; 3.52 messages per drone-second |
| Valley Watch, seeds 1–20 | mean custody 0.8283; mean − 2 SE 0.8104; CI threshold 0.80 |
| Valley Watch, seed 1, custody gap | 17,162 of 19,214 unheld vehicle-ticks (89.3 %) before first detection; from first hold, held 98.5 % of the time (patrol 94.9 %) |
| Duplicate custody, Valley Watch seeds 1–3 | 24 episodes over 30 s, longest 552.0 s; 98.6 % of their vehicle-ticks are cross-node identity collisions |
| Custody links, Valley Watch seeds 1–3 | 0 of 462,857 link-ticks beyond 100 m; 1,247 on a neighbouring vehicle, 1,232 of them with the two vehicles within 50 m (identity-first matching: 4,161) |
| Decision-record alternatives, seeds 1–3 | custody rounds: the custodian's own rebid, or a winning searcher's slot bids (one entry in 45,588 of 45,603 rounds, two in 15); search rounds: three entries, a slot option among them in 213 of 133,282 |
| Ridge Handoff, seeds 1–100 | 100 successes; 49 seeds with more than one custodian in the window, all kept in sight |
| Tall ridge (350 m), seeds 1–100 | 97 successes; 3 failures, all missed (0 infeasible, 140 missed ticks) |
| Crossing, 10 seeds | custody 0.9820; 339 swaps, all with another vehicle within 100 m; 155 custody transfers (294 without hysteresis) |
| Engine tick, WASM | 0.9273 ms in Node, 1.4181 ms in headed Chromium (budget 3 ms) |
| Snapshot, end of Valley Watch | 1,111,624 bytes; the 50 coverage grids' cells take 530,450–1,060,900 of them (1–2-byte varints); a full session keeps 120 after tick 0, 133,394,880 bytes at that size |
| Seek ahead of simulated time | 1,378.0 ms per 1,000 ticks (budget 500 ms per seek: missed) |

---

## 11. Where it breaks and what comes next

| Limit | Evidence | Fix | When |
|---|---|---|---|
| Identity swaps where vehicles meet | Crossing: 339 of 339 swaps with another vehicle within 100 m; Valley Watch, seed 1: 116 of 116 | JPDA or multiple-hypothesis tracking | spec §6.10 trigger |
| Nothing in M1b repairs identity collisions | Valley Watch (M1), seeds 1–3: 24 of 655 duplicate-custody episodes over 30 s, the longest 552.0 s; 98.6 % of their vehicle-ticks are cross-node collisions; 1,247 of 462,857 custody link-ticks join a neighbouring vehicle (§6) | a gated-out identity goes private and yields, or claims carry a position | M1c or M2, judged over ≥ 20 paired seeds |
| Search is staleness, not probability | a lost vehicle is searched for like any stale cell; 89.3 % of Valley Watch seed 1's custody gap is time before first detection (Q22) | road-aware probability map | spec §6.10 trigger |
| Decision records list pruned alternatives | custody rounds: the custodian's own rebid, or a winning searcher's slot bids; search rounds: a slot option among the three entries in 213 of 133,282 (§4) | record the best search cell and the best other slot | M1c |
| The forecast takes the straightest branch | vehicles choose routes the forecast cannot know | multi-hypothesis forecast | when handoffs at junctions fail |
| One slot per drone (bundle length 1) | a drone cannot cover two vehicles driving together | longer bundles (full CBBA) | if M5 shows the need |
| The Ridge Handoff metric rests on 49 seeds with more than one custodian in the window | 51 of 100 seeds had one custodian throughout | a world that forces a relay | M5 |
| A lone custodian sinks out of view flying to a lower point at a tall ridge | 350 m: 97 of 100; all 3 losses missed, none infeasible; the plan's two height fixes raised Valley Watch identity changes (prototype: 135.8 and 135.0 against 123.2 over seeds 1–10) | transit-aware positioning: score a point by what the drone sees on the way there | M1c or M5 |
| Snapshots are 1,111,624 bytes, and seeking ahead is slow | coverage grids 530,450–1,060,900 bytes (bound from the encoding); 1,378.0 ms per 1,000 ticks (M1a: 607.7 ms on Valley Watch (M0); Valley Watch (M1)'s tick is 2.2× (M0)'s in Node WASM); a full session keeps 120 snapshots after tick 0, 133,394,880 bytes at the end-of-run size, a risk to the phone budget | thin snapshots, delta-encode coverage, look-ahead simulation | M1c |
| The channel is ideal | leases and semilattices are untested under loss; two latent claim-gossip items (release note) | partitions, loss and relays | M2 |
| One platform type | — | per-class planners and flight models | M4 |
| Overconfident while maneuvering | straight-road maneuvering NEES 8.740 printed over 10 seeds; 6.65 expected over 500 (95 % CI 5.81–7.58), against 4 for a consistent filter; the excess is velocity error after instantaneous U-turns (Q27) | IMM | spec §6.10 trigger |

---

## 12. Questions to be able to answer

Answer aloud first, then expand.

<details><summary><b>1. Walk me through how a vehicle goes from unseen to held.</b></summary>

A searcher flies to a stale cell. When the vehicle enters its field of regard with line of sight, it
detects it, starts a tentative track and confirms it 2-of-3. The confirmed track creates a slot. At
its next allocation round (1 Hz) the drone forecasts the vehicle along the road, plans the best
observation point, bids `p · V · T` and claims the slot if nobody holds it. It gossips the claim,
flies to the point at maximum speed and becomes the reporting authority for that track. Teammates
merge the claim and stop considering the slot unless they can beat the bid by 10 %.
</details>

<details><summary><b>2. Why merge coverage by maximum? What property makes gossip order irrelevant?</b></summary>

Maximum is commutative, associative and idempotent, so the set of coverage maps is a
join-semilattice: applying the same updates in any order, any number of times, gives the same map.
That's a state-based CRDT. Duplicated, delayed or reordered messages can't create disagreement, only
lag. M1a's "lower identity wins" is the same idea with minimum.
</details>

<details><summary><b>3. Why does the search score saturate staleness?</b></summary>

Raw staleness grows without bound, so after a long mission old cells would swamp priority and
distance entirely, and a cell never seen has no staleness at all. `s / (s + 300 s)` goes from 0 to
1: a never-seen cell counts as 1, a cell unseen for five minutes as 0.5. It also puts search options
on the same scale as custody bids, so a decision record can rank "search cell 4,211" against "hold
track (3, 0)". (M1b's records rarely hold both, §4; M1c records the unpruned alternatives.)
</details>

<details><summary><b>4. How do fifty drones agree on who holds a slot without a coordinator?</b></summary>

Each drone keeps the latest claim from every drone and applies one deterministic rule: highest
unexpired bid wins, ties to the lower id. The claim table keeps each holder's newest claim. While
all copies of a claim are identical that is again a semilattice, so two drones that have heard the
same claims derive the same winners. (A copy re-gossiped after a local rename can differ; on M1b's
channel the original always arrives first, but under M2's delays arrival order would decide: §4.)
Disagreement only lasts while gossip is in flight, and the property test checks that all drones end
up agreeing. Agreement is per slot, though, and a slot is named by a track identity: when one
identity names different vehicles at different nodes (§6), drones that agree on a slot's winner can
mean different vehicles.
</details>

<details><summary><b>5. Why does the auction stop? Prove it terminates on static bids.</b></summary>

A drone takes a held slot only with a bid above the holder's by 10 %, and a holder lets go only when
outbid, so each slot's winning bid rises strictly at every change of hands. Each drone has one fixed
bid per slot, so no bid wins the same slot twice: each slot changes hands fewer times than there are
drones, and there are finitely many slots. The argument needs no bound on the bids themselves, which
matters: shipped bids reach 2.1 in a priority-2 area and have no positive floor. (In the property
test, whose bids lie in [0.01, 1], the margin alone also caps it at ⌊ln 100 / ln 1.1⌋ = 48 changes
per slot.) The property test checks settling within `drones × slots + 2` rounds; 5,000 random cases
settled in 2.16 rounds on average and 5 at worst. With moving bids there is no such proof; hysteresis
and leases keep it stable in practice.
</details>

<details><summary><b>6. Two drones claim the same free slot in the same round. What happens?</b></summary>

Both claims go out. Next round every drone that has heard both picks the same winner (higher bid, or
lower id on a tie). The loser is "outbid". If its own sensor updated the track within the last
second it hands over, watching until the winner reports; otherwise it lets go at once. Before that
rule existed, same-phase claims produced handovers that watched nothing and slots ping-ponged.
</details>

<details><summary><b>7. Why leases? What goes wrong without them?</b></summary>

A claim is only as good as its holder's liveness. Without expiry, a drone that crashes or is cut off
holds its slot forever and nobody else will take it. With a 5 s lease the holder refreshes the claim
every round; if the refreshes stop, the claim expires, the slot frees and the record says "lease
expired". It's the same pattern as leader leases in distributed systems. The label checks for a live
winner first: a drone that outbids a live holder records a win from that holder even if an older
claim on the slot has expired
([`outbidding_a_live_holder_is_a_win_from_it_even_after_an_earlier_lease_expired`](../../crates/skein-autonomy/tests/custody.rs#L702)),
so under M2's stale claims neither the label nor the transfer count goes wrong.
</details>

<details><summary><b>8. What's in a bid, and why multiply the terms?</b></summary>

`priority × visibility × travel × (1 + continuity)`. Multiplication makes each factor a veto: zero
visibility means a zero bid however close the drone is, and a far drone's travel factor discounts
even perfect visibility. The small continuity bonus (5 %) favours the current holder on top of the
10 % hysteresis.
</details>

<details><summary><b>9. How do you predict line of sight 20 s ahead without knowing where the vehicle will turn?</b></summary>

You don't know; you guess the most likely path. The forecast snaps the track to its road and walks
the public road graph at the estimated speed, taking the straightest branch at junctions. Then each
of 11 forecast points is tested with the same geometry the engine senses with: range, depression
angle and a terrain ray. Wrong guesses at junctions are the known weakness; the fix is a
multi-hypothesis forecast.
</details>

<details><summary><b>10. Why weight visibility by detection probability?</b></summary>

An unweighted fraction treats a point seen at 1,400 m, where P_d ≈ 0.12, the same as one seen at
300 m, where P_d ≈ 0.91. Custodians would then park at the edge of range, detect rarely, and let the
track coast. Weighting by P_d / P_d,max rewards close, clear views.
</details>

<details><summary><b>11. What is the planning margin, and why 3°?</b></summary>

Planning pretends the sensor's minimum depression angle is 13° instead of 10°. Without it, the
planner chose points exactly on the edge of the field of regard, and a few metres of forecast error
put the vehicle outside it. With the margin set to 0, the Ridge Handoff check drops from 100 to 96
successes in 100 seeds, and the diagnostic calls all four losses missed, not infeasible (§13). The
M1b plan's recorded prototype measurements picked 3° as the smallest margin with no failures: 287,
299, 299 and 300 of 300 seeds at 0°, 1°, 2° and 3°.
</details>

<details><summary><b>12. Explain make-before-break. How does the old custodian know the new one has the vehicle?</b></summary>

The old custodian keeps its slot, now as a handover, and keeps watching and reporting. The new
custodian flies to its point and, once its own sensor updates the track, reports it. When that report
fuses into the old custodian's copy of the track (its perception logs every fusion by source), the
old custodian stops: the successor provably has a contributing detection. After 30 s without it, the
old custodian gives up and the record says so.
</details>

<details><summary><b>13. Where do identity collisions come from, what did the gate fix, and what is still open?</b></summary>

Identities are `(origin, sequence)` and converge by "lower wins" when tracks merge, but merges happen
per node, so one identity can name different vehicles at different nodes. M1a fused by identity
without a gate and could average two vehicles 500 m apart. Now an identity match needs the positions
to agree within a 99.99 % gate; otherwise the report associates by position, or starts a track under a
fresh local identity. That fresh identity stays private, because nobody else knows it: a public one
from the ground station (origin 0) would win every lower-wins contest forever. That stops blending.
It does not stop collisions, and nothing in M1b repairs them. Claims name slots by identity, so a
teammate that knows a custodian's identity as another vehicle reads the claim as covering that one
and takes the held vehicle under its own identity: two custodians on one vehicle. On Valley Watch
(M1), seeds 1–3, 24 such episodes lasted over 30 s, the longest 552.0 s, and in 98.6 % of their
vehicle-ticks the identity lay more than 50 m away at the other custodian (§6). The planned design:
a track whose identity match is gated out goes private and yields, or claims carry a position so
duplicate custody is detectable, judged over at least 20 paired seeds.
</details>

<details><summary><b>14. Why do only custodians report?</b></summary>

Fusion cost is reporters × receivers: with every seer reporting, a crowded area floods the mesh and
every receiver fuses several copies of the same information. Spec §6.3 makes custodians the
broadcasters. A confirmed track nobody holds is still reported, after 0.5 s, so newly found vehicles
reach the ground station. On Valley Watch track reports are 0.52 messages per drone-second under
custody against 1.98 under patrol. The M1b plan's recorded prototype measurement compared the two
reporting rules directly on seed 1: 795 against 1,068 µs per tick, and 217,226 against 367,898
messages.
</details>

<details><summary><b>15. What's your custody definition, and why not a bare 3σ gate?</b></summary>

Held means: the vehicle is inside the track's 3σ gate, the assignment pairs them, and the track had a
contributing measurement in the last 5 s. The 3σ gate alone grows with a coasting track's covariance
and "held" vehicles hundreds of metres away (418.6 m on test ridges before the change). Five seconds
is the spec's own freshness line for drawing tracks, so held means "the operator sees a fresh track
on it".
</details>

<details><summary><b>16. How did you set the Valley Watch threshold? Is it meaningful when runs are deterministic?</b></summary>

Mean over seeds 1–20 minus two standard errors of that mean, rounded down. On the plan's baseline
(0.8275) that gave 0.80, which the owner chose. The shipped code's baseline is 0.8283 with
mean − 2 SE = 0.8104, so the same formula now gives 0.81; the gate stays at the owner's 0.80, which
the data supports, and raising it is the owner's call. Each seed is deterministic, but the seeds
sample different vehicle routes and spawns; the threshold guards against a change that lowers custody
by more than seed-to-seed spread explains. It is a regression guard, not a confidence statement
about the real world.
</details>

<details><summary><b>17. How did you make "in position before line of sight is lost" measurable, and what's weak about it?</b></summary>

A window from 300 m before the crest to 400 m past it; success when at every tick some drone holding
or handing over the slot can observe the vehicle. It measures the outcome the operator cares about
(the vehicle never goes unwatched) rather than the mechanism, and the spec was amended to say so.
Weakness: only 49 of 100 seeds had more than one drone hold custody inside the window; in the other 51
one custodian kept the vehicle in sight throughout. All 49 kept it in sight. The count also includes
drones already holding the slot when the window opened, so it can overstate how often custody changed
hands. It is printed beside the result so nobody mistakes one for the other.
</details>

<details><summary><b>18. A crossing fails. How do you tell a terrain limit from an algorithm miss?</b></summary>

Classify every lost tick against the planner's whole candidate set: the ring points around the
vehicle's true position at every bearing and altitude, plus every drone's own position. If none of
them could have seen the vehicle (same sensor model, real depression limit, terrain ray), the tick is
infeasible, and no allocation could have saved it. If one could, it is missed. On a 350 m ridge all
140 lost ticks were missed, so the three failures are the algorithm's. The plan's trace showed why: a
lone custodian sank to a lower observation height while still short of its point. The caveat is that
"missed" ignores reachability. A stricter version would also ask whether some drone could have
reached a seeing point in time.
</details>

<details><summary><b>19. How do you know the brain never uses truth?</b></summary>

The brain lives in `skein-autonomy`, which depends only on `skein-model`; a CI script checks the
dependency graph. Everything it knows arrives through `LocalView`: its own detections, messages, the
public map and mission data, its own parameters. The Ridge Handoff check and the evaluator read truth,
but they live in the engine and feed nothing back.
</details>

<details><summary><b>20. Why did you change the drone physics?</b></summary>

The owner asked for realistic figures, and they mattered: the M0 model limited heading rate like a
fixed-wing aircraft, so custodians overshot their observation points and circled back. A multirotor
tilts to accelerate in any direction: it stops in 22.5 m from cruise and turns within 45 m. By the
M1b plan's recorded prototype measurements, Ridge Handoff held in 300 of 300 seeds with the new model
against at best 283 of 300 with the old one; this release's 100-seed check gives 100 of 100. The
figures come from Blue UAS-cleared aircraft of the class (Skydio X10D, Parrot ANAFI USA), with a
conservative 5 m/s² acceleration.
</details>

<details><summary><b>21. How would a central assignment compare?</b></summary>

The Hungarian algorithm on the same bids gives the optimal assignment, which upper-bounds the
auction's total score. But it needs every bid at one node and the answer sent back, and it is a
single point of failure. The auction converges to a conflict-free assignment in a couple of rounds
and degrades gracefully. Spec §6.10 keeps the central solver as M5's baseline; comparing both under
message loss is the interesting experiment.
</details>

<details><summary><b>22. Why does Valley Watch custody stop near 0.87?</b></summary>

Seed 1 gives 0.8665 (the 20-seed mean is 0.8283). Custody counts every tick of every vehicle from
the start, found or not, and most of the gap is time before a vehicle is found. The committed
per-vehicle figures ([`valley-watch.json`](../metrics/valley-watch.json): `first_detection_s`,
`first_held_s`, and `custody_fraction` × 12,000 held ticks) split seed 1's 144,000 vehicle-ticks
(12 vehicles × 12,000 ticks) into 124,786 held and 19,214 not. Of those 19,214, 17,162 (89.3 %) came
before the vehicle's first detection (mean 143.01 s per vehicle), 262 between first detection and
first hold, and 1,790 after the first hold. From the tick each vehicle was first held, it stayed held
98.5 % of the time (124,786 of 126,576 vehicle-ticks). Under patrol
([`valley-watch-m0.json`](../metrics/valley-watch-m0.json)) that figure is 94.9 % (112,785 of
118,753), and 24,877 of its 31,215 unheld vehicle-ticks (79.6 %) came before first detection,
including all 12,000 of the vehicle it never found. So faster search is the main lever. After the
first hold, breaks come from identity swaps where vehicles meet (all 116 swaps were crowded) and
from moments when the custodian is in transit; better association and relays are the levers there.
</details>

<details><summary><b>23. What's the weakest part of M1b?</b></summary>

Three things, each measured in its own units (unheld vehicle-ticks, vehicle-ticks with a wasted
custodian, identity swaps), so the order is not a ranking. First, slow search: 89.3 % of Valley
Watch seed 1's custody gap is time before a vehicle's first detection (Q22), and search chases
staleness, not probability. Second, identity collisions: nothing in M1b repairs one identity naming
different vehicles at different nodes, and it can leave one vehicle with two custodians for minutes
(24 episodes over 30 s on seeds 1–3, the longest 552.0 s), each wasting a custodian (§6). Third,
association where vehicles meet: every identity swap in both Crossing and Valley Watch happened with
another vehicle within 100 m. Custody can't fix a tracker that confuses two vehicles; JPDA or MHT
can. After those: positioning ignores the flight to the point, which the tall-ridge diagnostic
exposes, and the forecast makes a single guess at junctions.
</details>

<details><summary><b>24. A track leaves the high-priority area while two drones hold it. What happens?</b></summary>

Its slot count drops from two to one. The drone holding (or handing over) slot 1 notices at its next
allocation round, releases the slot and goes back to search with `SlotRetired` in its record; slot 0's
custodian is unaffected, so no make-before-break is needed. Without it, the second custodian followed
the vehicle and kept reporting until the track dropped. Measured over seeds 1–10, retiring saves 29.5
of 493.8 bytes per drone-second (5.9 %) and changes nothing else beyond noise. Boundary flicker was checked
too: 2 of 51 retirements re-opened within 10 s, so a grace period buys nothing.
</details>

<details><summary><b>25. A track is renamed. What has to follow the rename, and why does the order inside a step matter?</b></summary>

The custodian's slot follows its track, and every stored claim on the old identity must move to the
new one; otherwise a teammate that renamed the same track sees the slot as unclaimed and wins it for
free before the holder's next round. The claim rename runs after the inbox is merged: a claim on the
old identity can arrive in the same inbox as the report that causes the rename, and merge keeps a
claim only when it is strictly newer, so renaming first would let the old identity back in. Two tests
pin both cases.
</details>

<details><summary><b>26. Your seed-1 numbers differ from your plan's prototype. How do you know you didn't introduce a regression?</b></summary>

By measuring, over paired seeds. Disabling all three execution-time changes reproduces the plan's
prototype exactly (seed 1: 0.8725, 111 identity changes, 90 swaps), so any difference is theirs.
Over seeds 1–20 the shipped code and the plan differ by +0.9 ± 4.1 identity changes, −1.1 ± 3.6 swaps
and +0.0009 ± 0.0014 custody: noise. Seed 1 alone swings from 111 to 177 identity changes across
trivial variants. The one real effect is on message load: over seeds 1–20 the shipped code sends 24.2
fewer bytes per drone-second than the plan's 486.0 (about 5 %), which the variants trace to the slot
release. The lesson: never compare identity metrics between code versions on one seed.
</details>

<details><summary><b>27. Your maneuvering NEES went from 6.4 to 8.7 between milestones. Was the filter getting worse?</b></summary>

No. The filter code and its parameters did not change in M1b, and the rise is mostly small-sample
noise ([NEES attribution record](../releases/m1b-nees-attribution.md)). Four points:

- **Heavy tails.** The test's figure is a mean of 68–76 samples over 10 seeds. Samples within 2 s of
  the vehicle's instantaneous U-turn at a road end average 54.5 to 79.0 depending on the commit,
  against 4 for a consistent filter, so a couple of them move the mean. On the test's seeds, two
  U-turn samples that the new flight paths brought into custody account for 2.126 of the 2.396 rise
  (8.817 − 6.421), and
  a single 10-seed block ranges from 4.56 to 11.41 (10th–90th percentile, at M1a's commit).
- **Sampling conditioned on custody.** NEES is sampled only while the vehicle is held. At a U-turn a
  fresher track is both more likely to be held and scores the same velocity error much harder,
  because its velocity covariance is tighter. The 5 s custody rule changed which samples count, not
  any estimate.
- **Paired, many-seed comparison.** Vehicle truth is identical across commits for a given seed, so
  commits can be compared sample for sample. Over seeds 101–500 the flight change moved the mean by
  +0.15 (95 % CI −0.43 to +0.74, not significant), and the 5 s custody rule lowered it by about 1.3
  (7.93 → 6.66). The expected value is 6.65 over 500 seeds at M1b, against 7.71 at M1a.
- **The real problem.** The filter is overconfident while the vehicle maneuvers, at every commit: the
  excess is velocity error after a U-turn, a jump of twice the vehicle's speed in one tick that a
  constant-velocity filter cannot follow. That is the IMM case (spec §6.10), unchanged since M1a.
</details>

---

## 13. Try it

```bash
# The auction: unit tests, the convergence property test and the settling printout
cargo test -p skein-autonomy --lib auction -- --nocapture

# Search and the custody brain, driven through decide() with hand-built views
cargo test -p skein-autonomy --test search
cargo test -p skein-autonomy --test custody

# Crossing swaps, and the two behaviour checks CI runs
cargo test --release -p skein-engine --test crossing -- --nocapture
cargo build --release -p skein-cli
./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100
./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80

# The tall-ridge diagnostic: terrain limits versus misses (reported, not gated)
./target/release/skein handoff --ridge-height 350 --seeds 100 --min 0
./target/release/skein handoff --ridge-height 450 --seeds 100 --min 0

# Custody quality on Valley Watch (M1), seeds 1–3: duplicate custody, record alternatives, links
cargo test --release -p skein-engine --test custody_quality -- --ignored --nocapture

# Watch it: custody links from drones to tracks
cd web && npm run wasm && npm run dev   # http://localhost:5190
```

**Remove the planning margin.** Scenario files override every parameter, so try it without touching
code:

```bash
sed 's/"planning_margin_deg": 3.0/"planning_margin_deg": 0.0/' scenarios/ridge-handoff.json > scenarios/ridge-no-margin.json
./target/release/skein handoff --scenario scenarios/ridge-no-margin.json --seeds 100 --min 0
rm scenarios/ridge-no-margin.json
```

Successes fall from 100 to 96. 54 seeds have more than one custodian in the window, and in 4 of them
the vehicle is lost. The diagnostic's split says whose fault that is: `"failed_infeasible": 0,
"failed_missed": 4`, with 252 missed ticks and none infeasible. The terrain allowed a view every
time; the drones sat on the edge of the field of regard. Look at a failure's window and ask where the
custodian was when line of sight broke.

**Remove the hysteresis.**

```bash
sed 's/"hysteresis": 0.1,/"hysteresis": 0.0,/' scenarios/crossing.json > scenarios/crossing-no-hysteresis.json
mkdir -p target/try
for name in crossing crossing-no-hysteresis; do
  for s in 1 2 3 4 5 6 7 8 9 10; do
    ./target/release/skein run --scenario scenarios/$name.json --seed $s --out target/try/$name-$s.json > /dev/null
  done
done
rm scenarios/crossing-no-hysteresis.json
python - <<'EOF'
import json
for name in ['crossing', 'crossing-no-hysteresis']:
    runs = [json.load(open(f'target/try/{name}-{s}.json', encoding='utf-8')) for s in range(1, 11)]
    e = [r['evaluation'] for r in runs]
    print(name, 'transfers', [r['metrics']['custody_transfers'] for r in runs],
          'custody', sum(x['custody_fraction'] for x in e) / 10,
          'identity changes', sum(x['id_changes'] for x in e), 'swaps', sum(x['swaps'] for x in e))
EOF
```

It prints:

```text
crossing transfers [14, 17, 10, 12, 20, 11, 13, 17, 23, 18] custody 0.9820958333333334 identity changes 390 swaps 339
crossing-no-hysteresis transfers [17, 34, 35, 35, 27, 29, 27, 24, 36, 30] custody 0.9723666666666666 identity changes 349 swaps 305
```

Custody transfers over seeds 1–10 rise from 155 to 294, and every seed rises: slots change hands for
bids that are barely better. Mean custody falls from 0.9820 to 0.9723, while identity changes and
swaps do not rise.

---

## 14. Further reading

- H.-L. Choi, L. Brunet, J. P. How, "Consensus-Based Decentralized Auctions for Robust Task
  Allocation," *IEEE Transactions on Robotics* 25(4), 2009. CBBA, the protocol §4 simplifies to a
  bundle of one.
- D. P. Bertsekas, "The auction algorithm: A distributed relaxation method for the assignment
  problem," *Annals of Operations Research* 14, 1988. Why auctions with a minimum raise terminate.
- B. P. Gerkey, M. J. Matarić, "A formal analysis and taxonomy of task allocation in multi-robot
  systems," *International Journal of Robotics Research* 23(9), 2004.
- M. Shapiro, N. Preguiça, C. Baquero, M. Zawirski, "Conflict-free Replicated Data Types,"
  SSS 2011. Semilattices and state-based replication: the coverage map and the claim table.
- J. Cortés, S. Martínez, T. Karataş, F. Bullo, "Coverage control for mobile sensing networks,"
  *IEEE Transactions on Robotics and Automation* 20(2), 2004.
- B. O. Koopman, *Search and Screening: General Principles with Historical Applications*, Pergamon,
  1980; L. D. Stone, *Theory of Optimal Search*, Academic Press, 1975. The probability-map search
  that replaces staleness.
- A. J. Viterbi, A. M. Viterbi, K. S. Gilhousen, E. Zehavi, "Soft handoff extends CDMA cell coverage
  and increases reverse link capacity," *IEEE Journal on Selected Areas in Communications* 12(8),
  1994. Make-before-break handoff in cellular networks.

---

## Since this note

`docs/metrics/valley-watch.json` is seed 1 of Valley Watch on the code as it stands, and
`valley-watch-m0.json` the same world under patrol. Both have been made again with each change of
behaviour since M1b, most lately in v0.3.2, where a drone reads a teammate's claim by position
([design note](../specs/2026-11-24-identity-under-scarcity.md)). The table covers the figures this
note gives from those two files, and the fault its §6 measures. The note's other numbers were not
read again here.

| The note says | Where | The file says now | File | Last held at |
|---|---|---|---|---|
| Valley Watch, seed 1: custody 0.8665; by the candidate rules 0.8680, 0.8665, 0.8676, 0.8654 and 0.8666 | §1; §7's table; §9's table; §10; §12, question 22 | 0.8800; by the rules, in the table's order, 0.8811, 0.8800, 0.8810, 0.8786 and 0.8799 | `docs/metrics/valley-watch.json`, `evaluation.custody_fraction` and `custody_by_rule` | `62d1693` |
| The M1 custody column: breaks 262; identity changes and swaps 139 and 116; mean time to first detection 143.01 s; mean and maximum position error 4.83 m and 77.32 m; messages and bytes per drone-second 3.52 and 478.97; custody transfers 262 | §9's table; §10 repeats three of them | 274; 151 and 120; 127.12 s; 3.80 m and 109.33 m; 4.50 and 976.53; 84. All 12 vehicles are detected, as before. Two of these are no longer the same measure: position error has been taken over the full association since `e269c96`, and the transfers fell with M2a's rule that a custodian keeps station with its vehicle (`e0ab314`: 262 to 84) | The same file: `evaluation.breaks`, `id_changes`, `swaps`, `time_to_first_detection.mean_s`, `position_error_m`; `load.drone_mean`; `metrics.custody_transfers` | `62d1693` |
| The M0 patrol column: mean and maximum position error 4.75 m and 75.15 m; bytes per drone-second 390.09 | §9's table; §7 gives the maximum as 75.1 m | 6.36 m and 563.06 m, taken over the full association since `e269c96`; 411.94. The column's other cells are unchanged: 0.7832, 312, 161 and 107, 11 of 12, 117.06 s, 2.98, 0 | `docs/metrics/valley-watch-m0.json`, the same keys | `c1e551b` for the position error; `d1db73a` for the bytes |
| Seeds 1 to 20: mean custody 0.8283, standard deviation 0.0401, range 0.7737 to 0.9188, mean less two standard errors 0.8104; threshold 0.80 | §7, "The threshold"; §10 | 0.8357, 0.0393, 0.7660 to 0.9152, 0.8181. The threshold is 0.80, as it was | `docs/perf/m2b/custody.json`, `mean`, `seeds[].custody_fraction`, `threshold` | The note's figures are `skein check-custody`'s printed output at M1b. No file of that time held them |
| Seed 1's 144,000 vehicle-ticks: 124,786 held and 19,214 not; of the 19,214, 17,162 (89.3 %) before the vehicle's first detection (mean 143.01 s a vehicle), 262 between first detection and first hold, 1,790 after the first hold; from first hold, held 98.5 % of the time (124,786 of 126,576); all 116 swaps crowded | §10; §12, question 22 | 126,722 held and 17,278 not; of the 17,278, 15,254 (88.3 %) before first detection (mean 127.12 s), 354 between, 1,670 after; from first hold, held 98.7 % (126,722 of 128,392); all 120 swaps crowded. Under patrol the split is unchanged: 112,785 of 118,753, and 24,877 of 31,215 | `docs/metrics/valley-watch.json`, `evaluation.vehicles[]` (`custody_fraction`, `first_detection_s`, `first_held_s`), `swaps`, `crowded_swaps`; `valley-watch-m0.json` | `62d1693` |
| "nothing in M1b repairs a collided identity": 24 of 655 duplicate-custody episodes over 30 s on Valley Watch (M1), seeds 1 to 3, the longest 552.0 s; the design "carried to M1c or M2" | §6; §10; §11; §12, questions 13 and 23 | v0.3.2 built the second of the two designs the note names: claims carry a position. On Valley Watch, seeds 1 to 20, every seed had an episode over 30 s before it and none has one after, and the longest fell from 1,039 s to 7.5 s. The fault still starts as often, and names still diverge ([v0.3.2 study note](v032-identity.md), §6 and §10). The note's own count is of M1's code, printed by a test, and was not made again | `docs/perf/identity/gate.json`, `rows[0]`; `before.json` and `after.json`, `cells[0].mean.duplicate_longest_s` | A test's printed output at `36840c7` |
