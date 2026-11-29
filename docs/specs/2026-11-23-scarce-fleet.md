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

## Second addendum: the family, fixed before the pilot is made again

Written on 2026-11-29, before any tool of this slice is changed, and so before the new pilot, the count, the spread
or any run exists. It was reviewed twice as a design, before anything was built, and changed where the reviews found
it wanting: the commits of that day show each form. It follows what the first addendum decided. The fleets, the
cells, the seeds, the measures, the claims and the rule for an answer are fixed here outright. Three things can
still move, each by a rule given below and by nothing else: the opening, the number of seeds, and whether the
family is run at all.

### What has happened since

- **The identity slice is built** (v0.3.2, [its design note](2026-11-24-identity-under-scarcity.md)). A claim carries
  where its author holds the track, and every reader takes it by position. On Valley Watch's ideal channel no seed
  has two custodians on one vehicle for over 30 s, at fifty drones (`docs/perf/identity/gate.json`) or at sixteen
  and twelve (`after.json` beside it). So the fault this study would have measured in place of allocation is repaired
  where every claim is heard. It is not repaired everywhere. With the jammers on, about half of the long duplicates
  remained on a probe. The two arms that read no claim after a lapse gain nothing from the rule there, by their
  definitions. And the repair was measured on Valley Watch, not on Cut Off's world, which this family is built from.
- **The comparison with the central arm was read again** on seeds nothing had read
  ([the fifth reading](2026-11-22-why-decentralized.md#the-fifth-reading-read)). In the dense scene on a perfect
  network, 0.07 points of custody remain on the controller's side, which 480 seeds do not show where they could have
  shown 0.10. With the station lost to 30 of the 50 drones the controller is shown ahead, by half a point in the
  operator's picture, and what the team itself watches is not shown to differ there. The team is shown ahead nowhere.
- **The first pilot's seeds, 101 to 110, were seen once on the changed arms** (the line of 2026-11-28 above). They
  are not used again. The first pilot and the first count stay in the repository as readings of the old arms, and
  the tool keeps the first family's constants so that both still verify.

### What has been seen that bears on what is asked

Each of these was read before this addendum was written, and what is expected below is written with them seen.

- **The dense study, by this study's own measure.** With the station lost to all fifty drones, on the study's sixty
  seeds (`docs/perf/why-decentralized/sweep.json`), what the team itself watches inside the window is 0.8821 under
  the controller alone, 0.8772 under the central arm and 0.8655 under each for itself. Each for itself less the
  controller alone is −0.0166 ± 0.0042; central less each for itself is +0.0117 ± 0.0037; and central less the
  controller alone is −0.0048 ± 0.0020. In the dense scene the auction watched less than drones that keep the task
  they were given.
- **The first count, on the old arms** (`behaviour.json`, twelve drones, the cut): 0.97 of a drone searching in the
  decentralized team, 0.96 under the central arm, 0.80 under the controller alone and 0.29 under each for itself.
- **The first pilot, on the old arms** (`pilot.json`), by means over 300 s. Sixteen drones watch 0.928 over 600 to
  900 s, 0.982 over 900 to 1,200 s and 0.994 over 1,200 to 1,500 s. Twelve watch 0.807, 0.873 and 0.887. The first
  addendum has every fleet level by 600 to 900 s. By these figures the scarce fleets are not.
- **A contrast between arms at a scarce fleet, on Valley Watch and on the old arms**, which the identity note reports
  and withdrew from its file: vehicles with no drone on duty, 3.88 a tick under the team against 3.67 under the station at twelve
  drones, and 2.84 against 2.58 at sixteen, counted from launch and so mostly the search.

### What is run

The four arms as they stand on `main`. No arm's code changes in this slice, whatever is read.

One family, built from the committed Cut Off with three things changed and nothing else: the fleet's count, the
run's length and the cut.

| | |
|---|---|
| Fleets | 16, 14 and 12 drones, the scarce range, and 50 as the dense reference, to the same twelve vehicles. A smaller fleet is the first drones of the larger, launched where they were |
| The cut | Between the station and every drone, the team's own links untouched. None, or 600 s |
| The timeline | The cut opens at 1,200 s, unless the pilot moves it by the rule below. A run lasts 1,200 s beyond the opening: the cut, and 600 s after it |

Eight cells: each fleet with no cut, which is its undisturbed cell, and each fleet with the cut. Two things the
first design had are dropped, each for a fault the first addendum names: the fleet of 24 starts at the ceiling, and
the cut of 240 s is the first 240 s of the longer one.

**The seeds.** The scarce fleets on seeds 5001 to 5240. The dense reference on seeds 5001 to 5060. The pilot, the
count and the spread on seeds 4001 to 4020. No tool, test, scenario or note names a seed from 4001 to 4020 or from
5001 to 5480. The ranges are constants of the tool and no flag changes them. The spread can extend the scarce fleets
to seeds 5001 to 5480, by the rule below, before any of them is run.

**Which arms run where.** At the cut cells, every arm on every seed. At the undisturbed cells, the decentralized and
central arms on every seed, and the other two arms on seeds 5001 to 5060 only: with every order arriving they are
expected to be the central arm's run, digest for digest. The file gives how many of the sixty end on one digest,
and it changes nothing.

That is 4,680 runs at the scarce fleets and 480 at the dense reference: 5,160. Each run of a scarce fleet's cut cell
is also made twice more, as far as the opening and as far as the window's end, for the truth's count inside the
window: 5,760 partial runs. By the fifth reading's cost that is a night of the desktop, between four and eight
hours. On 480 seeds it is 9,480 runs and 11,520 partial ones, and about twice the hours. The tool's trial says how
long, before the run.

### Before the run, on the pilot's seeds: the pilot, the count and the spread

Each is made once, after the tool's review, by one binary, in this order, and each on the opening the pilot leaves.
The reading is made by the same binary, which every file names by its SHA-256. A step that stops the family is
written to the file as it came and committed, and no later step is made.

**The pilot checks the opening and describes each fleet.** With no cut, at each of the four fleets, for 2,700 s.

- *The opening* is 1,200 s, from the first pilot's figures above. The pilot checks it in the decentralized arm and
  in the central arm, which is the arm the window's cells are before their cut. Of the central arm the tool writes
  the check's differences and nothing else. At each fleet, what the team watches is averaged over the pilot's seeds
  for 900 to 1,200 s and for 1,200 to 1,800 s. If the two differ by more than 0.02 in either arm at any fleet, the
  opening is 1,500 s, and 1,200 to 1,500 s is set against 1,500 to 2,100 s in the same way. If that fails as well,
  the family is not run and a third addendum says why.
- *Each fleet's state.* Twelve drones were not one state on the first pilot. So the pilot gives, for the
  decentralized arm, each seed's watch from the opening to 1,200 s beyond it beside the mean, how many of the twenty
  seeds are at 0.99 or above and how many under 0.75, and the seeds in which a vehicle has been detected by no drone
  when the cut would open. It is description and changes nothing.

**The count says what each arm does, and its consequences are fixed here.** At each scarce fleet's two cells, every
arm, with the same partial runs as the reading makes. Every 10 s, by the drones' own duties: how many are on a slot,
handing over and searching. Against the truth: the mean number on a vehicle that is already fully held, and how each
such drone came there. It is read as three answers.

1. On each seed, the three arms with a controller end their runs as far as the opening on one digest. If they differ
   on more than three of the sixty runs, orders are not reaching a scarce fleet and the family is not run. Beside
   it, with no rule, each arm's share of drone-time with no live order before the opening.
2. Inside the window, in every 10 s from the one that begins 10 s after the opening, no drone of an arm with a
   controller holds a live order. What the controller alone may take without an order is held by the engine's tests
   and is not asked of the count: the export does not carry what a drone was last given. The count lists, with no
   rule, each drone of the controller alone that goes from a search to a slot inside the window.
3. At each scarce fleet, as the mean over the twenty seeds: the decentralized and central arms over the run at the
   undisturbed cell, and the central arm inside the window at the cut cell, each carry no more than 0.2 of a drone a
   tick on a vehicle already fully held. By the same count on Valley Watch the team carried 0.50 at twelve drones
   and 0.76 at sixteen before the repair (`before.json`), and 0.04 and 0.06 after it (`after.json`).

If any answer is no, the family is not run and a third addendum says why. Nothing else in the count changes
anything. The count reads no custody and no watch, and it leaves out the truth's count of vehicles with no drone on
them. It does not hide which way the claims lean: duties and drones on a vehicle already fully held come close to
saying how many vehicles go without a drone under each arm. Whoever reads the count knows roughly which way the
pilot's seeds lean, and that is why what follows from it is fixed first.

**The spread says what the run could show, and fixes the number of seeds.** Every arm at each fleet's two cells, the
fifty-drone fleet among them. For each claim below, and for each claim's difference from fifty drones, the tool
computes each seed's value and writes only the standard deviation of the twenty values and how many are exactly
zero, at each fleet: no mean, no sign and no seed's value. A standard deviation of twenty values is a rough figure,
rougher where most are zero, and that is said with it.

A size is named now for every claim: one point, 0.01 of the watch, for questions 2 and 3, where the dense study read
1.7 points and 1.2; and half a point for questions 1 and 4, where the largest it read is 0.51 of a point and 0.48.
What n seeds could show is 2.8 times the spread's standard deviation over the root of n. It is worked for each of
the four claims at 240 seeds and written in this note before the run. If it is more than the claim's size at any of
the four, the scarce fleets run on seeds 5001 to 5480. If 480 seeds could not show its size at a claim either, that
claim is said, before the run, to be beyond this study at that size. It is read all the same, and a "not shown"
there counts against nothing unless the run's own seeds could have shown the size. The rule reads the four claims
and not their differences from fifty drones. After the run, what a claim could have shown is worked from the run's
own seeds.

The spread's values are not kept. After the reading is committed the spread is made again by the same binary, and
its values are committed then. If it does not give the same standard deviations to the last digit, that is reported
with the reading, and the reading stands.

### The questions, the measure each rests on, and the rule for an answer

1. **Where the fleet is scarce, does the decentralized team hold more than the central arm?** Decentralized less
   central, by custody in the operator's picture, against the truth, over the run, at each scarce fleet's
   undisturbed cell.
2. **What does a drone's own initiative buy when no order reaches it?** Each for itself less the controller alone,
   by what the team itself watches inside the window, at each scarce fleet's cut cell.
3. **What does coordinating among themselves buy beyond that?** Central less each for itself, by the same measure
   at the same cells.
4. **With the station lost, does the auction hold more than drones that keep the task they were given?** Central
   less the controller alone, by the same measure at the same cells. It is the sum of the two before it, and it is
   the question the auction answers to. Question 3 alone is not: in the dense study it reads above zero while the
   auction watches less than the controller alone.

**One claim a question.** For each seed, the contrast is taken at each of the three scarce fleets and the three are
averaged. That is the seed's value. The claim is the mean of the seeds' values with its standard error, which is
their sample standard deviation, n − 1 below the line, over the root of n. It is shown when it is beyond two of its
standard errors, above zero or below. Over the run is from launch to the run's end. The window is ticks 12,001 to
18,000 at an opening of 1,200 s, as the series by 10 s bins it. A seed is one world at every fleet, and the
fleets are three readings of one question. Averaging within a seed and testing once uses every seed and cannot be
passed by the best of three. The first design had six cells a question and no rule for how many make an answer.

**What a pooled claim may not hide.** A pooled size is never quoted without the three fleets' own contrasts beside
it. No sentence says a contrast is larger at one fleet than another, or there at one and not at another, unless the
per-seed difference between those two fleets' contrasts is beyond two of its standard errors; twelve drones less
sixteen is given for every claim. If two fleets' own contrasts are beyond two standard errors on opposite sides, the
outcome of that question is "not one answer across the scarce range", and it counts for and against nothing. The
tool and its file put the word "shown" on the four claims and on nothing else.

**Whether scarcity is the reason is read by a rule.** For each claim, each seed's pooled scarce value less the same
seed's value at fifty drones, on seeds 5001 to 5060, with its standard error and what sixty seeds could have shown.
A seed's value at fifty drones is the claim's own contrast, by its measure, at the fifty-drone cell of its kind.
No sentence says a contrast is there, or is larger, where the fleet is scarce and not at fifty drones unless that
difference is beyond two of its standard errors.

**Beside each claim, as description.**

- *Beside question 1:* the same contrast before the opening and from the opening to the end, read from custody by
  10 s; what the team itself watches over the run; and each arm's share of drone-time with no live order. The
  documents say the controller allocates better only if its lead holds from the opening on, which is that contrast
  beyond two of its standard errors on the controller's side. A lead before the opening is said to be in the search.
  A lead in the picture where the watch's contrast over the run is within two standard errors is said to be in what
  reaches the station.
- *Beside questions 2, 3 and 4:* custody in the operator's picture over the 600 s after the cut, and the truth's
  count inside the window, at the scarce fleets, of vehicles with no drone on them and of drones on a vehicle
  already fully held. The watch has two faults, which the first addendum names: it counts a vehicle a searcher
  merely passes, and it saturates where vehicles cluster under one sensor. Its first fault bears unequally on arms
  that keep different numbers of searchers. The truth's count has neither fault. What is set against the watch is
  the vehicles with a drone on them: twelve less those with none, a vehicle never attended counted as with none,
  taken as a contrast and pooled as the claim is. A claim is not one answer by its two measures only when the
  watch's contrast and this one are each beyond two of their standard errors, on opposite sides. Where one is beyond
  two and the other is not, the claim's outcome is the watch's, and the other is given beside it.
- *The search inside the window.* Each of the three window claims is also given over the seeds in which every
  vehicle had been detected by the opening at each scarce fleet, and over the rest. A vehicle is detected by the
  opening when its first detection, in the central arm's run of the cut cell, is at or before it. The rest carry a
  claim when its contrast over them is beyond two of its standard errors and over the other seeds is not. Where they
  do, the documents say it is the search that each for itself gives up, and do not call it custody coordinated.
- *Orders that did not arrive.* The digests the count reads at the opening are read on the study's seeds too, at
  every cut cell. The seeds on which the three arms with a controller differ at the opening are counted at each
  fleet, and each window claim is also given without them.
- *Where a doubled drone came from.* If question 3 or 4 is shown, the count's split is given beside it, with the
  sentence that the identity rule was built on the auction's side and that the two arms that read no claim gain
  nothing from it.

The evaluator keeps no count by time. So a count inside the window is the difference of two totals: each run of a
scarce fleet's cut cell is also made as far as the opening and as far as the window's end, ending at ticks 12,000
and 18,000, and the truth's totals are differenced. Vehicles with no drone are the evaluator's unattended
vehicle-ticks, vehicles never attended included. A drone on a vehicle already fully held is one on duty beyond the
vehicle's slots, a drone handing over included. Of two drones on a vehicle with one slot, the one beyond its slots
is the one that came later by the 10 s samples. It came by capture if at the sample before it held the same slot on
another vehicle, and from a search if it had no duty. No engine code changes.

Everything else is description: each fleet's own contrast; the fleet of fifty; decentralized less central at the cut
cells; drone-time with no live order; the bytes; and the identity count's figures over each run.

**The outcomes, each question for itself.** Shown above zero, shown below zero, not shown, or not one answer. A
claim that is shown is given with its size and its three fleets. One that is not is given with what its seeds could
have shown. No sentence says of a question that neither arm is ahead without that figure beside it. Every run is
written in the file with its seed. Every claim and every fleet's contrast is given with the seeds lower, equal and
higher and with its median, so that a mean cannot stand for a mixture, as twelve drones were.

The window's three contrasts are read together. No sentence says the auction matters with the station lost unless
questions 3 and 4 are both shown above zero. If question 4 is shown above zero and question 3 is not, the documents
say the central arm holds more than the controller alone, and that this is not shown to be the auction's doing
rather than a drone's own initiative. If question 2 is below zero beyond two standard errors by the watch, whatever
its outcome is called, question 3 is reported as what the auction recovers of what acting alone costs.

### What is expected

This is written with everything under "What has been seen" seen. It is an expectation and no prediction.

- *Question 1.* The central arm above the team, shown, and by more than the 0.07 points the dense scene leaves: when
  every drone is needed an exact assignment has more to get right.
- *Question 2.* Below zero, as in the dense study, and by more: each for itself gives up the searchers that the
  controller alone keeps, and with a scarce fleet no other drone passes.
- *Question 3.* Above zero, as in the dense study: the auction keeps one drone to a slot and leaves its searchers
  searching.
- *Question 4.* No sign is expected. In the dense study it reads below zero. If scarcity is where an auction earns
  its place, it is above zero here and larger than at fifty drones.
- *At fifty drones,* each as the dense study has it, on other seeds and with a longer cut.
- *What would count against the auction:* question 4 not shown or shown below zero, or question 3 shown below zero,
  in each case where the run's own seeds could have shown the size named. Then, with the station lost to a scarce
  fleet, the auction is not shown to hold more than drones that keep the task they were given, and that is said in
  those words. An outcome of not one answer, and a not shown where the seeds could not have shown that size, count
  for and against nothing and are said as that.
- *What would count against scarcity being the reason:* question 4's difference from fifty drones not shown above
  zero, where sixty seeds could have shown one point. What sixty seeds could show of each difference is written
  before the run. If it is more than one point at question 4, the documents say the study cannot tell whether
  scarcity is the reason at that size. A difference at another claim is description. If scarcity is not the reason,
  it takes a task that changes, which is the next slice, and that is said.

### What may not be done

One run, read once, and then read again by a fresh agent that is not shown the first reading. This project is built
by agents under one author ([how it was built](../how-it-was-built.md)): the agent that builds the tool runs it only
as a trial, a second agent reviews the tool, and the lead agent makes the pilot, the count, the spread and the run.

A trial is the whole pipeline on seeds 1 to 4, written under `target/`, and it prints no figure. Before any run the
binary is held to the committed study: every arm's custody and watch in
[`sweep.json`](../perf/why-decentralized/sweep.json) on seeds 12, 33, 41 and 55, with the station lost to none of
the fifty drones and to all of them. If a value differs the tool stops and writes nothing. The reading refuses a
binary other than the one that made the pilot, the count and the spread, and refuses when its file exists.

No seed is added once a figure of a study seed has been seen, and none is dropped. The tool prints no figure of the reading until
every run has finished and the file is written. A run stopped from outside is made again and the reading goes on. A
run that fails of itself stops the reading with nothing written: if its cause is in the tool or the machine it is
mended and the whole reading is made again on the same seeds, and if it is in the engine there is no reading under
this addendum and a new one says what is read next.

The tool writes one file for the pilot, the count and the spread, and one for the reading: every run with its seed,
its custody, its watch, its digest and the truth's totals, and the figures above derived from them. A mode that
needs no run recomputes every derived figure from the per-seed values, and CI runs it.

### What follows

Before the run, a dated subsection here gives the opening as the pilot left it, each fleet's state, the count's
three answers and what each arm does through the cut as counted, the spread and what the seeds could show at each
claim, the number of seeds, and the hours. After it, a release note, a section in the study note, the README and
the roadmap say what the reading shows, each claim with its seeds, its size or what could have been shown, its
three fleets and the other measure beside it.

### Made plain before the pilot

Written on 2026-11-29, after the tool was built, tried on seeds 1 to 4 and reviewed, and before it has run on any
seed this addendum names. No figure of the pilot's seeds or of the study's exists. Building the tool and reviewing
it found the text above unclear in the places below. What follows changes no seed, no fleet, no claim's definition,
no size and no threshold.

- **A claim shown below zero counts against the auction whatever its seeds could have shown.** What the seeds could
  have shown bears on a "not shown" alone. The same holds of scarcity: after the run, whether sixty seeds could have
  shown one point is read from the run's own sixty seeds, as for a claim, and what was written before the run is
  given beside it.
- **A lead is either arm's.** What is said beside question 1 of the controller's lead is said of the team's in the
  same words, if question 1 is shown above zero.
- **"Shown", where questions are read together, is the question's outcome.** Where a doubled drone came from is
  given beside question 3 or 4 when its outcome is shown, above zero or below, and not when it is "not one answer".
- **The pilot's central arm.** Its check's difference is written without a sign. When the spread is made again after
  the reading, the central arm's averages for that check are committed with it and set against the differences
  written before the run, so that they can be checked then. If no opening is left, no fleet's state is given.
- **What the spread writes.** For each claim: the standard deviation and the count of exact zeros of the pooled
  value, of each fleet's own contrast, fifty drones among them, and of each less fifty drones. Only the pooled
  value's and the pooled value's less fifty drones enter a rule. Of the spread's 640 runs, 240 enter no figure it
  writes; they are made so that the spread made again commits every arm. Where nineteen or twenty of the twenty
  values are exactly zero, the standard deviation and the count give the size of the mean, without its sign. That is
  known.
- **What the count writes, and what can be worked from it.** The digests at the opening are read at every scarce
  fleet's cut cell, since only those have partial runs, and a seed is left out of "given without them" if the arms
  with a controller differ at any scarce fleet. A drone on a vehicle already fully held came by capture, from a
  search, from another slot, or after a gap in which its track stood for no vehicle; where drones that arrive in
  one 10 s sample came different ways, it is not told apart. A listed drone of the controller alone had no duty at
  the sample before and has custody, not a hand-over, at a sample inside the window. A split with fewer than two
  seeds on a side cannot be said. From the count's file each seed's filled slots inside the window can be worked
  for every arm, which is the truth's second measure but for the vehicles with two slots, seed by seed. The count
  gives nothing of the watch, on which the claims rest.
- **The cut and the window are one tick apart.** At an opening of 1,200 s the cut is in force on ticks 12,000 to
  17,999, and the window as the series bins it is ticks 12,001 to 18,000.
- **One more thing has been seen.** The tool's trial writes, under `target/`, every figure of seeds 1 to 4: each
  arm's custody and watch at the scarce fleets, and the four claims on three seeds, where none is beyond two
  standard errors. Those files were read by the agents that built and reviewed the tool, and the lead agent saw the
  trial's count, its spread and its verdicts. They are no seed of the pilot's or the study's, and what is expected
  above was written before the tool existed.
- **The binary.** On this machine a binary built again from the same code differs in its bytes, since the linker
  stamps the time. The binary that makes the pilot, the count and the spread is kept under its SHA-256 and is the
  file the reading and the spread made again run. The tool asks that the code under `crates` is still that
  commit's. Nothing cleans `target/` until the spread's values are committed, and a copy of the kept binary and of
  the record is held outside it.
- **How long.** By the tool's trial, sixteen runs at a time: the steps before the run take about an hour; the run
  three to three and a half hours on 240 seeds and five to six on 480; the spread made again half an hour. A run is
  2,400 s at an opening of 1,200 s and 2,700 s at 1,500 s. The trial's own pilot, on four seeds, left 1,500 s.
