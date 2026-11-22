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
   where a link is down.

## The sweep

Disruption is scripted, so its share of the run can be set.

| Family | What is disrupted | Steps |
|---|---|---|
| Cut Off | 15 of 50 drones cut from the team and the station, from 300 s, for d seconds of a 720 s run | d = 0, 60, 120 (the committed scene), 240, 360 |
| Valley Watch (contested) | the source of interference on for d seconds of a 1,200 s run, from 300 s | d = 0, 150, 300, 600 (the committed scene), 900 |

- Each point runs both arms on seeds 1 to 20, paired by seed. More seeds where the paired difference is within two
  standard errors of zero and the point matters to where the lines cross.
- Custody is the evaluator's, against the truth, by the M1 rule: the share of vehicle-ticks held. Both arms are judged
  by the same measure, and not by the station's picture, which the central arm would flatter.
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

## Not in this slice

M2d's identity work, relay tasks planned by the station, the airtime budget, a baseline with no coordination at all,
and mixed fleets. The M2 spec describes them; they wait.

## If it does not come out as hoped

If no regime is found where the decentralized team holds more, that is the finding. It is published with its chart,
the README's claim is reworded to what was measured, and the question becomes what the central arm's fallback buys.

## Addendum: the first result, and what is added because of it

Written after the two-arm sweep was read and before anything below was built or run.

**The first result.** The lines do not cross. The central arm holds more custody than the decentralized team at every
one of the ten steps, by 0.003 to 0.008 over the run (`docs/perf/why-decentralized/sweep.json`). By the section above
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
