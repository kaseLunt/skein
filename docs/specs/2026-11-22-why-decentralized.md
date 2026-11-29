# Why decentralized: a central controller with fallback, and a sweep of disruption

Status: design for v0.3. Short on purpose; the code is the detail. The arm itself was designed in the M2 spec
(`2026-09-28-m2-contested-design.md`, §14, "The comparison arm"). This note sets what is measured, what would count as
an answer, and how it is shown.

## Why

Skein's claim is that a team with no central controller keeps working when its network is disrupted. Nothing in the
repository measures that against the obvious alternative: one controller that sees the whole picture and hands out the
work. Until it does, the claim is an assertion, and the roadmap's fifth moment, "against what", is not built.

## The question, put so that it can come out either way

On the same scenarios and the same seeds, how does custody under a central controller compare with custody under the
decentralized team, as the share of the run in which the network is disrupted goes from none to most of it?

The shape to expect, which the measurement tests and does not assume: with no disruption the central controller is at
least as good, since it assigns over one picture; past some share of disruption the decentralized team is better. Any
other outcome is a result and is reported as it is: no crossover, the central arm better everywhere, or the
decentralized team better everywhere. The README's and the roadmap's words follow the data.

## The central arm

As the M2 spec has it, with what it left open settled here.

- **The station allocates custody.** At each 1 Hz round it assigns drones to custody slots over its own picture and
  the positions its fleet last reported, scoring a drone on a slot as the drone itself would, and taking the assignment
  that is best in total (Kuhn 1955). It broadcasts the assignment. A drone with no slot searches as it does today.
- **A drone follows the newest assignment it has heard.** After 10 s without one it falls back to the decentralized
  custody brain with the intent it holds, and follows again when an assignment reaches it.
- **It is an arm, never the default.** A scenario option and an arm flag select it; no committed scenario does, so no
  committed digest moves.

**The baseline must be fair, or the comparison is worth nothing.** These are the rules a reviewer will hold it to:

1. The station decides from what it has: the messages it received, its own radio, public data. The same information
   boundary as every other decision in the project.
2. One scoring function, shared by both arms in code, not copied. The same sensors, flight, radio and seeds.
3. The same hand-over rule: a drone that loses a slot keeps watching until its successor reports.
4. The fallback is the real decentralized brain, not a weakened one.
5. The assignment is solved exactly each round, with ties broken by id. It is deterministic by the project's rules.
6. Nothing is tuned for one arm after its results are seen. The arm's constants are fixed before the sweep is run, and
   a change to any of them runs both arms again.
7. The central arm is given no help it would not have: its broadcast costs bytes like any message, and it is lost
   where a link is down. (The bytes are counted, but the radio model puts no limit on what a link carries, so a long
   assignment is as likely to arrive as a short claim. A real link would be less kind to it.)

## The sweep

Disruption is scripted, so its share of the run can be set.

| Family | What is disrupted | Steps |
|---|---|---|
| Cut Off | 15 of 50 drones cut from the team and the station, from 300 s, for d seconds of a 720 s run | d = 0, 60, 120 (the committed scene), 240, 360 |
| Valley Watch (contested) | the source of interference on for d seconds of a 1,200 s run, from 300 s | d = 0, 150, 300, 600 (the committed scene), 900 |

- Each point runs both arms on seeds 1 to 20, paired by seed. More seeds where the paired difference is within two
  standard errors of zero and the point matters to where the lines cross.
- Custody is the evaluator's, by the M1 rule: the share of vehicle-ticks in which the operator's picture holds the
  vehicle, checked against the truth. Both arms are judged by the same measure. (This bullet first said the measure
  was "not the station's picture, which the central arm would flatter". That was wrong. The operator's picture is the
  station's tracks, so the measure reads what the station knows, and the review of the first result found that it
  does favour the central arm. The second addendum puts a measure from the drones' own tracks beside it.)
- A study tool writes each step's scenario from the committed one, changing only the window, runs both arms and writes
  one committed file of readings and one chart. No scenario file is added to the app.
- Reported per point: custody in each arm, the paired difference with its standard error, the message bytes per
  drone-second in each arm, and where the difference changes sign, if it does.

**Before the sweep, one check of the baseline.** On Valley Watch's ideal channel, where every message arrives, the
central arm should not lose to the auction. If it does by more than two standard errors, stop and find out why before
measuring anything else: a baseline that loses with a perfect network is suspect.

No gate is set on the direction of the result. The arm's own correctness is tested like any other code.

## How it is shown

- **The chart**: custody against the share of the run disrupted, one line an arm, the paired difference's band, the
  crossing marked if there is one. In the README, and in About under a heading of its own, drawn from the committed
  file.
- **One row** in the README's measured table, and the roadmap's fifth moment marked by what the data shows.
- **In the app**, a visitor can open a scene under the central arm from a link, to watch it during a cut. The tour is
  not changed in this slice.

As shown in the end: the charts are in the README, and About gives the finding in words under a heading of its own,
each figure held to the readings by a test. The link that opens a scene under the central arm was not built. The arms
look alike on the map, and a drone's record cannot yet tell an order from a win, so a card under the controller would
say a drone won what it was given. It is listed among the roadmap's rough edges.

## Not in this slice

M2d's identity work, relay tasks planned by the station, the airtime budget, a baseline with no coordination at all,
and mixed fleets. The M2 spec describes them; they wait.

## If it does not come out as hoped

If no regime is found where the decentralized team holds more, that is the finding. It is published with its chart,
the README's claim is reworded to what was measured, and the question becomes what the central arm's fallback buys.

## Addendum: the first result, and what is added because of it

Written after the two-arm sweep was read and before anything below was built or run. Its third family, its 60 s
after the window and its list of what is reported were replaced by the second addendum before any of it was run. The
rest stands.

**The first result.** The lines do not cross. The central arm holds more custody than the decentralized team at every
one of the ten steps, by 0.003 to 0.008 over the run (that reading is kept as
`docs/perf/why-decentralized/sweep-first.json`; `sweep.json` is now the last reading). By the section above
that is the finding, and it stays the headline whatever follows.

**What it cannot say.** The central arm's fallback is the decentralized brain. The sweep compared the auction alone
with the auction plus a controller, so it shows what the controller adds, not what the decentralized brain is for.
Two things were not measured:

1. the controller without the fallback, the arm that says what the fallback buys;
2. the station lost to the whole team. Cut Off takes 15 of 50 drones, and the sweep varied for how long, not how many.

And the measure looks one way only. Custody by the M1 rule is read from the operator's picture, and a drone the
station cannot hear adds nothing to it under any arm. What a cut-off drone does during a cut shows in that measure
only once the cut has ended.

**These are additions made after a result that did not come out as hoped.** That is when a study goes looking for the
measure that flatters it, so: each addition is defined here before it is run; the first result is not replaced or
moved from the top; every arm is reported by every measure at every step, whichever way it comes out; and none of
rules 1 to 7 above is relaxed.

### A third arm: the controller alone

`custody.fallback: auction | none`, read only under `allocation: central`. `auction` is the arm already measured.
With `none`, a drone that has no live order:

- keeps the slot it was last given for as long as it holds that slot's track, and flies it as before;
- searches once that track is dropped, or if its last order gave it no slot;
- makes no bid and takes no slot until an assignment names it again, and then follows it as the central arm does.

Nothing else differs from the central arm: the station's round, the message, the 10 s life of an order, the
hand-over while orders are live. It is meant as the fair form of a team that only a controller coordinates: a drone
goes on with the task it was given and with its own search, and does not coordinate with the others by itself.

### A third family: the station lost to everyone

Cut Off with its cut replaced by one between the station and every drone, the team's own links untouched, from 300 s
for d = 0, 60, 120, 240 and 360 s of the 720 s run, built by the study tool like the others. It is run only if the
scenario's cut script can already say it: no engine change is made for it. If it cannot, that is reported and the
family is left out.

### Two more measures

- **After the window**: custody by the M1 rule over the 60 s that follow the window's end, where the run has them,
  from the same custody per 10 s, with the six values given.
- **Watched by the team**: the M1 rule read from the drones' own tracks in place of the operator's picture. A vehicle
  is watched while some drone's track holds it inside the same gate with a measurement no older than the same 5 s.
  The evaluator's, against the truth, as custody is. It is what the team is doing whether or not anyone hears it.

### What is reported

For each step of each family, on seeds 1 to 60: each of the three arms by each of the four measures (over the run,
inside the window, after it, watched by the team), and two paired differences with their standard errors: the
decentralized team against the central arm, as before, and the controller alone against the central arm, which is
what the fallback buys.

**What would count as what.** If the controller alone holds as much as the central arm by every measure, the fallback
buys nothing in these scenes, and that is said. If it holds less, how much and by which measure is the answer to what
the decentralized brain is for here. Neither outcome changes the first result.

## Second addendum: after the review, and still before any of this is run

The review of the first result reproduced its numbers and found three things wrong in what was said about them. It
also read the first addendum. Both change the plan. When this was written the controller alone had been built and
tested, and no custody figure of it, and no figure by the team's measure in any study run, had been computed or read.

### What the review changes in the first result

- **The check of the baseline was too small to see what it was looking for.** On 20 seeds the two arms were not told
  apart on the ideal channel. On 60 the central arm leads there too, by about 0.003, as much as with the radio on. Its
  lead is an effect of how the work is assigned, there with a perfect network, and not of disruption. The rule "20
  seeds, then 60 where it is close" is dropped: everything is run on seeds 1 to 60, the baseline included.
- **The scripted disruption costs either arm little**: under one point of custody for half a run with 15 of 50 drones
  cut, a tenth of a point for interference over three quarters of a run. "No regime was found" is partly because no
  regime of real loss was tried. Each arm's loss against its own undisturbed step, and how the gap between arms moves
  with it, go into the readings, and a family is added that varies how many drones lose the station.
- **A flaw in the central arm, to its cost, is fixed before anything is run again.** When an order moves drones in a
  ring, each to a slot another of them holds, every one waits for a successor that is itself waiting, for the whole
  30 s of the hand-over. The rule now: a drone that sees it is in such a ring leaves for its new slot on that round. In
  every other case the hand-over is as it was. It is decided from what a drone already has, or from a mark the station
  sets from its heartbeats, and never by making the assignment less than exact. Every arm is run again.

### Four arms

The three arms with a controller share the station's round, the message and the 10 s life of an order. They differ
only in what a drone does with no live order.

| Arm | `custody` options | With no live order, a drone |
|---|---|---|
| Decentralized | `allocation: auction` | runs the auction. There are no orders |
| Central | `central`, `fallback: auction` | runs the auction. The arm of the first result |
| Central, each for itself | `central`, `fallback: solo` | takes the slot it scores highest and keeps it while it holds the track. It reads no teammate's claim and sends none, so nothing is outbid and nothing is handed over |
| Controller alone | `central`, `fallback: none` | keeps the slot it was last given while it holds the track, then searches. It takes no slot until an order names it |

The third arm is new here. The first addendum's arms could not tell a drone's own initiative from the team's
coordination: a drone of the controller alone ignores a vehicle it flies over, so its distance from the central arm
would measure any initiative at all, and not the auction. The arm between them separates the two.

In every arm the drones share tracks and divide the search as before. The 10 s is one constant for the three: under
the controller alone it leads to waiting where under the central arm it leads to the auction, so the share of
drone-seconds spent with no live order is reported for each arm at each step.

### Three families

The two of the first result, unchanged, and in place of the first addendum's third:

| Family | What is disrupted | Steps |
|---|---|---|
| How many lose the station | Cut Off's world with one cut of 240 s from 300 s that puts k of the 50 drones on the far side, the highest ids first. The drones on one side keep their links to each other | k = 0, 15 (Cut Off at 240 s, a step of the first family), 30, 45, 50 (the station alone on its side) |

### The measures, and the one a claim rests on

- **Primary, for every question: custody in the operator's picture, against the truth, over the whole run.** The M1
  rule, the project's measure since M1 and the one the first result was read by. It is what an operator can use.
- Beside it, as description:
  - the same inside the window, and from the window's end to the end of the run, with each arm's mean custody per
    10 s kept for every step so that the return after a cut can be drawn;
  - **watched by the team**: the same rule (gate, 5 s) on each drone's own confirmed tracks, a vehicle counted while
    any drone's holds it, sampled once a second. It tells what the team is doing while nobody hears it. It is custody
    nobody can use until the link is back, and one of fifty track lists passes a gate more easily than one fused
    picture, so its level is never set against the picture's: only arm against arm;
  - the share of drone-seconds with no live order, and the bytes.

### The questions, each with its one contrast

1. **Does the decentralized team hold more than the central arm as disruption grows?** Decentralized minus central.
   Asked first, and answered by the first result: no, at no step. It is run again after the fix, and the first
   reading is kept in the repository beside the new one.
2. **What does a drone's own initiative buy when no order reaches it?** Each for itself minus the controller alone.
3. **What does coordinating among themselves buy beyond that?** Central minus each for itself.

For 2 and 3 the claim rests on the primary measure at the four steps of the third family with k above zero.
Everything else is description. Four arms, three families and several measures make some hundreds of cells, and some
will pass two standard errors by chance: no claim is made from a single cell outside those named here.

### What holds by construction, and what is open

By construction:
- inside a window, a vehicle that only cut-off drones see is not in the operator's picture, under any arm;
- with every order arriving, the three controller arms are the same brain: at k = 0 and on the ideal channel they can
  differ only in the rare lapse;
- the controller alone cannot take up a vehicle its cut-off drones lose until an order arrives, so there it does as
  well as the others or worse. How much worse, and for how long after the cut, is the measurement;
- with the station lost to every drone, the central arm is the decentralized team after a wait of 10 s.

Open:
- whether the auction holds more than every drone for itself, at this density of 50 drones to 12 vehicles;
- how much the controller alone loses, and how fast custody in the picture returns after a cut under each arm;
- whether the gap of question 1 moves with how many drones are cut.

### What is reported

For each step of each family and for the ideal channel, on seeds 1 to 60: all four arms by every measure above; the
three contrasts with their standard errors; each arm's loss against its own family's undisturbed step; and how each
contrast moves against that step. Whichever way each comes out.

## Third addendum: after the second review, before the last run

The four-arm study was run once, as the second addendum had it (commit `698dd19`; its readings are kept as
`docs/perf/why-decentralized/sweep-second.json`). A second review reproduced its numbers and found that questions 2
and 3 could not be answered from it. Question 1's answer stood. What follows is decided after reading those figures,
and each change is made for a reason the review showed in the arms' behaviour. None was chosen by its effect on a
contrast, and two of the three take away a difference that favoured the auction.

### What was wrong with the arms as built

- **The three controller arms were not one brain while orders arrive**, though the second addendum said they were by
  construction. A drone's first order reaches it 1 to 2 s after launch. Until then a drone of each arm did something
  different, and the fleet launches within sight of a vehicle in most seeds. Under each for itself about 31 of the 50
  drones took a slot in that second, the fleet spread about 2 s later, and vehicles were found later: about a
  quarter of a point of custody over a run, present at every step and nothing to do with any cut.
- **Each for itself stopped the search.** A drone with no order took the track it scored highest among all it knew
  of within 3 km, seen by it or only reported to it. Within two minutes of a cut 44 to 50 of 50 drones were on slots,
  up to 16 on one vehicle, and none to six were searching. Vehicles not yet found when the cut opened stayed unfound.
  Its loss of about one point at k = 45 and k = 50 measures that, and not what coordinating custody is worth. It is
  the auction's bidding rule with the claims taken out, and it is reported as that.
- **The ring rule did not help the arm it was made for.** The 30 s wait it removed was rare: of 76 rings a member
  saw in eight runs, 57 were carried out anyway within a second or two, 17 were called off by the station's next
  order, and two waited. The rule carried out the swaps the station would have called off, moved the central arm by
  -0.0009 +/- 0.0008, and made the only hand-over that leaves a vehicle before its successor reports, against rule 3.

### What changes

1. **Until its first order a drone of any controller arm runs the auction**, as the central arm always did. With
   every order arriving the three are then the same run, tick for tick, and a test holds them to it.
2. **Each for itself acts on what it senses.** With no live order a drone takes a slot only on a vehicle its own
   sensor is watching, the one it scores highest. The rest is as before: it reads no claim and sends none, keeps the
   slot while it holds the track, and searches when it has none.
3. **The ring rule is taken out.** The central arm is again the arm of the first result, with every hand-over
   waiting for its successor. A ring of ordered moves that waits out its 30 s is a known, counted limit of the arm.

The families, the seeds, the measures, the primary measure, the three contrasts and their claim cells do not change.

### Added to what is reported

- Central minus the controller alone, as description and not a claim, with the smallest difference each cell could
  have shown.
- The share of vehicles the team watches when a window opens. In Cut Off's world the cut opens at 300 s with about
  28 % of the vehicles not yet found, so a cut there interrupts a search as well as a watch.
- Counts of steps leave out the undisturbed step, where no order lapses. The charts mark the claim cells. The chart of
  the team's watch says its level is never set against the picture's.

### What would count as what

If the three controller arms are not told apart at the claim cells, the answer to questions 2 and 3 is that neither
a drone's own initiative nor coordinating custody among the drones is shown to buy anything in these worlds, and the
write-up says why: fifty drones to twelve vehicles, every vehicle present from the start, a search that goes on
under every arm, and a vehicle that stays watched with no custodian named.

**This is the last run of this slice.** Whatever it reads is published. A scarcer fleet, vehicles that arrive during
a cut and drones that are lost are other questions. They go to the roadmap and are defined before they are run.

## Fourth addendum: every arm reads a claim by position, and the study is run again

Written on 2026-11-25, before any run of it. The third addendum called its run the last of the slice, and for the
arms as they were it was (commit `4bef17a`; its readings are kept as
`docs/perf/why-decentralized/sweep-third.json`). The arms have changed since. A reference to a track now carries
where its author held the track, and each reader takes it for one of its own confirmed tracks by position
([the identity note](2026-11-24-identity-under-scarcity.md)). One function does it for every reader: a drone reading
a teammate's claim, a drone reading the station's order, and the station reading the slot a heartbeat reports. So
all four arms decide differently, and by this note's own rule every arm is run again.

### What does not change

The four arms as the third addendum has them, the three families and their steps, seeds 1 to 60, the measures, the
primary measure, the three questions with their contrasts and claim cells, the fourth contrast as description, and
the tool but for the file and the addenda it names. The code is the commit the identity gate was read on
(`1b6545d`). Nothing in it was chosen by its effect on a contrast of this study: the study's tool has not been run
on that code, in whole or in sample.

The check of the ideal baseline stands as it was written. If the central arm loses there to the decentralized team
by more than two standard errors, the tool stops with nothing written, and the cause is found before anything else
is done.

### What is already known, and so is no prediction

From the identity gate, read on 2026-11-25, on Valley Watch's ideal channel at seeds 1 to 20. Those are twenty of
this study's sixty baseline seeds.

- The decentralized team's custody rose by 0.0027 with a standard error of 0.0016, which is not a rise at two
  standard errors.
- The central arm changed. Its vehicles once found go without a drone less often (0.113 of a vehicle a tick became
  0.083), and it has fewer short duplicates. Its custody was not computed there.

(2026-11-28, from the review of the fourth reading: this list was short. The tuning of the identity rule had read the
team's custody at the chosen constants on this same cell at seeds 21 to 40, on 2026-11-24
(`docs/perf/identity/tuning.json`, the rehearsal's row 6), and those twenty values are the fourth reading's on those
seeds, seed for seed. So when this rule was written the team's custody on the new arms was known on forty of the
cell's sixty seeds, where its rise is 0.0019 ± 0.0009, and the controller's on none. The team's custody over the run
on Cut Off's seeds 1 to 20, with its cut and without, had been read as well, when M2a's paired arms were made again
(`31a1660`). Those are two of the study's settings.)

### The prediction, and how it is read

The identity note predicted, before its fix was built: the decentralized team's custody rises, and the controller's
lead over it at the undisturbed settings is smaller than a third of a point. A third of a point is what the lead
was. On the ideal channel the third reading has decentralized minus central at −0.0032 with a standard error of
0.0011. Read to the letter, "smaller than a third of a point" would hold if nothing moved, so it is read as a
change, by a rule set here before the run.

- **The cell.** The ideal baseline: Valley Watch on the ideal channel, seeds 1 to 60, by the primary measure.
- **The rise.** Each seed's decentralized custody in the new reading less the same seed's in the third. A rise is
  shown if the mean is above two of its standard errors.
- **The lead.** Each seed's decentralized minus central in the new reading, less the same seed's in the third. The
  lead is shown smaller if that mean is above two of its standard errors, shown larger if it is below minus two, and
  otherwise not shown to have moved.
- **Beside them, as description:** the same two figures at the other two undisturbed steps, Valley Watch
  (contested) with no source (−0.0031 in the third reading) and Cut Off's world with no cut (−0.0048), and the lead
  that remains with its own standard error.

What each outcome is taken to mean:

- **Smaller, and what remains is within two standard errors of zero.** Names that had diverged account for the
  lead, as far as sixty seeds can show.
- **Smaller, and a lead remains.** They account for part of it, and the rest is still unexplained.
- **Not shown to have moved.** Diverged names are not shown to be its cause. That is the finding, and the cause the
  v0.3 study narrowed and did not find stays open.
- **Larger.** Reading claims by position helps the controller more than the team, and that is said.

Questions 1 to 3 are read again by their own rules at their own claim cells, whichever way each comes out. Question
1's answer in the third reading was no, at no step. Its claim cells are every step, and of that many some will pass
two standard errors by chance. So one step that now reads the other way is reported as that step's reading and does
not change the answer: the answer changes for a family only if the decentralized team is ahead by more than two
standard errors at more than one of its steps.

### What follows the new file

The README, the About panel, the study note and the charts follow it. The third reading stays in the repository
beside the first two, and what moved between the third and this one is reported arm by arm.

## The fourth reading, read

Read on 2026-11-25. The tool ran once, whole, at `70cf891`. Its four files were committed as they came (`1a4e2ee`),
before anything was written about them, and only documents changed between the two commits. The check of the ideal
baseline passed. The prediction was read first, by the fourth addendum's rule, and questions 1 to 3 after it. Every
figure below is custody in the operator's picture over the run, from `sweep.json` and `sweep-third.json` in
`docs/perf/why-decentralized/`, on seeds 1 to 60, a difference paired by seed ± its standard error.

### The prediction

At the cell the rule names, Valley Watch on the ideal channel:

- **The rise.** The decentralized team's custody was 0.8321 and is 0.8346. Seed by seed the rise is 0.0025 ± 0.0009.
  A rise is shown.
- **The lead.** Decentralized minus central was −0.0032 ± 0.0011 and is −0.0002 ± 0.0012. Seed by seed its change is
  +0.0030 ± 0.0013. The lead is shown smaller.
- **What remains** is within two standard errors of zero. The team is higher in 29 seeds and lower in 31.

That is the first of the four outcomes: names that had diverged account for the lead, as far as sixty seeds can show.

How far that is. The cell could have shown a lead of 0.0035, which is 2.8 of its standard errors, and the lead it had
was 0.0032. So the null alone does not rule out a lead of the old size. What shows that the lead fell is the change,
which is 2.3 of its standard errors, and the rise, which is 2.9.

(2026-11-28, from the review: the test of the change was the weaker of the two, and this did not say so. Its standard
error is 0.0013, so by the measure this note uses for a cell, 2.8 standard errors, it could have shown a change of
0.0037, and the whole lead was 0.0032. Had the repair removed all of the lead, the test would have shown it about two
times in three. And "account for the lead", in the line above, says more than the reading shows: the correction under
"What this says, and what it does not" narrows it.)

Beside it, as description. With no source on the contested scenario the rise is 0.0025 ± 0.0009, and the lead went
from −0.0031 to −0.0002 ± 0.0012, a change of +0.0029 ± 0.0014. In Cut Off's world with no cut the rise is
0.0040 ± 0.0015, and the lead went from −0.0048 to −0.0001 ± 0.0020, a change of +0.0047 ± 0.0023. These are one
world on one set of seeds, and not three confirmations.

### Every setting, the third reading against the fourth

"Seeds" is the fourth reading's: decentralized lower, then higher.

| Setting | Decentralized | Central | Decentralized minus central, third | Fourth | In SEs | Seeds | Its change | In SEs |
|---|---|---|---|---|---|---|---|---|
| Ideal channel | 0.8321 → 0.8346 | 0.8353 → 0.8348 | −0.0032 ± 0.0011 | −0.0002 ± 0.0012 | 0.1 | 31 / 29 | +0.0030 ± 0.0013 | 2.3 |
| Cut Off, 0 s (k = 0) | 0.7274 → 0.7315 | 0.7322 → 0.7316 | −0.0048 ± 0.0019 | −0.0001 ± 0.0020 | 0.0 | 32 / 28 | +0.0047 ± 0.0023 | 2.1 |
| Cut Off, 60 s | 0.7257 → 0.7292 | 0.7309 → 0.7304 | −0.0052 ± 0.0018 | −0.0012 ± 0.0021 | 0.6 | 32 / 28 | +0.0040 ± 0.0023 | 1.7 |
| Cut Off, 120 s | 0.7247 → 0.7276 | 0.7298 → 0.7295 | −0.0050 ± 0.0016 | −0.0019 ± 0.0022 | 0.8 | 34 / 26 | +0.0032 ± 0.0024 | 1.3 |
| Cut Off, 240 s (k = 15) | 0.7192 → 0.7246 | 0.7272 → 0.7252 | −0.0079 ± 0.0020 | −0.0007 ± 0.0025 | 0.3 | 33 / 27 | +0.0073 ± 0.0028 | 2.6 |
| Cut Off, 360 s | 0.7187 → 0.7241 | 0.7269 → 0.7248 | −0.0081 ± 0.0021 | −0.0007 ± 0.0026 | 0.3 | 33 / 27 | +0.0075 ± 0.0029 | 2.6 |
| Contested, 0 s | 0.8321 → 0.8346 | 0.8352 → 0.8348 | −0.0031 ± 0.0011 | −0.0002 ± 0.0012 | 0.2 | 31 / 29 | +0.0029 ± 0.0014 | 2.1 |
| Contested, 150 s | 0.8314 → 0.8342 | 0.8350 → 0.8344 | −0.0036 ± 0.0011 | −0.0002 ± 0.0013 | 0.2 | 31 / 29 | +0.0034 ± 0.0014 | 2.5 |
| Contested, 300 s | 0.8311 → 0.8342 | 0.8349 → 0.8344 | −0.0038 ± 0.0011 | −0.0002 ± 0.0013 | 0.2 | 30 / 30 | +0.0036 ± 0.0014 | 2.6 |
| Contested, 600 s | 0.8308 → 0.8342 | 0.8350 → 0.8344 | −0.0041 ± 0.0011 | −0.0002 ± 0.0013 | 0.2 | 30 / 30 | +0.0039 ± 0.0014 | 2.9 |
| Contested, 900 s | 0.8311 → 0.8342 | 0.8349 → 0.8344 | −0.0038 ± 0.0011 | −0.0002 ± 0.0013 | 0.1 | 30 / 30 | +0.0037 ± 0.0014 | 2.7 |
| Station lost to k = 30 | 0.7031 → 0.7023 | 0.7110 → 0.7078 | −0.0078 ± 0.0027 | −0.0056 ± 0.0034 | 1.7 | 37 / 23 | +0.0023 ± 0.0038 | 0.6 |
| Station lost to k = 45 | 0.5973 → 0.6090 | 0.6177 → 0.6115 | −0.0204 ± 0.0062 | −0.0025 ± 0.0059 | 0.4 | 26 / 34 | +0.0180 ± 0.0067 | 2.7 |
| Station lost to k = 50 | 0.4476 → 0.4492 | 0.4490 → 0.4493 | −0.0015 ± 0.0007 | −0.0001 ± 0.0008 | 0.1 | 27 / 33 | +0.0014 ± 0.0006 | 2.1 |

- In the third reading the central arm was higher beyond two standard errors in all fourteen settings. In the fourth
  it is in none.
- The change is beyond two standard errors in eleven of the fourteen. It is not at Cut Off's 60 s and 120 s, nor at
  k = 30.
- All fourteen differences are still below zero, from −0.0001 to −0.0056. Fourteen settings of one world on one set
  of seeds are not fourteen findings, and a sign in every one of them is not nothing either. No claim is made from it.
- k = 30 is the least settled. It is the one setting where the team's custody is lower than it was
  (−0.0008 ± 0.0033), its lead is not shown to have moved, and what remains is the largest, −0.0056 ± 0.0034, which is
  1.7 of its standard errors.
- What a cell could have shown, at 2.8 of its standard errors, runs from 0.0023 at k = 50 to 0.0165 at k = 45.

### Arm by arm

Each arm's custody in the fourth reading less the same seed's in the third. A star marks a change beyond two
standard errors.

| Setting | Decentralized | Central | Each for itself | Controller alone |
|---|---|---|---|---|
| Ideal channel | +0.0025 ± 0.0009 * | −0.0005 ± 0.0009 | −0.0005 ± 0.0009 | −0.0005 ± 0.0009 |
| Cut Off, 0 s (k = 0) | +0.0040 ± 0.0015 * | −0.0007 ± 0.0017 | −0.0007 ± 0.0017 | −0.0007 ± 0.0017 |
| Cut Off, 60 s | +0.0035 ± 0.0016 * | −0.0005 ± 0.0017 | −0.0005 ± 0.0017 | −0.0006 ± 0.0018 |
| Cut Off, 120 s | +0.0029 ± 0.0017 | −0.0003 ± 0.0017 | −0.0003 ± 0.0017 | −0.0005 ± 0.0016 |
| Cut Off, 240 s (k = 15) | +0.0053 ± 0.0020 * | −0.0019 ± 0.0020 | −0.0019 ± 0.0020 | −0.0018 ± 0.0020 |
| Cut Off, 360 s | +0.0054 ± 0.0020 * | −0.0020 ± 0.0020 | −0.0020 ± 0.0020 | −0.0020 ± 0.0020 |
| Contested, 0 s | +0.0025 ± 0.0009 * | −0.0004 ± 0.0010 | −0.0004 ± 0.0010 | −0.0004 ± 0.0010 |
| Contested, 150 s | +0.0028 ± 0.0009 * | −0.0005 ± 0.0010 | −0.0005 ± 0.0010 | −0.0004 ± 0.0010 |
| Contested, 300 s | +0.0031 ± 0.0009 * | −0.0005 ± 0.0010 | −0.0005 ± 0.0010 | −0.0004 ± 0.0010 |
| Contested, 600 s | +0.0033 ± 0.0009 * | −0.0006 ± 0.0010 | −0.0005 ± 0.0010 | −0.0003 ± 0.0010 |
| Contested, 900 s | +0.0031 ± 0.0009 * | −0.0005 ± 0.0010 | −0.0005 ± 0.0010 | −0.0003 ± 0.0010 |
| Station lost to k = 30 | −0.0008 ± 0.0033 | −0.0031 ± 0.0023 | −0.0033 ± 0.0023 | −0.0031 ± 0.0023 |
| Station lost to k = 45 | +0.0117 ± 0.0052 * | −0.0062 ± 0.0049 | −0.0069 ± 0.0049 | −0.0060 ± 0.0049 |
| Station lost to k = 50 | +0.0016 ± 0.0006 * | +0.0003 ± 0.0005 | −0.0004 ± 0.0008 | +0.0003 ± 0.0005 |

- The decentralized team rose beyond two standard errors in twelve of the fourteen settings. It did not at Cut Off's
  120 s or at k = 30.
- No arm with a controller is shown to have moved in any setting. The central arm's change is below zero in thirteen
  of the fourteen, from −0.0003 to −0.0062, each within two standard errors. At the baseline the lead fell by 0.0030,
  of which 0.0025 is the team's rise and 0.0005 is the central arm's fall, which is not shown.
- Where every order arrives the three arms with a controller still end on one state digest in 60 of 60 seeds: at the
  baseline and at each family's step with no disruption.

### Questions 1 to 3, by their own rules

**Question 1: no, at no step, and the central arm leads at none.** The decentralized team is ahead beyond two
standard errors at no step of any family, so by the fourth addendum's rule the answer changes for no family. What
has changed is what the third reading said beside it. There the central arm was higher beyond two standard errors at
every step. Here the two are not told apart at any. By what the team itself watches, as description, decentralized
minus central is within two standard errors at every setting, as it was: −0.0010 to +0.0004, where the third reading
had −0.0031 to −0.0015.

**Questions 2 and 3: as before.** The eight claim cells, in the third family:

| k, of 50 | Each for itself minus controller alone (question 2) | Could have shown | Central minus each for itself (question 3) | Could have shown |
|---|---|---|---|---|
| 15 | −0.00004 ± 0.00006 | 0.0002 | −0.00005 ± 0.00005 | 0.0002 |
| 30 | −0.00019 ± 0.00015 | 0.0004 | +0.00024 ± 0.00014 | 0.0004 |
| 45 | −0.00105 ± 0.00070 | 0.0020 | +0.00091 ± 0.00070 | 0.0020 |
| 50 | −0.00087 ± 0.00070 | 0.0020 | +0.00084 ± 0.00070 | 0.0020 |

All eight are within two standard errors of zero. Neither a drone's own initiative nor coordinating custody among the
drones is shown to buy anything in these worlds, as the third reading had it. The cells at k = 45 and 50 are wider
than they were: they could have shown 0.0004 to 0.0008 and now could show 0.0020.

As description, added on 2026-11-28 because this section had left it out: the fourth contrast, central minus
controller alone, is beyond two standard errors at one cell, k = 45, where it reads −0.00014 ± 0.00007. The third
reading had it within two at every setting. It is description in every cell, and no conclusion is drawn from one.

### What this says, and what it does not

- The lead that the first three readings found and did not explain is not there once every arm reads a claim by
  position. The decentralized team had been holding one vehicle under two names with two drones for minutes at a time
  ([the identity note](2026-11-24-identity-under-scarcity.md)), and the central arm, which assigns each slot once,
  had not. The comparison had been measuring that fault.

  2026-11-28, from the review of this reading. The point above says more than the reading shows, and its last
  sentence, that the comparison had been measuring that fault, is withdrawn. What the reading shows at the rule's
  cell is that the team's custody rose and that a lead is no longer seen. That the repair accounts for the lead rests
  on the change, +0.0030 ± 0.0013, by the test described under the prediction above, on the seeds the lead had been
  found on, forty of them read for the team before the rule. On seeds 1 to 40 the change is +0.0016 ± 0.0014, and on
  seeds 41 to 60 it is +0.0060 ± 0.0027. So the seeds read beforehand are not what carries the change: the twenty
  that had not been read give most of it, beyond two standard errors by themselves. It rests on few seeds, and not
  on the ones that had been seen.

  The reviewer ran the cell on both codes on 120 seeds that no document names, 1001 to 1120, with the old code built
  from `4bef17a` and each binary first held to its committed reading on three seeds. Those runs are not committed and
  are no reading of this study. They are told here because they are why this is corrected. The rise came again,
  +0.0021 ± 0.0006. The lead on the old code was half the size, −0.0016 ± 0.0007. Its change was +0.0014 ± 0.0008,
  which by the fourth addendum's rule is the third outcome: a rise shown, and the lead not shown to have moved. The
  central arm did not fall there (+0.0007 ± 0.0006), so the arm compared against was not made worse. With the
  study's sixty, 180 seeds give a change of +0.0019 ± 0.0007, which is 2.8 standard errors. That figure holds the
  study's sixty, the seeds the lead was found on, and is no test. Twelve of the reviewer's runs were made again when
  this correction was written, and agree; they are not committed either.

  "Not told apart at any", under Question 1 above, is true of sixty seeds. At the setting the tables have as least
  settled, the station lost to 30 of the 50 drones, the reviewer's sixty further seeds gave −0.0052 ± 0.0032, where
  the study has −0.0056 ± 0.0034: the same size and sign again, and within two standard errors by themselves. The
  120 together give −0.0054 ± 0.0023, which is beyond two; that figure too holds the study's sixty, and this
  setting was looked at because it was the widest of fourteen. So a lead there is likely and is not shown. By what
  the team itself watches the two arms do not differ there (+0.0002 ± 0.0015).

  The sentence on what the team itself watches, under Question 1, quotes a range that moved. By that measure the
  change is beyond two standard errors at no setting, and at this cell most of it is the central arm lower,
  −0.0014 ± 0.0011, and the rest the team higher, +0.0006 ± 0.0010.

  What follows: the cell is read again on both codes, and the fourteen settings on the new one, on seeds nothing
  has read, by a rule in an addendum committed before the run.

  2026-11-29: it has been, by the fifth addendum below, and [it is the first of that addendum's
  outcomes](#the-fifth-reading-read): the repair accounts for the lead, to within what 480 seeds can show. With the
  station lost to 30 of the 50 drones the controller is shown ahead on 240 seeds, so the lead there that this
  correction has as likely and not shown is now shown. The reviewer's runs told above, which were not committed,
  have been made again and are in `replication.json` under `seen`, kept apart from the reading.
- It does not say the auction is as good as the exact assignment. It says that in these scenes, fifty drones to
  twelve vehicles, a difference is not shown at sizes of 0.0023 to 0.0165 of custody, and at the baseline a lead of
  the old size is at the edge of what the cell shows.
- It does not say what the exact assignment, the absence of hysteresis or one fused picture is each worth. The study
  note had those as not separated. With no lead shown there is nothing here to separate them by.
- The figures of the two reviews that compared how often each arm was outbid, and how much drone-time each spent on
  custody duty, were measured on the old arms and are not measured again.
- The third reading is not withdrawn. It is what those arms did, and it stays beside the first two.

### What follows this

The README, the About panel and the charts say what this reading shows. The v0.3 study note is the record of the
first three readings and of the two reviews: it stays as written, with a dated line under its title and a table at its
end of what has moved. This reading is the v0.3.2 study note's to explain.

## Fifth addendum: the cell and the fourteen settings, read again on seeds nothing has read

Written on 2026-11-28, before the tool that makes this reading exists, and so before it has run on any seed this
addendum names.

### Why

The fourth reading passed the rule set for it. Its review then found three things, each in a dated correction above.
Forty of the cell's sixty seeds had been read for the team before the rule was written. The test of the lead's
change could not be relied on to show a change the size of the whole lead. And on 120 seeds of the reviewer's own,
the change did not pass the rule.

There is a fourth, which no correction says. The lead was found on those same sixty seeds, by the first three
readings, and a difference found on a set of seeds is on average larger there than anywhere else. So the fourth
addendum's question is asked again where none of this applies, with enough seeds to answer it.

The review also took the one setting the fourth reading had as least settled, the station lost to 30 of the 50
drones, and found the same gap again on sixty more seeds: within two standard errors by themselves, and beyond two
with the study's sixty. So the fourteen settings are read again as well.

### What is run

Two arms, decentralized and central. The questions here are the lead's. The two arms that differ in what a drone
does when no order reaches it are in none of them and are not run.

- **The cell, on both codes.** Valley Watch on the ideal channel, seeds 3001 to 3480, on the third reading's code
  (`4bef17a`) and on the code as it stands: 1,920 runs.
- **The fourteen settings, on the code as it stands.** The study's baseline and the thirteen distinct points of its
  three families, as the study's tool defines them, on seeds 3001 to 3240. The baseline's runs are the cell's first
  240 seeds. 6,240 more runs.
- **What the review saw, made again and kept apart.** The cell on both codes at seeds 1001 to 1120, and the station
  lost to 30 of the 50 drones on the code as it stands at seeds 1001 to 1060: 600 runs. The reviewer read these
  before this rule existed. They go in the file under a heading of their own and enter no test below. They are there
  so that the corrections above rest on a committed file.

That is 8,760 runs, three to four hours of the desktop.

The measures are the study's: custody in the operator's picture over the run, which is primary, and what the team
itself watches, which is description.

**The seeds.** No tool, test, scenario or note names a seed from 3001 to 3480. The study and the gates use 1 to 100,
the scarce-fleet pilot 101 to 110, the identity rule's tuning 21 to 40 and 201 to 220, the review 1001 to 1120, and
one parity case seed 2509 of another scenario. The seed ranges above are constants of the tool and no flag changes
them. Its tests and its one other way of running, a trial, use seeds 1 to 60, whose values are committed, and a
trial writes to no committed file.

**The two codes.** The tool builds the old code from `4bef17a`, in a folder under `target/`, from that commit's
`crates`, `Cargo.toml`, `Cargo.lock` and `rust-toolchain.toml`. Both codes run the scenario files as they stand:
between that commit and this one no scenario of the study changed, and the tool stops if one has.

Before any run that counts, each binary is held to what is committed. The old one must give `sweep-third.json`'s
custody and watch in both arms at the baseline on seeds 12, 41 and 55, and the new one `sweep.json`'s. The new one
must also give `sweep.json`'s in both arms at each of the fourteen settings on seed 33. If any value differs the
tool stops and writes nothing. The modules of the code as it stands were split after the fourth reading (`bddda91`).
This guard, and CI's sample of the study, are what say its behaviour is still the fourth reading's.

### How it is read

**The cell, seeds 3001 to 3480.** Four figures, each the mean over seeds of a per-seed difference in custody, with
its standard error:

- *the rise*: decentralized on the new code less decentralized on the old;
- *the lead before*: decentralized less central, on the old code;
- *the lead's change*: decentralized less central on the new code, less the same on the old;
- *what remains*: decentralized less central, on the new code.

A figure is shown when its mean is beyond two of its standard errors, as everywhere in this note. A lead is the
controller's: decentralized less central, shown below zero. The outcomes are fixed here, and every reading falls in
exactly one.

1. A lead before is shown, its change is shown above zero, and what remains is not a lead beyond two standard
   errors. **The repair accounts for the lead, to within what this cell can show, on seeds the lead was not found
   on.** The documents may say so, with each size and with the remaining lead the cell could have shown. If what
   remains is shown above zero, they say too that the team is ahead on a perfect network, and by how much.
2. A lead before is shown, its change is shown above zero, and what remains is still a lead beyond two standard
   errors. **The repair accounts for part of the lead**, and the sizes say how much.
3. A lead before is shown, and its change is within two standard errors. **The repair is not shown to have moved
   the lead.** The fourth reading's first outcome is then what sixty seeds gave and no finding of the study, and the
   documents say only what the rise reads.
4. No lead before is shown. **The lead of the first three readings is not found on other seeds**, at the size this
   cell can show, and there is nothing there for the repair to account for. The change and what remains are given as
   description.
5. A lead before is shown, and its change is shown below zero: the lead is larger on the new code. It is reported as
   it is, and its cause is looked for before anything else is written.

The rise is reported under every outcome, shown or not.

**What the cell can show**, worked from the study's own sixty seeds, which is all that is committed. On 480 seeds
the standard errors would be 0.00031 for the rise, 0.00037 for the lead before, 0.00047 for the change and 0.00044
for what remains. At 2.8 standard errors, this note's measure of what a cell can show, that is a rise of 0.0009, a
lead of 0.0011, a change of 0.0013 and a remaining lead of 0.0012. The lead was 0.0032 on the study's seeds and
0.0016 on the reviewer's. A change of 0.0014, the smallest figure anyone has read for it, would pass the rule five
times in six.

**The fourteen settings, seeds 3001 to 3240.** At each, decentralized less central by custody in the picture. The
controller is shown ahead at a setting if the mean is below minus two standard errors, and the team if it is above
two. Two cells carry a claim and are named now.

- *The station lost to 30 of the 50 drones.* The study's sixty seeds gave −0.0056 ± 0.0034. On 240 seeds the
  standard error would be 0.0017, and a lead of 0.0047 could be shown. If the controller is shown ahead there, the
  documents say that it is and by how much, and say beside it what the team itself watches reads there. If it is
  not, they say that 240 seeds show no lead there, with the size those seeds could have shown. If the team is shown
  ahead, they say that.
- *The baseline*: what remains in the cell above, on all 480 seeds.

The other twelve settings are description, and so is any count of settings beyond two standard errors: the fourteen
are one world and one set of seeds. Every setting is given with what it could have shown, which on 240 seeds runs
from 0.0012 to 0.0083 where sixty gave 0.0023 to 0.0165. No sentence says of a setting that neither arm is ahead
without that figure beside it.

A figure over the study's sixty seeds and these together is description and is marked so. The review's seeds are
pooled into no figure.

### What is expected

This is written with the review's seeds already seen, so it is an expectation and no prediction. A rise of about
0.002, shown. A lead before of about 0.002, shown. A change of 0.0014 to 0.0019, shown. What remains within two
standard errors. The controller ahead by about half a point with the station lost to 30 of 50, shown, and no
difference there in what the team itself watches. That is the first outcome, with a lead about half the size the
documents first gave it.

### What may not be done

One run, read once, and then read again by a reviewer who has not seen the first reading. Whoever builds the tool
runs it only as a trial, on seeds 1 to 60. The run that counts is made by someone else, after a review of the tool.

No seed is added once a figure has been seen, and none is dropped. The tool prints no figure of the reading until
every run has finished and the file is written. If the guard fails or a run fails, the cause is found and the whole
reading is made again on the same seeds.

The tool writes one file, `docs/perf/why-decentralized/replication.json`: every run's custody, watch and digest, and
the figures above derived from them. A mode that needs no run recomputes every derived figure from the per-seed
values, and CI runs it. The old code's half cannot be made again without building that commit, so a test holds the
file to its SHA-256.

### What follows

The README, About, the v0.3.2 study note, its release note and the roadmap say what this reading shows, under
whichever outcome it is. The fourth reading's section keeps its words and its corrections.

### Made plain before the run

Written on 2026-11-28, after the tool was built and reviewed and before it has run on any seed this addendum names.
No figure of the reading exists. The review of the tool found the rule unclear in four places and wrong in one fact.
What follows changes no seed, no figure's definition and no outcome's condition.

- **What remains, under the fourth outcome.** The fourth outcome gives the change and what remains as description,
  and the settings' paragraph names what remains at the baseline as a cell that carries a claim. Both stand, since
  they answer different questions. As part of the account of the repair, what remains is description when no lead
  before is shown: there is no lead for it to be the remainder of. As the baseline's reading among the settings it
  is read by the settings' rule under every outcome, on the cell's 480 seeds: the controller shown ahead below minus
  two standard errors, and the team above two.
- **The baseline among the fourteen.** Its entry on seeds 3001 to 3240, beside the other thirteen, is description.
  Its claim is the cell's, on 480 seeds, and that is the figure the documents quote.
- **A run that is stopped, and a run that fails.** A run stopped from outside, by the machine or by whoever makes the
  reading, is made again and the reading goes on: the simulation is deterministic, so it is the same run. A run that
  fails of itself stops the reading with nothing written. If its cause is in the tool or the machine, the cause is
  mended and the whole reading is made again on the same seeds. If its cause is in the engine, there is no reading
  under this addendum: it is reported, and a new addendum says what is read next. No seed is dropped in any case.
- **The edge, and the rest of the fourth outcome.** A mean at exactly two standard errors is not shown, as everywhere
  in the study. The fourth outcome is every reading in which the controller's lead before is not shown, the team
  shown ahead on the old code among them.
- **How long.** By the tool's trials the run takes five to six hours of the desktop, and not three to four.

While it runs, each finished run's values are kept in a record under `target/`, so that a run stopped from outside
can go on. Nobody opens that record before the reading's file is written and committed.

## The fifth reading, read

Written on 2026-11-29, after the run. The rule is the fifth addendum above, and no word of it has changed since the
run began.

### The run

Once. It began at 22:33 on 2026-11-28 and ended at 03:15 on the 29th: 8,760 runs in one pass, none stopped and made
again, 4 h 42 min. The times are from the shell that started the run and the tool's own progress lines, neither of
which is committed: the file holds the date, the count of runs and that none came from an interrupted run. The guard held first, 40 runs and 80 values, each the committed
study's. The new code is `a087df1` and the old is `4bef17a`, and the file names each binary by its SHA-256. The file
was committed as the tool wrote it, in a commit of its own (`7dc4d36`) before the commit that holds this section,
and a test holds it to its bytes.

Who did what, said plainly. This project is built by agents under one author
([how it was built](../how-it-was-built.md)), and every commit here has that one author. The tool was built by one
agent, which ran it only as a trial. A second agent reviewed the tool before the run. The run was started by the
lead agent, the one that directs the others, and by neither of those two. That is what the addendum's "someone
else" comes to here: another agent, and no other person.

It was read twice. The first reading was written down by the lead agent from the figures the tool printed, before
the file was opened. The second was made by a fresh agent that was given the rule and the file and not the first
reading, from the file's per-seed values and with none of the tool's code. They give the same outcome and the same
two claims, and no figure differs. That is independence of what each was shown, and not of people, and neither
reading is a committed file. What anyone can check is the arithmetic.
`node tools/metrics/lead-replication.mjs --verify` recomputes every figure the file holds from its per-seed values,
and CI runs it. The figures below that the file does not hold (the central arm's own change, the halves, the seeds
left out, the share and the counts of signs) are computed by a test,
`node --test tools/metrics/lead-replication.test.mjs`.

The file holds no seed beside a run, only each block's range and its values in seed order. So sixteen runs of the
cell were made again on the two binaries, in both arms, at seeds 3001, 3137, 3240, 3241 and 3480 on the new code and
3001, 3300 and 3480 on the old. Each gives the file's digest, custody and watch at that seed's place. Those runs are
not committed, and any of them can be made again. On the code at `a087df1`,
`./target/release/skein run --scenario scenarios/valley-watch.json --seed 3137 --team-watch true` prints the
`final_digest` that is the 137th of `cell.by_seed.new.decentralized.digest`, and with `--allocation central` the
137th of the central arm's.

### The cell

Valley Watch on the ideal channel, seeds 3001 to 3480, custody in the operator's picture, each seed paired with
itself ([`replication.json`](../perf/why-decentralized/replication.json), `cell`):

| Figure | Mean ± standard error | In standard errors | By the rule | The cell could have shown |
|---|---|---|---|---|
| The rise | +0.00322 ± 0.00035 | 9.3 | shown | 0.00097 |
| The lead before | −0.00295 ± 0.00040 | 7.3 | shown, and the controller's | 0.00113 |
| The lead's change | +0.00230 ± 0.00045 | 5.1 | shown above zero | 0.00125 |
| What remains | −0.00065 ± 0.00037 | 1.8 | not shown | 0.00103 |

Mean custody is 0.83797 for the team and 0.84092 for the controller on the old code, and 0.84118 and 0.84184 on the
code as it stands.

A lead before is shown, its change is shown above zero, and what remains is not a lead beyond two standard errors.
That is the first outcome: **the repair accounts for the lead, to within what this cell can show, on seeds the lead
was not found on.** What remains is not shown above zero, so nothing here says the team is ahead.

"Could have shown" is 2.8 of these seeds' own standard errors. The addendum's arithmetic before the run, worked from
the study's sixty seeds, had 0.0012 for what remains. The figure quoted from here on is the seeds' own, 0.0010.

### What this says, and what it does not

- **It does not say the lead is gone.** What remains is on the controller's side at 1.78 standard errors, with the
  team lower in 259 seeds of 480. Two standard errors either side of it run from −0.00139 to +0.00008. The cell
  could have shown a remaining lead of 0.00103, and the remainder read, 0.00065, is smaller than that. By a normal
  approximation, seeds like these would show a true remainder of the size read about two times in five. About 1,200
  seeds would be needed to show it at 2.8 standard errors.
- **It is the first outcome and not the second by a margin that is not wide.** No one seed moves it: with any one
  seed left out, what remains reads between 1.59 and 1.94 standard errors. With the two seeds left out where the
  team is furthest ahead, 3212 and 3195, it reads −0.00076 ± 0.00036, which is 2.10 and would be the second outcome,
  the repair accounting for part of the lead. No seed is dropped. This says how near the line is, and no more.
- By the means the change is 78 % of the lead before, and two standard errors either side of that share run from
  54 % to 101 %. No rule was set for a share and none is claimed. The rest is what remains, which is not shown
  either way.
- **The rise is not the change, because the controller's custody rose too.** The team's rose by 0.00322. The central
  arm's rose by 0.00092 ± 0.00032 on the same seeds, which is 2.9 standard errors, and the lead fell by the
  difference. The fourth reading had no arm with a controller shown to have moved in any setting. On these seeds, at
  this cell, the central arm is.
- **The lead was there, at the size first read.** The addendum read the cell again because a difference found on a
  set of seeds is on average larger there than anywhere else, and it expected a lead about half the size the
  documents first gave. On seeds nothing had read the lead before is −0.00295 ± 0.00040, where the study's sixty
  gave −0.0032 ± 0.0011. The expectation was wrong in that. The rise and the change read larger than expected too.
- **The two halves, as description.** On seeds 3001 to 3240 the lead before is −0.00249 ± 0.00050, its change
  +0.00198 ± 0.00066 and what remains −0.00051 ± 0.00051. On seeds 3241 to 3480 they are −0.00342 ± 0.00063,
  +0.00263 ± 0.00061 and −0.00080 ± 0.00052. Either half alone gives the first outcome.
- **What the team itself watches is description**, and the `shown` labels the file puts on it carry no outcome. The
  rise is +0.00125 ± 0.00037, the lead before −0.00100 ± 0.00043, its change +0.00132 ± 0.00049, and what remains
  +0.00032 ± 0.00041. By this measure the central arm did not move (−0.00007 ± 0.00035).
- It does not say the auction is as good as the exact assignment. The limits of the study stand: fifty drones to
  twelve vehicles, all present from the start.

### The two claims

- **The baseline.** What remains in the cell, read by the settings' rule on its 480 seeds, is −0.00065 ± 0.00037.
  Neither arm is shown ahead, where a lead of 0.00103 could have been. By what the team itself watches it is
  +0.00032 ± 0.00041, where 0.00115 could have been shown.
- **The station lost to 30 of the 50 drones**, for 240 s of a 720 s run, with custody taken over the whole run. On
  seeds 3001 to 3240 it is −0.00509 ± 0.00154, which is 3.3
  standard errors, with the team lower in 150 seeds of 240. **The controller is shown ahead**, by half a point of
  custody in the operator's picture: 0.72582 against the team's 0.72073. A lead of 0.00430 could have been shown. By
  what the team itself watches the two are not told apart there: +0.00135 ± 0.00102, where 0.00284 could have been
  shown. No one seed moves the claim, which reads between 3.16 and 3.58 standard errors with any one left out. Its
  halves differ in size: −0.00293 ± 0.00231 on the first 120 seeds and −0.00725 ± 0.00201 on the last 120.

"Not told apart at any", under Question 1 of the fourth reading, was true of sixty seeds. On these the two arms are
told apart at one setting, and it is the one the fourth reading's correction had as likely and not shown. Why the
controller holds more there is not measured here. On these seeds the code before the repair was not run there, so
this reading says nothing of what the repair did to that lead: the first outcome is the baseline's. On the study's
sixty seeds, where both codes ran there, the lead is not shown to have moved (+0.0023 ± 0.0038, in the table of
every setting above).

### The fourteen settings, as description

Seeds 3001 to 3240, on the code as it stands, decentralized less central. One row carries a claim. The rest are
description, the baseline's row among them, whose claim is the cell's.

| Setting | Custody in the picture | In standard errors | Could have shown | Watched by the team | Could have shown |
|---|---|---|---|---|---|
| Valley Watch on the ideal channel | −0.00051 ± 0.00051 | 0.99 | 0.00144 | +0.00045 ± 0.00057 | 0.00160 |
| Cut Off at 0 s | −0.00047 ± 0.00086 | 0.55 | 0.00240 | +0.00054 ± 0.00096 | 0.00268 |
| Cut Off at 60 s | −0.00103 ± 0.00089 | 1.15 | 0.00250 | +0.00085 ± 0.00100 | 0.00280 |
| Cut Off at 120 s | −0.00144 ± 0.00090 | 1.61 | 0.00251 | +0.00080 ± 0.00101 | 0.00284 |
| Cut Off at 240 s | −0.00183 ± 0.00102 | 1.79 | 0.00285 | +0.00087 ± 0.00102 | 0.00285 |
| Cut Off at 360 s | −0.00189 ± 0.00103 | 1.83 | 0.00289 | +0.00088 ± 0.00102 | 0.00284 |
| Valley Watch (contested) at 0 s | −0.00046 ± 0.00052 | 0.90 | 0.00144 | +0.00033 ± 0.00058 | 0.00161 |
| Valley Watch (contested) at 150 s | −0.00047 ± 0.00054 | 0.86 | 0.00152 | +0.00043 ± 0.00060 | 0.00167 |
| Valley Watch (contested) at 300 s | −0.00051 ± 0.00055 | 0.93 | 0.00153 | +0.00042 ± 0.00060 | 0.00168 |
| Valley Watch (contested) at 600 s | −0.00052 ± 0.00055 | 0.95 | 0.00153 | +0.00047 ± 0.00060 | 0.00167 |
| Valley Watch (contested) at 900 s | −0.00048 ± 0.00055 | 0.88 | 0.00153 | +0.00051 ± 0.00060 | 0.00167 |
| **The station lost to 30 of 50 (the claim)** | −0.00509 ± 0.00154 | 3.31 | 0.00430 | +0.00135 ± 0.00102 | 0.00284 |
| The station lost to 45 of 50 | −0.00744 ± 0.00318 | 2.34 | 0.00890 | +0.00079 ± 0.00095 | 0.00265 |
| The station lost to all 50 | +0.00058 ± 0.00034 | 1.72 | 0.00094 | +0.00077 ± 0.00099 | 0.00277 |

Cut Off at 0 s is also the station lost to none of the 50, and Cut Off at 240 s the station lost to 15.

- By custody thirteen of the fourteen are below zero. By what the team itself watches all fourteen are above zero,
  none beyond two standard errors. Both are counts of signs over one world and one set of seeds.
- **The station lost to 45 of the 50 is beyond two standard errors and carries no claim.** The file labels it
  `shown_ahead: the controller`, which is the settings' rule applied to it, and the tool prints the same words for
  it as for the claim. No claim was named there before the run. It is given as its figure, −0.00744 ± 0.00318, where
  0.00890 could have been shown, and it is counted with nothing. Its halves read −0.00929 ± 0.00450 and
  −0.00559 ± 0.00450.
- What the settings could have shown runs from 0.00094 to 0.00890. The addendum expected 0.0012 to 0.0083.

### The review's seeds

The `seen` block holds what the review of the fourth reading had run, made again: the cell on both codes at seeds
1001 to 1120, and the station lost to 30 of the 50 drones at seeds 1001 to 1060. It enters no figure above. It is
there so that the corrections of 2026-11-28 rest on a committed file, and they do:

| Figure | The correction | `seen` |
|---|---|---|
| The rise | +0.0021 ± 0.0006 | +0.00207 ± 0.00061 |
| The lead on the old code | −0.0016 ± 0.0007 | −0.00163 ± 0.00074 |
| Its change | +0.0014 ± 0.0008 | +0.00137 ± 0.00080 |
| The central arm's own change | +0.0007 ± 0.0006 | +0.00069 ± 0.00058 |
| The station lost to 30, the review's sixty | −0.0052 ± 0.0032 | −0.00520 ± 0.00316 |

What remains on the review's cell, which the correction did not give, is −0.00025 ± 0.00073. One figure of the
correction cannot be read from `seen` alone: what the team itself watches with the station lost to 30,
+0.0002 ± 0.0015, is over the review's sixty seeds and the study's sixty together. The review's sixty alone give
+0.00107 ± 0.00195.

### With the study's sixty, as description

The file's `described` block sets the study's sixty seeds beside this reading's. Those are the seeds the lead was
found on, so each figure is description and no test. On 540 seeds the rise is +0.00314 ± 0.00032, the lead before
−0.00298 ± 0.00038, its change +0.00238 ± 0.00042 and what remains −0.00060 ± 0.00035. With the station lost to 30
of the 50, 300 seeds give −0.00518 ± 0.00140. The review's seeds are in none of these.

### What follows

The README, About, the v0.3.2 study note, its release note and the roadmap say this, with each size and with what
could have been shown beside each figure that is not. The fourth reading's section keeps its words and its
corrections, and the sixty-seed study, its file and its charts stay as they are.

Nothing more is read under this addendum, and no seed is added to it. Two questions are left by it and are not
planned here. Whether a lead of 0.0007 remains on a perfect network would take about 1,200 seeds and an addendum of
its own. And what the controller's half point is made of, with the station lost to 30 of the 50 drones, is not
separated: the exact assignment, the absence of hysteresis and one fused picture are still one arm.
