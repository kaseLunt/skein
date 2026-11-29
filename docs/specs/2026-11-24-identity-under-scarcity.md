# Identity under scarcity: two custodians of one vehicle contend for it

Status: design for v0.3.2. Short on purpose. What is built here was designed in the
[M2 spec](2026-09-28-m2-contested-design.md) (§5, and §13's Identity and Heal convergence rows) and deferred. This note
says why it is built now, how much of it, what is measured before and after, and what it will move.

## Why now

A claim names its slot by a track's identity, and identities diverge between drones. M1b measured what that does: on
Valley Watch, 24 episodes of two custodians on one vehicle lasting more than 30 s in three runs, the longest 552 s,
7.4 % of the vehicle-time, 98.6 % of it identity collisions (M1b study note, §6). The M2 spec designed the answer and
it was put off, because at fifty drones a wasted custodian costs little: a searcher is always passing.

Three things have changed.

1. **A scarce fleet makes it the first thing that matters.** The scarce-fleet pilot's review counted, at twelve
   drones, 0.65 drones on a vehicle another already holds under another name while 2.65 of the twelve vehicles have
   no drone on them ([its note's addendum](2026-11-23-scarce-fleet.md)). The figure is from a probe that is not
   committed. This slice commits the count.
2. **No comparison of the arms can be read until it is fixed.** The station assigns over one picture and carries 0.03
   such drones. Any question that sets the auction against the controller measures this first.
3. **It is a candidate for something v0.3 left open.** The controller led the auction by a third of a point of custody
   even on a perfect network, and the cause was narrowed and not found. One side deciding over one picture and the
   other over names that have diverged is a mechanism for it. That is a prediction, written here before it is tested.

## What is built, in this order

**1. The count, before anything else changes.** In the evaluator, against the truth, as the M2 spec's §13 defines a
custodian and a duplicated vehicle:

- duplicate-custody episodes, those over 30 s, and the longest (the spec's gate figure);
- drones on duty on a vehicle whose slots are already filled, as a mean over the run;
- vehicles with no drone on duty, as a mean over the run and as episodes over 30 s;
- how often one identity stands for two vehicles at two drones, and how often one vehicle stands under two.

It is read on the code as it is and committed as the "before": Valley Watch on the ideal channel, from launch, at
its fifty drones on seeds 1 to 20, which are the gate's, and at sixteen and twelve drones on seeds 101 to 120. The
smaller fleets take other seeds so that the scarce-fleet study's own, 1 to 60, stay unread at those sizes until that
study is defined again. The count changes no decision, so no committed run changes but for its final digest.

**2. Claims carry position** (M2 spec §5.2, as designed): a claim gains the claimant's estimate of the track's
position at the claim's tick; each round a receiver resolves every claim it knows to one of its own tracks by gated
association at the claim's tick; several claims may resolve to one track, which is how two custodians of one vehicle
under two names meet, contend for the slot and leave the higher bid; a claim that resolves to nothing stands under
its identity as before. The evaluator reports claims resolved to the wrong vehicle.

The spec's constants are proposals (a claimant error of 20 m, a cost of 4.0 for an identity that differs, the gate at
18.42). The pilot's worlds have a pair of vehicles within 30 m of each other in 14 % of seconds, so they are checked
against that geometry first: on fixtures and on counts of claims resolved rightly and wrongly, not on custody. They
are fixed, with the reason, before the "after" is read, and not changed once it has been.

**3. The central arm's two places that match by name what they should match by position.** The station gives the
holder's bonus by a slot's identity, and so withholds it from some holders already on their vehicle and gives it to
others on another's slot. A drone given a slot takes it under its own name for the track and drops the station's
entry of that name, which is how two drones come to hold one name. Both resolve by position, by the same rule as a
claim.

**4. The spec's heal property** (§13): after a heal, no vehicle is duplicated within three allocation rounds, on
random static worlds with near-coincident vehicles.

## What is measured, and what would count as what

- **The gate is the spec's**: duplicate-custody episodes over 30 s on Valley Watch, ideal, seeds 1 to 20, paired
  before against after. It passes if the mean paired reduction less two standard errors is above zero. The other
  counts are reported beside it at fifty, sixteen and twelve drones, each seed's figure with the means.
- **Nothing else may get worse unseen.** Every existing gate passes on the new code. Custody, transfers and churn on
  Valley Watch are reported before and after, paired. If two custodians contending costs a vehicle its custodian more
  often than it frees a wasted one, that shows here, and it is said.
- **v0.3's study is run again**, whole, as its own rule requires when an arm changes. Its last reading is kept as
  `sweep-third.json`. The prediction: the decentralized team's custody rises, and the controller's lead over it at the
  undisturbed settings is smaller than a third of a point. If the lead is unchanged, diverged names were not its
  cause, and that is the finding. The README, About and the study note follow the new file, whichever way it reads.

## What this moves

Every run of every arm. The auction decides differently, so every committed digest, summary and gate reading is made
again, and the moments the tour and the screenshots stand on are found again by their premises, as when the rule that
keeps a custodian on a vehicle it can follow landed in M2a. The saved state and the claim's encoding change, so the
snapshot format moves and a claim costs 16 bytes more, which the bytes report.

It is done in two steps that can each be checked alone: the count, which moves final digests only, with that shown;
then the behaviour.

## Rules that hold

- A claim's position is the claimant's own estimate. Only the evaluator reads the truth.
- The comparison's fairness rules: one rule for resolving by position, shared in code by the auction and the central
  arm. The two arms that read no claims gain nothing from it, by their definitions, and that is stated wherever they
  are compared.
- Determinism and parity as ever. Each new path gets a parity case through it.
- One adversarial review of the count before the behaviour is built on it, and one of the whole before it merges.

## Not in this slice

- **The tracker still lets a passing vehicle capture a track.** This slice makes the team recover when that leaves
  two custodians on one vehicle. It does not stop it. Association through a pass is a slice of its own.
- The spec's §5.3 (a high-priority reference that carries the station's estimate) and §5.4 (an identity's originator
  has authority over it; a report-age gate). A name that stands for two vehicles is common and, by the pilot's review,
  costs the auction under a second each time. They wait unless the count says otherwise.
- The scarce-fleet study. Its second addendum is written after this slice, on a new pilot and a new count.
- Anything new on the console. A drone's card and the map are checked for what they now say, and a change that is
  needed for them to stay true is in; a new feature is not.

## Addendum: what the gate reads, fixed before anything decides differently

Written after the count was built and reviewed, on code that still decides as v0.3's does. No run has been made with
a change to any decision.

### What the review of the count found

The count is the M2 spec's, clause for clause: a recount written from the spec's text agreed with it on 100 runs. It
changes no behaviour: 24 runs across the scenarios and arms are byte-equal on the two builds but for the final digest
and the new section. As the "before" of a gate it had four gaps.

1. **A drone handing over is in neither figure.** The spec leaves it out of duplicate custody, and the count left it
   out of the surplus too. A hand-over lasts up to 30 s, which is the length an episode must pass to count, and it is
   where the loser of a contended slot goes. Two drones on one vehicle that take turns of 25 s read as no duplicate
   at all.
2. **The gate's figure moves with the mapping.** An estimate stands for the vehicle nearest it on each tick, with no
   memory, so when two vehicles pass, one episode can be cut in two. The 4.55 episodes over 30 s a seed read 3.1 to
   3.4 under four mappings that do not flip at a pass. The duplicated vehicle-ticks move by under 1 %.
3. **The vehicles with no drone on duty are mostly vehicles not yet found.** Of 1.93 a tick at fifty drones, 1.84 are
   before the vehicle was first attended. As counted, the figure could not show custodians dropping out.
4. **The file sets the arms side by side at scarce fleets.** See the last section.

### What the count gains first

Each of these is read on the code as it is, and is in `docs/perf/identity/before.json` before anything decides
differently:

- the drones on duty beyond a vehicle's slots, a drone handing over included, beside the custodians alone;
- the episodes over 30 s with a gap of less than one allocation round, ten ticks, bridged: such an episode runs from
  its first duplicated tick to its last, and the gap's ticks are not duplicated ticks;
- the vehicles with no drone on duty, counted from each vehicle's first attended tick;
- Valley Watch on the radio channel, seeds 1 to 20, which the spec asks to be reported;
- two cells to tune on, decentralized, each with its own "before": fifty drones on seeds 21 to 40, and twelve on
  seeds 201 to 220;
- the commit the file was read on.

### The gate

Valley Watch, ideal channel, fifty drones, decentralized, seeds 1 to 20. Each seed's "after" is paired with its
"before" in `before.json`. For a figure, d is before less after on a seed, and SE is the sample standard deviation of
the twenty d over √20.

| | Figure | Rule |
|---|---|---|
| 1 | Duplicate-custody episodes over 30 s, by the spec's mapping: the spec's gate | passes if mean d − 2 SE > 0 |
| 2 | The same with gaps under one round bridged | passes if mean d − 2 SE > 0 |
| 3 | Duplicated vehicle-ticks | passes if mean d − 2 SE > 0 |
| 4 | Drones on duty beyond a vehicle's slots, hand-over included | passes if mean d − 2 SE > 0 |
| 5 | Vehicles with no drone on duty, from first attended | fails if the mean rise − 2 SE > 0 |
| 6 | Custody in the operator's picture | fails if the mean fall − 2 SE > 0 |
| 7 | Custody transfers | fails if the mean is more than 10 % above its "before" |
| 8 | Flips | fails if the mean is more than one a seed above its "before" |

The gate passes when all eight hold. Every figure is reported with its mean, its standard error and each seed's pair,
whichever way it reads. Reported with no rule: every count at sixteen and twelve drones, the radio channel, the claims
resolved to the wrong vehicle, the names, and the other churn figures.

Rows 2 to 8 are there because row 1 alone can pass with the fault in place:

- the loser sits in hand-over, or two drones take turns on one vehicle (row 4);
- a duplicate is broken for a tick or more at least every 30 s, by a tick of hand-over, a slot let go and taken again,
  or the mapping's flip at a pass (row 3, and row 2 where the break is shorter than a round);
- the second drone takes a second slot on a vehicle that has one (row 4);
- custodians give up their vehicles, so that fewer are doubled and more are unwatched (rows 5 and 6);
- a claim resolved to the wrong one of two vehicles close together makes that vehicle's custodian yield (rows 5 and 6,
  and the count of claims resolved wrongly);
- two custodians trade a slot back and forth (rows 7 and 8).

And row 1 can fail with the fault fixed. One long episode split in two raises it, which is why rows 2 and 3 stand
beside it and why neither replaces it. With a standard deviation of 3.1 on a mean of 4.55, a fall of less than about
two fifths will not clear two standard errors on twenty seeds. The central arm, which assigns over one picture, has no
episode over 30 s in any of its 60 runs: that is the size of fall a repair should show.

### The gate as computed, and what its rows leave out

`node tools/metrics/identity.mjs --gate AFTER.json` reads the table above. It was written, and tested on made-up
readings with a holding and a failing case for each row, while no "after" existed. `tools/metrics/identity.test.mjs`
holds `before.json` to its SHA-256, so the file the gate pairs against cannot change unseen. The "before" was read on
`93c947e`, the last commit to touch the code before the rule changes.

The gate cell's "before", a seed:

| | Figure | Mean | Standard deviation |
|---|---|---|---|
| 1 | Episodes over 30 s | 4.55 | 3.12 |
| 2 | The same, gaps under a round bridged | 3.00 | 2.03 |
| 3 | Duplicated vehicle-ticks | 8,666 | 6,358 |
| 4 | Drones on duty beyond slots, a tick | 0.850 | 0.542 |
| 5 | Vehicles with no drone on duty, from first attended, a tick | 0.086 | 0.042 |
| 6 | Custody | 0.8330 | 0.0386 |
| 7 | Transfers | 59.65 | 16.1 |
| 8 | Flips | 1.80 | 1.77 |

Where the table left room, the computation reads it so:

- Rows 1 to 3 are whole counts a seed, and rows 4 and 5 the mean a tick. The standard error has n − 1 below the line.
- Rows 7 and 8 are read on the twenty seeds' sums. Row 7 fails when the "after" has more than 1,312 transfers against
  the 1,193 before, and row 8 when it has more than 56 flips against 36. Exactly 10 % above, or exactly one a seed,
  holds.

Four things the rows do not do, known before any "after":

- **Row 2 bridges a gap of one to nine ticks and no longer.** A slot let go and taken again comes back a round or
  more later, and a pass can hold the mapping on the other vehicle for seconds. Both end the episode in row 2 as in
  row 1. Neither lowers row 3, which counts the duplicated ticks themselves, or row 4.
- **Row 5 is a count and not a rate.** It starts at each vehicle's first attended tick, so a team that finds a
  vehicle sooner has longer in which to leave it, and the row can rise with no custodian leaving. That errs towards
  failing, and the row is read as written. Beside it, with no rule, goes the same count over the vehicle-ticks from
  first attended, which the file gives: in the "before" a vehicle once found has no drone on duty for 0.86 % of its
  ticks.
- **Row 6's custody rows carry no digest.** They are `check-custody`'s on the scenario, seeds and build of the
  count's rows, and the file names one commit for both.
- **The "after" is made whole.** The computation asks for all seven cells, so the cells on seeds 101 to 120 are read
  in the one pass that reads the gate's, after the code is fixed.

### Seeds, and the order of work

- The rule is tuned on the two cells named for it, where anything may be read. Its constants are chosen by the claims
  resolved rightly, wrongly and not at all, and are written into this note with the reason.
- How they are chosen is fixed here, before the rule is built. A claim is resolved *rightly* when the receiver's
  track it resolves to stands for the vehicle the claimant's track stood for at the claim's tick, *wrongly* when that
  track stands for another vehicle, and is *missed* when it resolves to none while the receiver holds a confirmed
  track that stands for that vehicle. The grid is σ_c of 10, 20 and 30 m, a cost for another identity of 0, 4 and 9,
  and a gate of 9.21, 13.82 and 18.42. A point's figure is the share of those three that are wrong or missed, taken
  in each cell and averaged over the two. The spec's proposed point (20 m, 4, 18.42) is kept if its figure is within
  a twentieth of the lowest. Otherwise the point chosen is, among those within a twentieth of the lowest, the one with
  the fewest resolved wrongly.
- The gate's eight rows are read on the tuning cells too, as a rehearsal. They choose nothing.
- The code is reviewed before it is fixed, by a reviewer held to the same seeds. A fault found after the gate's seeds
  are read can only be mended as a second attempt.
- The code is then fixed at a commit this note names. Only after that is it run on seeds 1 to 20 at fifty drones, or
  on seeds 101 to 120.
- If the gate fails, that is what is reported. A second attempt is a new addendum, and is read on seeds not read
  before, 41 to 60.

### Where this departs from the M2 spec

- **The "before" is the code before this change, not the M1 release.** M2a changed which custodian keeps a vehicle,
  and a pairing against M1 would credit this slice with that.
- **Claims are kept and passed on as their claimant made them.** Today a drone that renames one of its own tracks
  rewrites every stored claim on the old name, another drone's too, and passes the rewritten claim on. Whether another
  drone's name and its own are one vehicle is what resolving by position decides, each round, so the rewriting goes.
- **A claim that resolves to nothing is not always left under its identity.** The spec leaves it there, "as in M1".
  Where the receiver holds a track of that identity and the claim's position fell outside its gate, the claim is
  about another vehicle by the receiver's own evidence: it is kept and passed on, and set against none of the
  receiver's slots. Left under its identity it would be read as a claim on the wrong vehicle, which is the fault this
  slice is for.
- **The central arm needs no new bytes.** The station's assignment already carries its estimate of every slot's
  track, and a heartbeat already carries the drone's estimate of the track it holds. A drone kept the first for its
  own slot alone, and the station compared the second by name. Both are resolved by the one rule.

### What has been seen at scarce fleets

The first committed `before.json` (`4def35d`) held the central arm at sixteen and twelve drones beside the
decentralized team, on Valley Watch, ideal, seeds 101 to 120. That is a contrast between arms at a scarce fleet, which
the scarce-fleet note had kept unread: vehicles with no drone on duty, 3.88 a tick under the team against 3.67 under
the station at twelve drones, and 2.84 against 2.58 at sixteen; vehicles never attended, 1.25 against 1.10 and 0.25
against 0.15; and no episode over 30 s under the station at either. It was counted from launch, so it is mostly the
search. The two cells are dropped from the file, since the gate does not use them and nothing more is to be read
there, and they stay in the history at that commit. The scarce-fleet study's second addendum lists them among what
had been seen when it was defined. That study's own seeds, 1 to 60 on Cut Off's world at those fleets, are unread.

## Addendum: the rule as built, its constants, and the commit the gate is read on

Written after the rule was built, tuned and reviewed, and before any run of it on the gate's seeds. What has been seen
of those seeds on the new code is five tests' failures, listed near the end.

### The constants: (10 m, 4.0, 18.42)

`docs/perf/identity/tuning.json` holds the grid's twenty-seven points on the two tuning cells, read on `460e085`, and
the rule's choice computed from its own counts.

| Point: σ_c, cost of another identity, gate | Wrong or missed, by the rule | Resolved wrongly |
|---|---|---|
| (30 m, 0, 18.42), the lowest figure | 0.384 % | 67,871 |
| (10 m, 4, 18.42), chosen | 0.393 % | 63,522 |
| (20 m, 4, 18.42), the spec's proposal | 0.411 % | 69,143 |

Read by name, as the code read them before, the same claims in the chosen point's runs are wrong or missed 6.3 % of
the time. Over the grid the figure runs from 0.384 % to 0.511 %.

**The rule's sentence admitted two readings, and which one holds was settled after the grid had been seen.** "Within
a twentieth of the lowest" does not say a twentieth of what. Read as a twentieth of the lowest figure, the proposed
point is 6.8 % above the lowest and is not kept; eight points are within the margin, and of them (10 m, 4, 18.42)
resolved the fewest wrongly. Read as a twentieth of the share, five claims in a hundred, every point of the grid is
within the margin and the proposed point is kept. The first reading is taken: the second can keep nothing out, and
the sentence was written to choose. The file gives both, as `choice` and `choice.absolute`.

When that was settled it was known that the point it gives holds all eight rows of the rehearsal on the fifty-drone
tuning cell, and that the proposed point fails one: row 7, with 1,278 transfers against a limit of 1,269. The
rehearsal chose nothing by the rule, and the reading of the sentence does not rest on it. The ruling should be
weighed knowing both.

**The choice is inside the seeds' noise.** By the review's bootstrap over seeds (20,000 draws, not committed), a
point's figure has a standard error of about 8.5 % of itself. The proposed point's figure over the lowest is 1.068,
with a 95 % interval of 1.003 to 1.141, and over the chosen point's 1.047, with 0.975 to 1.124. The rule picked a
point. The figure does not tell the chosen point from the proposed one.

What does tell 10 m from 20 m is outside the figure, and is in the file:

- Claims whose claimant's track stood for no vehicle when the claim was made are in none of right, wrong or missed.
  At fifty drones they are read 12,049, 29,606 and 39,281 times at 10, 20 and 30 m, as means over the nine points of
  each: a wider gate keeps such a claim in play.
- Row 5 after, at fifty drones, reads 0.051, 0.062 and 0.069 over the same nine points, against 0.099 before.
- Not every figure favours 10 m. At twelve drones row 5 after reads 0.518, 0.497 and 0.486, and the chosen point's
  0.561 against the proposed point's 0.476 (0.710 before).

**The gate's "99.99 %" is nominal.** d² is taken with a claimant's error of 10 m between estimates that differ by a
few metres, so it is not chi-square distributed, and no test says it is. 18.42 is a constant that was tuned.

The constants are applied in `04192a4`, which holds the one value that changed (σ_c), the tests that assert it and
the moments it moved, and nothing else.

### What the rehearsal read, and what is expected of the gate

At the chosen point on the tuning cells, the "before" first:

| | Figure | Fifty drones, seeds 21 to 40 | Twelve drones, seeds 201 to 220 |
|---|---|---|---|
| 1 | Episodes over 30 s | 6.05 → 0 | 2.45 → 0 |
| 2 | The same, gaps under a round bridged | 4.05 → 0 | 1.90 → 0 |
| 3 | Duplicated vehicle-ticks | 10,575 → 691 | 3,594 → 273 |
| 4 | Drones on duty beyond slots, a tick | 1.015 → 0.115 | 0.305 → 0.033 |
| 5 | Vehicles with no drone on duty, from first attended | 0.099 → 0.055 | 0.710 → 0.561 |
| 6 | Custody | 0.8349 → 0.8359 | |
| 7 | Transfers, the twenty seeds' sum | 1,154 → 1,114 | |
| 8 | Flips, the twenty seeds' sum | 45 → 40 | |

Expected on the gate's seeds, written before they are read, and no rule: rows 1 to 4 fall as here, row 5 does not
rise, and custody moves by about a tenth of a point. That last bears on this note's third reason for the slice. The
tuning cell does not favour the prediction that the team's custody rises by enough to close the controller's lead.
The prediction stands as written and is read on the study's rerun.

### Row 7 counts part of the repair, said before it is read

A transfer is a win that displaces a holder the winner read on its slot. Before this slice a drone that took a
vehicle a teammate held under another name read no claim on its slot: a plain win, and no transfer. It reads that
claim now, so the same take is a transfer, and part of an "after"'s transfers is the repair itself.

The row stays as written. Beside it the gate prints, with no rule, the transfers in which the displaced claim named
another track than the taker's own for the slot (`churn.transfers_from_another_name`): 88 of the 1,114 on the
fifty-drone tuning cell at the chosen point, and 129 of 1,278 at the proposed one.

The row can fail with nothing wrong. Over the eighteen points of the grid that give another identity a cost, the
"after" has 1.058 of the "before"'s transfers on average, with a standard deviation of 0.042, against the row's
limit of 1.10, and three of the eighteen fail. The chosen point reads 0.965, the lowest of the eighteen, and on other
seeds it should be expected nearer the middle. All nine points at which another identity costs nothing fail the row.

If row 7 fails alone on the gate's seeds, the gate has failed and that is what is reported. The count beside it will
say how much of the excess is takes that were not counted before. That is an explanation and not a pass. A second
attempt is a new addendum, read on seeds 41 to 60.

### What the rule does not do, known before the read

1. **Crossed names closer than about 21 m are resolved by name, wrongly, for good.** Names are crossed when one
   drone's name for one vehicle is another drone's name for a second. The cost of another identity then outweighs
   d², which happens when the vehicles are closer than about √(cost × (P + σ_c²)). On static worlds with exact
   detections a crossed pair up to 20.6 m apart leaves one vehicle with two custodians and the other with none, and
   from 20.7 m to 250 m the pair heals. With 5 m of noise an axis on every detection, 35 m to 150 m is clean; from
   25 m to 35 m the heal's duplicate ends within three rounds, and 22 of 255 worlds then have later episodes of a
   round or less, 28 in all, with a vehicle unheld for up to 5 ticks. The same worlds under each drone's own names
   have none, so this is the rule's limit and not the auction's. Below 25 m noise costs the tracker the pair. At the
   spec's 20 m a crossed pair 30 m apart is left duplicated for good.
   `crates/skein-engine/tests/heal_convergence.rs` pins each.
2. **The spec's heal row is of a world without noise, and holds without this slice.** With exact detections every
   drone's estimate is the same, σ_c and the gate never bind, and with claims read by name alone the row still
   passes: the names converge as reports are fused. What needs position is the crossed family above. With noise
   (256 worlds, pairs 25 m to 45 m apart, 40 rounds watched) the heal's duplicate ends within three rounds on all
   812 vehicles, and the row's ten rounds have none. Later there are seven episodes in three worlds, 81 ticks in
   all, the longest 30: a custodian outbid by a bid that moved holds on for up to three rounds. The same worlds read
   by name on `d6ce1ee` have seven too, six of them on the same ticks. Position ends the heal's own duplicate
   sooner: within one round on 724 of the 812 vehicles, against 529 by name.
3. **The gate reaches further the older the thing it places.** Process noise over the time since a claim was made
   is added to its covariance, as the spec designs. By the review's figures, around a track with 4 m of error the
   gate reaches 46 m for a fresh claim and 118 m at the lease's 5 s. A wider gate shrinks d², so the cost of another
   identity weighs more and an old claim is resolved more nearly by name: by the formula of the first limit, the
   distance under which crossed names are resolved wrongly is about 55 m at 5 s. That is computed, not measured.
   `ClaimTable::lapsed_on`, which read a lapsed claim of any age and so could record a plain win as a lease
   expiring, now reads one for a lease after it expired. The central arm follows an order for 10 s, where the gate
   reaches between 280 m and 300 m: a slot of the station's on another vehicle that near resolves to the drone's
   track. That is stated, pinned by a test, and not bounded in code.
4. **Names converge less than they did at a scarce fleet.** By the review's reading of the tuning cells, vehicles
   under two names a tick are 2.15 before and 1.64 after at fifty drones, and 0.84 before and 1.02 after at twelve.
   Its account, not traced further: a drone that reads its track's slot as held stays quiet, so a custodian under
   one name need not hear the other's, and both names stand. The rule takes a name as evidence, so names that stay
   apart cost it something.
5. **An operator's order is still matched by name.** The spec's §5.3 is not built. On Crossing seed 3, high
   priority on a name that stands for one vehicle at the station and for another at one of the drones gives the
   name's second slot on both, over 400 m apart
   (`crossing_parity_inputs_change_the_digest_and_do_what_they_are_for`). It is not new: the test's input had to
   name another track when the run moved, and the new one shows it.
6. **What the count of resolutions covers.** Every claim a drone's round read, in every round, including rounds
   under a live order or alone, where the reading decides nothing. Not the order's own resolutions at a drone, and
   not the station's of a heartbeat. The reading by name beside it is made inside the new run, and is not exactly
   what the old code read, which rewrote stored claims when the reader renamed a track.
7. **The rule mends what is heard.** See the next section.

### The radio channel, and a jammed one

Both tuning cells are on the ideal channel, where a claim is read within a second of being made. Two readings off
it, on seeds 21 to 40 at fifty drones, with no rule and no part in the choice:

- **Valley Watch on the radio channel** (`docs/perf/identity/radio-probe.json`): 0.429 % wrong or missed by the
  rule against 0.432 % on the ideal cell, and 7.4 % by name; no episode over 30 s on any of the twenty seeds;
  rows 3 to 5 at 705, 0.116 and 0.055, against 691, 0.115 and 0.055 on the ideal cell. The count has no reading by a
  claim's age, and this cell reads so nearly like the ideal one that it may hold few old claims. It shows the rule
  is not broken on the radio's path. It does not measure it at 5 s.
- **Valley Watch with the jammers on** (`scenarios/valley-watch-contested.json`; `skein check-identity --seeds 20
  --first 21` on `d6ce1ee` and on `1b6545d`, paired by seed; a probe that is not committed. 2026-11-28: it has
  been committed since, as `docs/perf/identity/contested-probe.json` with a `--verify-contested` of its own,
  `eb9bbe1`; the file's "after" half was made on `bf4f952`, whose code is `1b6545d`'s but for tests):

  | | Figure | Before | After |
  |---|---|---|---|
  | 1 | Episodes over 30 s | 14.15 | 7.65 |
  | 2 | The same, bridged | 11.80 | 7.15 |
  | 3 | Duplicated vehicle-ticks | 23,372 | 14,104 |
  | 4 | Drones on duty beyond slots, a tick | 4.04 | 2.69 |
  | 5 | Vehicles with no drone on duty, from first attended | 0.104 | 0.052 |

  Row 1's mean fall is 6.50 with a standard error of 1.16. The claims that are read there are resolved as well as
  on the quiet channel: 0.52 % wrong or missed by the rule, 14.5 % by name. The fall is about the whole of the fault
  on the ideal channel on the same seeds (6.05), and what remains is about what the jammers add to the "before"
  (14.15 against 6.05). The reading offered is that what remains is custodians that do not hear each other's
  claims, which no way of reading a claim can mend. That is an inference from these sums: the count does not say
  whether a duplicate's two custodians heard each other.

So the gate, which is on the ideal channel, measures the repair where every claim is heard. Under jamming about half
of the long duplicates remain, and that is said wherever the result is.

### What was reviewed, and what changed after

The rule as built in `d6ce1ee..79fe7b8` was reviewed by a reviewer held to the same seeds. It found no fault in the
auction, the central arm's two places or the count that would spoil one read. The count's existing rows are
unchanged in definition, so rows 1 to 5 pair honestly with the "before". Of its 37 mutants, 31 died to a test that
states the rule, four died only to a pinned moment or not at all, and two were equivalent.

What it asked for before the read, and where each went:

- the constants as a commit of their own (`04192a4`);
- row 7, as above (`23d6ff2`, `7f1ad22`);
- the noise in the choice and what the figure leaves out, as above;
- a bound on the age `lapsed_on` reads, and the order's reach stated (`ffa01dc`);
- tests that state the four rules its surviving mutants broke (`a5c3573`);
- the heal row's premise stated, a variant with noise, and the limits pinned at the constants chosen (`85d26e2`,
  `98f28eb`).

Two more changes came with them. `SNAPSHOT_FORMAT` is 13: the count's step took 12 and may be merged alone, and two
layouts under one number is what the number is there to prevent. The parity case that resumes inside an open
duplicate stands on Crossing seed 2509 (`05d3d22`): at the constants chosen, of Crossing's first 3,000 seeds 33 have
a duplicate open at the resume, the longest 13 ticks.

The changes made after the review were not put to a second reviewer. Three of them change what the code does: the
bound in `lapsed_on`, which changes a recorded reason and no decision; the count beside row 7, which adds to no
other count; and σ_c. They were read in full for this addendum. Two checks show they moved nothing the gate reads.
At `85d26e2`, before the constants changed, the points (20, 4, 18.42), (10, 4, 18.42) and (30, 0, 18.42) were run
again and each equalled `tuning.json` in every count, figure and rehearsal row. At `1b6545d` the scenario as
committed equals the file's (10, 4, 18.42) point likewise
(`node tools/metrics/identity-tuning.mjs --points 10,4,18.42`). The whole slice is reviewed again before it merges.

### What has been seen of the gate's seeds

Besides the "before", which is the design: no command that shows a custody, churn or identity figure is reported run
on Valley Watch seeds 1 to 20 or 101 to 120 since the rule was built, and none was run in writing this. The suite's
own tests did touch them:

- Two tests pinned a tracker's moment on seeds 1 and 8
  (`valley_watch_seed_1s_d2_links_t004_not_the_oncoming_t005_from_1641_to_1648`,
  `valley_watch_seed_8_drops_t007_where_it_was_last_measured_beside_t005`). Each failed on its premise when the rule
  was built and is ignored. A failure says that the moment is not in the new run, and no more.
- Three tests of the churn count run seed 13 for its first 1,000 and 850 ticks and seed 16 for its first 100, of
  12,000. They passed at the proposed constants, which said that seed 13's first 1,000 ticks had a flip and a chain.
  At the chosen constants each fails on its premise and is ignored: seed 13's first 1,000 ticks no longer have both,
  no chain completes between its ticks 600 and 850, and seed 16's first 100 ticks have no transfer that is rapid
  only through a rename.
- In those failures' output the churn counts of the two partial runs were printed, and the implementer of that step
  saw them. They are in no file and were not read in writing this.

None of it could steer a choice. The constants were settled from the tuning grid before those tests were run at
them, and after `04192a4` nothing under `crates/` changed but tests. What was seen bears on rows 7 and 8 alone, and
is 100 s and 10 s of two of the twenty runs' 1,200 s. The five tests are found again by their premises once the
gate has been read.

### The commit to be fixed

`1b6545d`. The gate will hold for an "after" read on a commit whose `crates/`, `scenarios/`, `Cargo.toml`,
`Cargo.lock`, `rust-toolchain.toml`, `tools/metrics/identity.mjs` and `tools/metrics/identity-lib.mjs` are that
commit's.

It is not fixed yet, because one condition of this note is not met on it: every existing gate passes on the new
code. The other scenarios' gates (Ridge Handoff, Cut Off's contact and intent, Far Valleys' mast, Stranded's
reconnect, the contested region) have not been run since the rule was built. The suite's tests show Stranded's time
to reconnect moved on the two seeds they pin, cut short: 12.9 s to 18.9 s, and 21.1 s to 22.9 s. That gate's bounds
are a median of 20 s and a p90 of 26 s over 100 seeds, so it is run first.

If a gate fails and the code changes for it, the change is made blind to the identity gate's seeds, like every
change before it, and this section names the new commit and what changed. When the gates have passed, a line is
added here saying that the code is fixed and at which commit. Only then is the "after" read.

**Fixed at `1b6545d`, on 2026-11-25.** The six gates were run on `b9e019f`, which differs from `1b6545d` in this
note, the README and `CLAUDE.md` and in nothing under the paths above. Each passed:

| Gate | Read | Bound |
|---|---|---|
| Ridge Handoff, 100 seeds | 100 crossings of 100 held | every one |
| Cut Off's contact, 20 seeds | passes | 5 s |
| Far Valleys' mast, 20 seeds | passes | 5 s |
| Cut Off's order, 34 seeds | 0.1 s at the p90 and at the most | 1 s at the p90 |
| Stranded's reconnect, 100 seeds | a median of 19.1 s and a p90 of 23.3 s | 20 s and 26 s |
| The contested region, 20 seeds | passes on every seed | |

Stranded moved less over its hundred seeds than on the two the tests pin. Before the rule its median was 18.7 s and
its p90 23.1 s (`docs/perf/m2c/check-reconnect.json` as `325a67b` holds it; the file now holds the gate's run on the
fixed code), so its room under the median's bound is 0.9 s where it was
1.3 s. No seed is censored and none is cut off again, as before. One count of what its runs exercise went to nothing:
a relay held a slot for 118 drone-ticks before, in two seeds of the hundred, and for none now. The gate does not read
it and why it is in no seed now was not traced. That a relay can still hold a slot and give it up is shown in flight
by `a_relay_holding_a_slot_gives_it_up_to_a_teammates_bid_in_flight`, which passes.

The contested gate runs seeds 1 to 20 of the jammed world, which is none of the count's seven cells. Its output went
to a file, and of that file only the verdicts were read.

Two of CI's gates are not among the six, because each reads custody on seeds the gate reads: `check-custody` on
Valley Watch, whose figure is row 6's own, and the contested gate's quiet arm, on the radio channel's seeds 1 to 20.
Both are run after the "after" is read and before the slice merges. A failure of either is reported with the gate's
result, and is mended only as a second attempt.

The suite was run again on the same commit, and read for what passes and fails only: 914 tests pass, none fails and
12 are ignored; of the tools' 98 tests 97 pass and one is skipped; the format check, clippy and the boundary check
are clean; parity holds on 16 cases of 16.

The "after" is read next, once, in one pass over all seven cells, on the commit that adds this paragraph. Its code
is `1b6545d`'s.

### Where this departs from the M2 spec, further

- **σ_c is 10 m, not 20.** The gate then reaches about 46 m around a tight track where the spec says about 86 m,
  and position outweighs a name beyond about 21 m where the spec says about 40 m.
- **A partition does not create collisions by construction** (§5.1). M1b's collision is one name on two vehicles.
  Each side naming new tracks by itself gives one vehicle two names, since the origins differ, and that is the fault
  this slice repairs. One name comes to stand for two vehicles another way: a track captured by a passing vehicle,
  or a report fused into the wrong track. The heal tests are built so: each side's own names, and crossed names as
  the family that needs position.

## Addendum: the gate, read

Read once, on 2026-11-25, on `2cb1ecc`, whose code is `1b6545d`'s: one pass over the count's seven cells
(`node tools/metrics/identity.mjs --after docs/perf/identity/after.json`) and then the gate (`--gate` on that file).
`after.json` and the gate's result as printed, `gate.json`, were committed as they came, before anything else was run
or changed. No cell was run twice.

**The gate passes: all eight rows hold.** Valley Watch, ideal channel, fifty drones, seeds 1 to 20, a seed:

| | Figure | Before | After | Mean d | SE | By its rule |
|---|---|---|---|---|---|---|
| 1 | Episodes over 30 s | 4.55 | 0 | 4.55 | 0.70 | d − 2 SE is 3.15: holds |
| 2 | The same, gaps under a round bridged | 3.00 | 0 | 3.00 | 0.45 | d − 2 SE is 2.09: holds |
| 3 | Duplicated vehicle-ticks | 8,666 | 664 | 8,002 | 1,422 | d − 2 SE is 5,158: holds |
| 4 | Drones on duty beyond slots, a tick | 0.850 | 0.106 | 0.743 | 0.122 | d − 2 SE is 0.499: holds |
| 5 | No drone on duty, from first attended, a tick | 0.086 | 0.046 | 0.040 | 0.006 | it fell: holds |
| 6 | Custody | 0.8330 | 0.8357 | −0.0027 | 0.0016 | it did not fall: holds |
| 7 | Transfers, the twenty seeds' sum | 1,193 | 1,155 | | | fails above 1,312: holds |
| 8 | Flips, the twenty seeds' sum | 36 | 39 | | | fails above 56: holds |

Every one of the twenty seeds had an episode over 30 s before, and none has one after. The longest duplicate in any
seed was 1,039 s and is 7.5 s; with gaps under a round bridged, 1,199.9 s and 13.5 s.

### Beside the rows, with no rule

- **Row 7.** 76 of the 1,155 transfers are from a claim under another name: takes that were plain wins before, which
  the "before" could not count. Without them the "after" has 1,079.
- **Row 5 as a rate.** From its first attended tick a vehicle has no drone on duty for 0.46 % of its ticks, where it
  had none for 0.86 % (the mean of the seeds' shares; 0.45 % and 0.84 % of the ticks pooled).
- **The other churn**, the twenty seeds' sums: rapid transfers 675 before and 678 after, sub-second 234 and 226,
  same-tick 146 and 116, chains 7 and 8.
- **Claims resolved.** Of the 13,245,004 read on the gate's cell, 0.385 % are wrong or missed by the rule, and 6.12 %
  read by name. 770,771 of them, 5.8 %, are resolved rightly to a track under another name than the claim's: the
  claims the rule is for.
- **What was expected**, written before the read: rows 1 to 4 fall as on the tuning cell, row 5 does not rise, and
  custody moves by about a tenth of a point. Rows 1 to 4 fell as there. Row 5 fell, by six of its standard errors.
  Custody moved by 0.27 of a point.

### The rule ends a duplicate, and does not stop one starting

The cell has 105.2 duplicate episodes a seed before and 105.2 after. With gaps under a round bridged it has 82.5
before and 88.0 after, a rise of 5.5 with a standard error of 1.5. Two drones still win one slot in the same round as
often as they did. What changed is how long that lasts: 8,666 duplicated vehicle-ticks a seed became 664, about 6
ticks an episode. A result that says duplicates are gone is wrong. They are short.

(2026-11-28, from the review of this slice: "as often as they did" is true of the episodes as counted, 105.2 and
105.2, and not of the bridged count the same paragraph gives. On one of the team's six cells the episodes as
counted do fall beyond two standard errors, 119.25 to 111.35, and it is the fifty-drone cell the constants were
chosen on. A rise of 5.5 with a standard error of 1.5 is 3.7
standard errors, so with gaps under a round bridged duplicates start more often than they did. The same count rose
at sixteen drones, 63.55 to 72.8, by 3.1 standard errors, and on the radio channel, 81.8 to 87.65, by 3.2; at twelve
drones and on the two tuning cells its rise is within two (`before.json` and `after.json`,
`by_seed[].identity.duplicate_custody_bridged.episodes`, cell by cell).)

### Custody, and the prediction

Row 6 asks only that custody not fall, and it did not. This note predicted that it would rise. It rose by 0.0027,
which is 1.7 of its standard errors: by the standard rows 1 to 4 are held to, a rise is not shown on twenty seeds. On
the tuning cell it rose by 0.0010. The prediction's other half, that the controller's lead at the undisturbed
settings is under a third of a point, is the study's to read when it is run again. The central arm changed too
(below), so nothing here says which way that goes.

### The other cells

Each seed is paired with its "before". Where a figure is followed by a number in brackets, that is the mean fall
over its standard error.

| Decentralized, ideal channel | Sixteen drones, seeds 101 to 120 | Twelve drones, seeds 101 to 120 |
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

| Fifty drones, seeds 1 to 20 | Decentralized, radio channel | Central, ideal channel |
|---|---|---|
| Episodes over 30 s, a seed | 5.00 → 0 | 0 → 0 |
| Seeds of twenty with one | 19 → 0 | 0 → 0 |
| Duplicate episodes of any length, a seed | 105.6 → 104.8 | 86.2 → 71.3 (2.1) |
| Duplicated vehicle-ticks | 9,576 → 661 | 390 → 354 |
| Longest duplicate in any seed | 1,039 s → 7.5 s | 14 s → 14 s |
| Drones on duty beyond slots, a tick | 0.912 → 0.108 | 0.077 → 0.059 |
| No drone on duty, from first attended, a tick | 0.089 → 0.046 (5.8) | 0.113 → 0.083 (3.7) |
| The same as a share of those ticks | 0.89 % → 0.46 % | 1.13 % → 0.82 % |
| Claims wrong or missed: by the rule, by name | 0.404 %, 6.50 % | 0.328 %, 1.95 % |

(2026-11-28: the radio channel's 661 duplicated vehicle-ticks is 660 by the file, `after.json`, which holds 660.45.
The table stands as it was written.)

- **Scarce fleets.** The repair is as whole at sixteen and twelve drones as at fifty: no episode over 30 s on any
  seed. A fleet of sixteen had 0.76 of a drone a tick on a vehicle whose slots were filled, and has 0.06, and a
  vehicle once found goes without a drone about half as often. At twelve that last figure falls less, by 1.4 of its
  standard errors, which does not show a fall. No custody or watch figure was computed at these fleets, as the
  count's rule has it. What the freed drones do for the watch is the scarce-fleet study's to read, on a new pilot.

  (2026-11-28, from the review: that is true of this count's cells and of the scarce-fleet study's seeds. It is not
  true of the scarce-fleet pilot's seeds. On 2026-11-25, while the committed readings were being made again, the
  pilot's `--check` was run once on the changed arms and printed the team's watch at each fleet size before it
  compared anything. Nothing was kept. [The scarce-fleet note](2026-11-23-scarce-fleet.md) has the dated line, and
  its tool now refuses that command and the two that would write.)
- **The radio channel** reads as the ideal one does.
- **The central arm changed.** It had no episode over 30 s and has none. Its vehicles once found go without a drone
  less often, and it has fewer short duplicates. It reads claims by the same rule, as this note's fairness rule
  requires, so it is another arm now and v0.3's study is run again whole.
- **Names.** Vehicles under two names a tick are 1.61 before and 1.53 after on the gate's cell, 1.77 and 1.53 at
  sixteen drones, 1.55 and 1.42 at twelve. The largest of those falls is 1.1 of its standard errors. The rise on the
  twelve-drone tuning cell (0.84 to 1.02), the fourth limit above, is not repeated on these seeds, and no fall is
  shown either. The rule does not make names converge, and was not built to.

  (2026-11-28, from the review: this cited the twelve-drone tuning cell and not the fifty-drone one. There, cell 5,
  names on two vehicles fell from 1.33 to 0.91, by 2.2 of its standard errors, and vehicles under two names from 2.15
  to 1.64, by 1.7. Of the two counts on the seven cells that is the one fall beyond two standard errors, and it is on
  the cell the constants were chosen on. On the gate's cell names on two vehicles are 1.00 and 0.91, a fall of 0.4 of
  a standard error. So names are not shown to converge on any cell that was not tuned on, which is less than "do not
  converge" (`before.json` and `after.json`, `by_seed[].identity.names`, cell by cell).)

### The two gates that waited

`check-custody` on Valley Watch reads 0.8357 against its floor of 0.80, and the contested gate's quiet arm passes on
each of the radio channel's twenty seeds. Both were run after the read, on the same code.

### What this says, and what it does not

- On one scenario, at twenty seeds a cell, where every claim is heard: the fault the spec's gate names is repaired,
  at fifty, sixteen and twelve drones and on the radio channel. Of the four rows set to catch a repair that costs
  something elsewhere, three moved the repair's way, and flips rose by three over the twenty seeds, a third of a
  standard error.
- Under jamming about half of the long duplicates remained on the probe above. The gate does not reach there.
- The limits of the second addendum stand as written. Nothing read here bears on crossed names nearer than about
  21 m, on how a claim's age moves the gate, or on an order matched by name.
- Every committed digest, summary and reading made on the old code is stale, and is made again before this merges.
  The five tests ignored on the gate's seeds are found again by their premises.

## Addendum: the prediction's other half, read

Read on 2026-11-25 from the four-arm study, run again whole on this code (`docs/perf/why-decentralized/sweep.json`,
committed as it came in `1a4e2ee`). The rule for reading it was set before the run, in the fourth addendum of
[that study's design note](2026-11-22-why-decentralized.md).

On Valley Watch's ideal channel at seeds 1 to 60, each seed paired with the same seed of the study's third reading:

- The decentralized team's custody rose by 0.0025 with a standard error of 0.0009. Twenty seeds did not show a rise.
  Sixty do.
- The controller's lead was 0.0032 and is 0.0002. Its change is 0.0030 with a standard error of 0.0013, and what
  remains is within two standard errors of zero.

Both halves of the prediction hold. The study's design note has all fourteen settings, each arm's change, and what
the reading does not say. Two things from there belong beside the figures above. The lead was already at the edge of
what sixty seeds show, so it is the change that carries the result and not the null. And the central arm is ahead in
no setting now, and the team is ahead in none either.

(2026-11-28, from the review of that reading: "both halves hold" is true by the rule and says more than the reading
bears. The first half, the rise, is shown, and a review's runs on other seeds, which are not committed, found it again. The second passed a
test that could be relied on to show only a change of 0.0037 or more, the whole lead being 0.0032; the team's
custody had been read on forty of the sixty seeds before the rule was written, on which the change is
+0.0016 ± 0.0014; and on the review's seeds it was smaller and did not pass. So the lead is no longer seen on these
sixty seeds, and that the repair accounts for it is the likely reading and is not settled.
[The study's design note](2026-11-22-why-decentralized.md#what-this-says-and-what-it-does-not) has the correction and
what follows from it.)

(2026-11-29: the cell was read again on 480 seeds nothing had read, by a rule committed first. The lead before the
repair is shown there, 0.0030 ± 0.0004, and so is its fall, 0.0023 ± 0.0004. What remains, 0.0007 ± 0.0004 on the
controller's side, is not shown where 0.0010 could have been: on a perfect network the repair accounts for the
lead, to within what those seeds can show. With the station lost to 30 of the 50 drones the controller is shown
ahead on 240 of those seeds, by 0.0051 ± 0.0015, while what the team itself watches is not shown to differ there,
so "ahead in no setting now", above, is true of the sixty seeds.
[The study's design note](2026-11-22-why-decentralized.md#the-fifth-reading-read) has the reading.)
