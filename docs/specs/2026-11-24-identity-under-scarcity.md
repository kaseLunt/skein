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
