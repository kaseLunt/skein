# Roadmap

Skein is a command-and-control console over a decentralized drone team that keeps working while
its radio network is jammed and partitioned, and explains every decision.

A release has to show something a first-time visitor can see, and measure it. The five moments the
demo is built around:

| # | Moment | State |
|---|---|---|
| 1 | **Held at a glance.** A professional console on real terrain; a newcomer can say how many vehicles are held and where the team is working | Built |
| 2 | **Hand off before losing sight.** A custodian that predicts losing sight of its vehicle is outbid first and keeps watching until its successor reports, so the vehicle stays held. A custodian that can follow its vehicle keeps it, so such transfers are few | Built |
| 3 | **Jammed and cut off, still working.** Links fail, drones fall silent and age, and the cut-off drones carry on with the intent they hold | Built |
| 4 | **Relay and heal.** Reach is restored and a pending operator order lands | The station's mast: built. Drones climbing to relay, and the order landing: built (v0.2), and shown on the console as the tour's last step: the climbed drone marked, the relay named and the order's receipt counted, each from what the station has heard ([design note](specs/2026-11-21-heal-console.md)) |
| 5 | **Why, and against what.** Any drone says why it chose what it did, and the team is measured against a central controller | "Why?": built. The comparison: built (v0.3) and run again whole on arms that read a claim by position (v0.3.2). What it reads now is in the v0.3 row below. The team keeps watching when it loses the station ([README](../README.md#against-a-central-controller)) |

## Releases

| Release | What it adds | State |
|---|---|---|
| **v0.1 Public cut** | Everything built so far, with a guided tour of the five moments, an About panel and this documentation | Built; ready for GitHub Pages deploy (`DEPLOY_PAGES=true`) |
| **v0.2 Heal** | The station re-sends intent until every drone has it. A stranded team's drones climb to relay over terrain, the mesh heals, and the operator's pending order lands. A 34-seed gate on order delivery and a 100-seed gate on reconnection | Engine built ([release note](releases/m2c-heal.md)); the console's part built ([design note](specs/2026-11-21-heal-console.md)): the chevron, the relay's name, the order's receipt and the tour's last step. The alert queue's rows for a healed team and a receipt badge on the map wait |
| **v0.3 Why decentralized** | The same scenarios run under a central controller, in four arms that differ in what a drone does when no order reaches it, over 14 settings and 60 paired seeds, with charts of custody against disruption | Built ([release note](releases/v0.3-why-decentralized.md) · [study note](study/v03-why-decentralized.md) · [design note](specs/2026-11-22-why-decentralized.md)). As released, the controller held slightly more than the team in every setting. Run again whole in v0.3.2, after a fault in the team was repaired, the study's fourth reading has the team's custody higher (+0.0025 ± 0.0009 on the ideal channel) and shows that lead in none of the 14 settings on its sixty seeds. The team is ahead in none, and all 14 differences still have the controller's sign. On those seeds, whether the repair accounts for the lead was not settled ([fourth reading](perf/why-decentralized/sweep.json) · [third](perf/why-decentralized/sweep-third.json) · [the note's correction](specs/2026-11-22-why-decentralized.md#what-this-says-and-what-it-does-not)). The lead was then read again at the study's baseline, a perfect network, on 480 seeds nothing had read, by a rule committed before the tool that made the runs existed. It was there before the repair (0.0030 ± 0.0004), it fell by 0.0023 ± 0.0004, and what remains, 0.0007 ± 0.0004 on the controller's side, is not shown where 0.0010 could have been: on a perfect network the repair accounts for the lead, to within what those seeds can show. On those seeds the code before the repair was run at no other setting. With the station lost to 30 of the 50 drones the controller is shown ahead on the code as it stands, by 0.0051 ± 0.0015 on 240 seeds, and by what the team itself watches the two are not shown to differ there (+0.0013 ± 0.0010, where 0.0028 could have been shown) ([the reading](perf/why-decentralized/replication.json) · [as read](specs/2026-11-22-why-decentralized.md#the-fifth-reading-read)). The team is shown ahead of the controller in no setting, and on the study's sixty seeds the arms with a controller are not told apart. Not planned: the 1,200 seeds a remainder of that size would take, and arms that would say what the controller's half point is made of. The scenes are dense, 50 drones to 12 vehicles, so an auction has little to decide in them |
| **v0.3.1 Where an auction might matter: a scarce fleet** | The same four arms on fleets of about as many drones as vehicles, with the station lost to every drone for up to ten minutes. Defined in a [design note](specs/2026-11-23-scarce-fleet.md) before it is run | The study's tool, its pilot and a count of what each arm's drones do are built. **The study is not run.** The count and the review before the run found that under scarcity the arms differ first in how they cope with track identities, not in how they allocate: drones double up on one vehicle under two names, or hold two vehicles under one. The note's addendum has the figures. The slice it waited for, v0.3.2, is built. The pilot's seeds have been seen once on the changed arms: its `--check` was run on 2026-11-25 and printed the team's watch at each fleet size, and nothing was kept ([the note's line of 2026-11-28](specs/2026-11-23-scarce-fleet.md)). The tool now refuses its pilot and its count on this code, with `--check` and without. **Next:** a second addendum to the note says so and defines the family again, on a new pilot, before any run |
| **v0.3.2 Identity under scarcity** | Two custodians of one vehicle under two names contend for it: claims carry the track's position, as the M2 spec designs (§5.2). A count against the truth of drones on a vehicle already held and of vehicles with no drone on them, read before the change and gated after it. Defined in a [design note](specs/2026-11-24-identity-under-scarcity.md) | Built ([release note](releases/v0.3.2-identity.md) · [study note](study/v032-identity.md)). A claim carries where its author holds the track, and every reader takes it for one of its own tracks by position: a drone reading a teammate's claim or the station's order, and the station reading a heartbeat. The gate's eight rows passed, read once. On Valley Watch every one of 20 seeds had two custodians on one vehicle for over 30 s, 4.55 episodes a seed, and none has now, at 50, 16 and 12 drones ([gate](perf/identity/gate.json) · [before](perf/identity/before.json) · [after](perf/identity/after.json)). Duplicates do not start less often: as many by the episode, and more with gaps under a round bridged, 82.5 a seed to 88.0. They are short. With the jammers on, about half of the long ones remained on a probe ([probe](perf/identity/contested-probe.json)). Every run of every arm changed, so every committed reading was made again and the four-arm study was run again whole (the v0.3 row) |
| **v0.3.3 A task that changes** | Vehicles that enter and leave by the roads at the terrain's edge, drones that are lost, and exercise inputs that cut links, lose a drone or send a vehicle in. Then endurance and relief, and a record of what the team saw while cut off | Planned, after the scarce-fleet study is defined again |
| **v0.4 Command** | The operator draws intent, sets how much the team decides for itself, and answers the questions drones escalate | Planned |

## Built so far

| Milestone | Result | Notes |
|---|---|---|
| M0 Foundations | Real terrain, 50 drones and 12 vehicles from a Rust engine in the browser; native and WebAssembly runs agree to the bit | [release note](releases/m0.md) |
| M1 Custody | Search, detection, tracking and fusion; a custody auction; handoff before a ridge; the operator's picture against the truth | [release note](releases/m1.md) · [study note](study/m1-custody.md) |
| M1.5 Console | A full-bleed tactical map, lists, cards, an alert queue, orders, a legend, imagery and an MGRS grid | [release note](releases/m1-5d.md) · [study note](study/m1-5-c2-frame.md) |
| M2a Radio | A terrain-blocked radio mesh, partitions, silent drones shown as last heard, and a mast that restores a shadowed team | [engine](releases/m2a-radio-engine.md) · [console](releases/m2a-ui.md) · [study note](study/m2a-radio.md) |
| M2b Jamming | Interference that degrades links, drones that classify what their own radios measure, and a measured interference region | [release note](releases/m2b-jamming.md) · [study note](study/m2b-jamming.md) |
| M2c Heal, the engine | Orders re-sent until every drone holds them; a team cut off by terrain climbs, one drone hovers as its relay, and the station lets climbers down only while the team stays whole; the Stranded scenario and two more gates | [release note](releases/m2c-heal.md) · [study note](study/m2c-heal.md) · [design note](perf/m2c/stranded-design.md) · [boundary review](perf/m2c/boundary-review.md) |
| v0.3 Why decentralized | A central controller as a comparison arm: the station assigns every custody slot each second by an exact assignment. Four arms, three families of disruption, 3,360 runs; a measure of what the team itself watches; three charts and the superseded readings kept | [release note](releases/v0.3-why-decentralized.md) · [study note](study/v03-why-decentralized.md) · [its last reading](perf/why-decentralized/sweep-third.json) |
| v0.3.2 Identity under scarcity | A claim carries where its author holds the track, and every reader takes it for one of its own tracks by position, in every arm. A count of duplicate custody against the truth, committed before the change, and an eight-row gate read once after it. The four-arm study run again whole. The tour's scenes found by a committed search, and the README's pictures made by a suite that holds each to its alt text | [release note](releases/v0.3.2-identity.md) · [study note](study/v032-identity.md) · [design note](specs/2026-11-24-identity-under-scarcity.md) · [gate](perf/identity/gate.json) · [the study's fourth reading](perf/why-decentralized/sweep.json) |

## Known rough edges

- A lost track's row opens no card. A vehicle found again under a new track number is not linked to
  the lost one, whose row stays in the list.
- The station calls a climbed drone the relay when it hears it directly. The drone's own rule
  also asks that it hear a teammate and a station heartbeat that names it, which the station
  does not read. When the two differ the card shows both, and reads as a contradiction: with a
  source of interference placed on Stranded, the chip says RELAY above a sentence that says the
  drone is not the relay by its own rule.
- The Orders panel counts an order as in progress only until it reaches the station. An order
  the station holds that no drone has received yet reads "received by 0 of 6" under a head
  that says 0 in progress.
- A track that drops and is found again takes a new number, and nothing links the two. On
  Stranded's seed 1 the station's track numbers reach 13 for three vehicles in fifteen minutes
  (`skein export-run --scenario scenarios/stranded.json --seed 1 --inputs
  scenarios/inputs/stranded-order.json`).
- A heard drone's card reads that drone's live record for its task, its reasons and its own
  account of a climb. On that card the chip, the chevron, the line that begins "At the station",
  the radio section and the last report are the station's.
- In the committed summaries no drone's terrain-clearance guard acts (`clearance_interventions`
  is 0 in every scenario's summary under `docs/metrics`), so the log's guard line, which now comes from a
  heartbeat's flag, is exercised by tests alone.
- An order that changes nothing, applied on the same tick as one that does, reads the other's
  receipt: the log does not say which inputs made an intent version.
- The central controller runs in the engine and its tools only (`--allocation central`). No link
  opens a scene under it in the app, and a drone's card could not yet tell an order from a win:
  its record marks a slot the station gave it as won.
- The controller's round costs about 14 ms natively at 50 drones, once a second, and is in no
  budget. Under it, two drones ordered to swap vehicles can each wait the hand-over's 30 s for the
  other. A controller together with v0.2's climb is not designed.
- The gated capture and readability suites of earlier milestones (`CAPTURE=1`, `READABILITY=1`) pin
  moments of runs that no longer happen, since v0.3.2 made every run another run. Fifteen of their
  tests fail on the code as it stands: thirteen on moments or counts that moved, and two on panel
  rows that changed before v0.3.2. No committed file holds that count. The suites are not in CI's
  default run. Each test is to be found again by its premise, as the default suite's were.
- A drone on duty on a run-away estimate is shown linked to nothing. The picture links a custodian
  to the operator track within 100 m of where its heartbeat places the track it holds. When the
  drone's own estimate has coasted further than that from the picture's, the drone is linked to no
  track and no take is logged. On Valley Watch seed 1 one drone holds a slot so for 121 ticks, 193 m
  from the picture's track of the same name
  (`every_win_on_valley_watch_is_logged_within_a_heartbeat_period`, a release-only test).
- Two release-only tests that v0.3.2 found again hold less than they did. Cut Off's pinned seed 1's
  takes and transfers, and now asserts that the regains after the heal name no previous holder and
  that some takes and not all are transfers, so a link's move logged as a take would pass it. Valley
  Watch's exempts a win the station cannot place from being logged at all, and asserts that seed 1
  has one. How many such wins there are, 8 of 2,673 on seeds 1 to 20 by a probe that was not kept,
  is held by no test and given by no command
  ([study note](study/v032-identity.md), its limits).
- A tour step opens from a checkpoint of the engine's state (`web/tour/step-*.bin`). The page
  takes one by its scenario, seed, inputs and the engine's version string, and that string does not
  change when behaviour does: a file baked before a change would be taken, and the step would open
  on a state the engine no longer reaches. What holds it is CI, which builds all five again and
  compares them byte for byte (`node tools/tour/build-checkpoints.mjs --check`). The page cannot.
- The swarm gate still takes part of the label solver's record on its word. It works out again,
  from the frame, a place refused for a symbol, for a neighbour's outline or for crossing its own,
  and it holds the count of places to the solver's rule. A place refused for another label or its
  leader, for the stage's edge or for the furniture is excused with no check against the frame, and
  the outlines it reasons from are the record's own. At T+05:10 of the default run that is three of
  the fifty-six places of the one label that is not drawn.
- Links in documents rot unseen. A script of 2026-11-28, kept in no file, found 88 in documents
  that round did not touch: 73 in [history/roadmap-through-m2b.md](history/roadmap-through-m2b.md),
  whose relative links were not rewritten when it moved into `history/`, and fifteen in older
  release notes and reports, to plans that left `main` and to paths and a heading that are gone.
  No check in CI reads a document's links.
- A label keeps the place it had on the frame before, so which labels a paused frame shows can
  differ from one load to the next: a seek shows other frames on its way each time. At T+05:10 of
  Valley Watch seed 1 two loads of one build place the same labels differently, and at T+05:39 of
  the tour's step 3 the README's picture shows four drones labelled JAMMED where one capture of
  four showed three, the fourth's label having lost its place to a track's at the same rank. The
  picture's test holds the page to its alt text before it writes, so the picture is right. A
  test that counts labels on such a frame can fail once in a while, and a visitor can see either.
  Once, in a whole run of the browser suite, that frame of Valley Watch showed no track label at
  all for 20 s, which a remembered place does not explain. It has not happened again in over forty
  tries and its cause is not known; the test that met it now reports what the page held.

## Not planned for now

Multi-hop relay chains planned by the station, mixed airframes, and voice tasking. Each is designed
in the specs and waits until the releases above are out. Two that stood here have moved up, because
the scarce-fleet pilot showed they bind: resolving identity collisions between drones is v0.3.2, and
drone loss is part of v0.3.3.

## History

The detailed roadmap through M2b, with every decision made along the way, is kept in
[history/roadmap-through-m2b.md](history/roadmap-through-m2b.md). Earlier milestone implementation
plans are preserved on the `archive/build-history` branch.
