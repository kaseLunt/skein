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
