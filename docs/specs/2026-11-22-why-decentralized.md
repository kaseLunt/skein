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
