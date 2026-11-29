# Where an auction might matter, first slice: a scarce fleet and a longer loss of the station

Status: design for v0.3.1. Short on purpose; the code is the detail. It follows
[v0.3's design note](2026-11-22-why-decentralized.md) and keeps its seven fairness rules and its four arms.

## Why

v0.3 measured the team against a central controller and found nothing to separate the ways a drone can act with no
order. Its study note says why: fifty drones to twelve vehicles, every vehicle present from the start, nothing ever
lost, and a search that goes on under every arm, so a vehicle stays watched whether or not a custodian is named. That
world makes coordination unnecessary. It is also not a realistic one. The constraints it lacks are the ones
coordination exists for:

1. **Scarcity.** About as many drones as there is work. This slice.
2. **A task that changes.** Vehicles that arrive and leave, drones that are lost.
3. **Endurance.** A drone that must leave to recharge needs a successor.
4. **A record of a cut.** What the team saw while nobody heard it, delivered when the link returns, and a measure
   read from it.

Each is chosen because it is true of the thing modelled, not for what it will do to a result. Each gets its own design
note, written and committed before its runs. Radio capacity is left to the work on scale: by the M2 spec's own
estimate (§4.4) a healthy fifty-node team uses about a fifth of its airtime, so a budget would not bind here.

The first needs no change to the engine, so it comes first, and it says how much of v0.3's answer was the density.

## What is run

The four arms as merged (`52147a3`): decentralized; central; central, each for itself; controller alone. **No arm's
code changes in this slice**, whatever the figures read. An arm found wanting is reported as it is, and a corrected
arm is another slice.

One family, built by the study tool from the committed Cut Off, with three things changed and nothing else:

| | |
|---|---|
| Fleet | 50, 24, 16 and 12 drones, to the same twelve vehicles. In the committed mission a vehicle inside the priority-2 area has two slots, so at twelve drones there is at least as much custody to hold as there are drones |
| The cut | Between the station and every drone, the team's own links untouched. It lasts 0, 240 or 600 s |
| The timeline | Longer, so that the cut opens on a watch that has settled and not on a search still under way (v0.3 opened its cut with 28 % of the vehicles unfound). Set by the pilot below, before any study run |

Twelve cells, each on seeds 1 to 60 in every arm. A fleet's step with no cut is its undisturbed step.

**The pilot, which sets the timeline and looks at no contrast.** The decentralized arm alone, no cut, seeds 101 to
110, 3,600 s, at each fleet. A fleet's settle time is the start of the first 10 s from which what the team watches
stays within 0.02 of its mean over the last 600 s. The cut opens at the next multiple of 300 s after the slowest
fleet's settle time, and no later than 2,400 s. The run lasts 1,200 s beyond the opening: the longest window and
600 s after it. A fleet that has not settled by 2,400 s is run all the same and is said to be unsettled.

**A look at behaviour before the run.** v0.3's second reading was undone by an arm that had stopped searching, seen
only after its custody had been read. So before any study run, on the pilot's seeds and at the smallest fleet with
the longest cut, each arm's drones are counted by what they are doing through the run: on a slot, searching, handing
over, and the most drones on one slot. No custody figure of any arm is read in doing it. If an arm does something
its own definition does not intend, that is settled, reviewed and written here before the run, and not after it.

## The questions, the measure each rests on, and the cells

1. **Does the decentralized team hold more than the central arm?** Decentralized minus central, by custody in the
   operator's picture, against the truth, over the run. A claim at every cell, as in v0.3.
2. **What does a drone's own initiative buy when no order reaches it?** Each for itself minus the controller alone.
3. **What does coordinating among themselves buy beyond that?** Central minus each for itself.

For 2 and 3 the measure is **what the team itself watches, inside the window**: the custody rule read from each
drone's own confirmed tracks, a vehicle counted while any drone's holds it. v0.3 rested these two questions on the
operator's picture, which cannot see a cut-off drone until the cut is over, and its study note names that as the
study's weakest part. The team's watch is what the two questions ask about. Its known bias, that one of many track
lists passes a gate more easily than one fused picture, is the same on both sides of a contrast between two arms at
one fleet size, and its level is still never set against the picture's. It is fixed here, before any run of this
family, and not chosen by looking.

The claim for 2 and 3 rests on six cells each: fleets of 24, 16 and 12 with cuts of 240 and 600 s. The fleet of 50 is
the dense reference and is description. So is everything else: custody in the operator's picture inside the window and
from its end to the end of the run, drone-time with no live order, the bytes, and central minus the controller alone.
No claim is made from one cell outside those named.

## What is expected, written before the run

- Question 1: the central arm at or above the decentralized team at every cell, by more as the fleet shrinks, since
  with every drone needed an exact assignment has more to get right.
- Questions 2 and 3: at fifty drones nothing, as in v0.3. As the fleet shrinks and the cut lengthens, the controller
  alone below each for itself, and each for itself at or below the central arm. A drone of the controller alone that
  loses its vehicle can take no other, and with a scarce fleet no searcher passes to keep it in view; drones each for
  themselves can double up on one vehicle while another goes unwatched.
- What would count against the auction: each for itself at or above the central arm at the claim cells.
- What would count against scarcity being the reason: no difference at twelve drones and 600 s. Then it takes a
  task that changes, which is the next slice, and that is said.

Whatever is read is published, with every arm by every measure at every cell.

## Review

Once before the run and once after. Before: the tool's changes, the pilot, the count of behaviour and this note, by a
reviewer told to find what would make the run worthless. v0.3 paid for three runs to learn what a review of the arms
before the first would have shown. After: the readings and what is said of them.

## What is built

- The study tool gains this family: a step's scenario is Cut Off with the fleet's count, the run's length and the cut
  changed, and its check that nothing else moved names those fields. The pilot and the count of behaviour are modes of
  the tool, so both can be run again.
- Readings and charts in `docs/perf/scarce-fleet/`, with a sampled check in CI beside v0.3's.
- A release note and a section in the study note; one row in the README; the roadmap's v0.3.1 marked by what was
  measured.

## Not in this slice

Any change to the engine or to an arm. Vehicles that arrive, drones that are lost, endurance, the record of a cut:
the three slices after this one. A fleet of fewer than twelve drones. Anything in the app.

## Addendum: the run is not made, and why

Written after the pilot, the count of behaviour and the review before the run, with no study run made. What had been
seen by then: what the decentralized team watches at each fleet with no cut (`docs/perf/scarce-fleet/pilot.json`);
each arm's duties through the longest cut at the smallest fleet (`behaviour.json`); and the review's own counts of
which true vehicle each custodian was on, read against the truth on the pilot's seeds. No custody and no watch figure
of any arm with a controller had been computed, and nothing had been run on the study's seeds.

### Under scarcity, identity binds before allocation does

The count found two or more drones holding one slot, by the drones' own names for it, in 29 % of samples under the
arms with a controller while orders arrive, against 0.4 % in the decentralized team; and through the cut in 76 % under
the controller alone and 90 % under each for itself. Names cannot say whether that is two drones on one vehicle or
two vehicles under one name, so the review read the truth. Its figures are from a probe that is not committed; the
slice named below commits a count that makes them again.

- **With orders arriving it is names, and harmless.** In 95 % of that time the two drones are on two vehicles that
  their trackers call by one name. The station had given them two slots on two tracks of its picture.
- **In the cut, under the two arms that read no claims, it is real.** Of twelve drones, 1.9 to 2.0 are on a vehicle
  another already holds, while about three of the twelve vehicles have no drone on them. It begins when two vehicles
  pass and a custodian's track is captured by the other vehicle; the names then merge, and with no claim read nothing
  separates the two holders. No drone "loses its vehicle and searches", which is what this note expected: slots let go
  are 0.1 to 0.3 a run.
- **The decentralized team carries the same fault where it cannot see it.** 0.65 of twelve drones, and 1.7 of fifty,
  are on a vehicle that another drone holds under another name. A claim names its slot by the track's identity, so
  the auction takes them for two vehicles. The station assigns over one picture and carries 0.03.

So on these arms question 1 would measure how each side copes with identities, in the central arm's favour and by more
as the fleet shrinks, and question 3 partly the same. That is not what either asks. The fault is the one the M2 spec
describes in its §5.1 and answers in §5.2, with claims that carry the track's position. It was designed and not built,
and a dense fleet hid what it costs: at fifty drones a searcher is always passing.

### What was wrong in this design

- **Only the smallest fleet is scarce.** With no cut the decentralized team watches 0.998, 0.998, 0.992 and 0.887 of
  the vehicles at 50, 24, 16 and 12 drones. Four of the six cells named for questions 2 and 3 start at the ceiling.
- **Twelve drones is not one state.** Four of the ten pilot seeds watch everything, and three sit at 0.58 to 0.75 from
  600 s to the end with whole groups of vehicles never found. The 0.887 is a mixture, and "settled" is the wrong word.
- **The settle rule times the last noisy bin, not the end of the search.** By means over 300 s every fleet is level by
  600 to 900 s. The opening it set, 2,400 s, is the cap.
- **The cells are fewer than they look.** A fleet's three cells are one run for 2,400 of their 3,600 s, and the 240 s
  window is the first 240 s of the 600 s one. No rule said how many cells make an answer.
- **The measure for questions 2 and 3** counts a vehicle a searcher merely passes, and saturates where vehicles
  cluster under one sensor. Neither was said.
- **Each for itself loses its searchers over a long cut**, from 1.1 to 0.3 at twelve drones and from 10.8 to 2.2 at
  twenty-four. It is the arm's definition and a milder form of what undid v0.3's second reading, and it belongs in the
  note before a run, not after.

### What is decided

- **The study is not run on these arms.** Its 2,880 runs would be read as a result about allocation and would be one
  about identity. What the pilot and the count show is this slice's finding, and it is reported as that.
- **Identity comes first, as a slice of its own** with its own note: claims that carry position, as the M2 spec has
  them; a count against the truth, in the evaluator, of drones on a vehicle already fully held and of vehicles with
  no drone on them, read before the change and gated after it; and the two places where the central arm matches by
  name what it should match by position.
- **Then this study, defined again before it is run.** The pilot and the count are made again on the changed arms,
  the count reading the truth so that a committed file tells names from vehicles. A second addendum then fixes the
  family: fleets across the scarce range of 16 to 12 with one dense reference; one claim cell a fleet; the rule for
  an answer; the opening stated outright; each seed's reading beside the mean; and what each arm does through a cut,
  written as it was counted.
- The tool, the pilot and the count stay as they are in the repository, and nothing here is a result of the study.

2026-11-28, for whoever writes the second addendum. While v0.3.2's committed readings were being made again,
`scarce-fleet.mjs --pilot --check` was run once on the changed arms, on 2026-11-25. Before it compared anything the
tool printed the pilot's reading, the team's watch at 50, 24, 16 and 12 drones on seeds 101 to 110, to the terminal
of the agent that ran it. Nothing was kept, the committed pilot was not touched, and the tool has refused that
command since (`c84ae23`). So the pilot's seeds have been seen once on the changed arms, by an implementer and not
by whoever defines the family. The second addendum says so, and takes its new pilot on other seeds or says why not.
