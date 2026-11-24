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
| 5 | **Why, and against what.** Any drone says why it chose what it did, and the team is measured against a central controller | "Why?": built. The comparison: built (v0.3), and it did not favour the auction. A station that assigns custody holds slightly more in the operator's picture in every setting tried, and the team keeps watching when it loses the station ([README](../README.md#against-a-central-controller)) |

## Releases

| Release | What it adds | State |
|---|---|---|
| **v0.1 Public cut** | Everything built so far, with a guided tour of the five moments, an About panel and this documentation | Built; not yet published |
| **v0.2 Heal** | The station re-sends intent until every drone has it. A stranded team's drones climb to relay over terrain, the mesh heals, and the operator's pending order lands. A 34-seed gate on order delivery and a 100-seed gate on reconnection | Engine built ([release note](releases/m2c-heal.md)); the console's part built ([design note](specs/2026-11-21-heal-console.md)): the chevron, the relay's name, the order's receipt and the tour's last step. The alert queue's rows for a healed team and a receipt badge on the map wait |
| **v0.3 Why decentralized** | The same scenarios run under a central controller, in four arms that differ in what a drone does when no order reaches it, over 14 settings and 60 paired seeds, with charts of custody against disruption | Built ([release note](releases/v0.3-why-decentralized.md) · [study note](study/v03-why-decentralized.md) · [design note](specs/2026-11-22-why-decentralized.md)). The decentralized team holds more than the controller in no setting, and the arms with a controller are not told apart. The scenes are dense, 50 drones to 12 vehicles, so an auction has little to decide in them |
| **v0.3.1 Where an auction might matter: a scarce fleet** | The same four arms on fleets of about as many drones as vehicles, with the station lost to every drone for up to ten minutes. Defined in a [design note](specs/2026-11-23-scarce-fleet.md) before it is run | The study's tool, its pilot and a count of what each arm's drones do are built. **The study is not run.** The count and the review before the run found that under scarcity the arms differ first in how they cope with track identities, not in how they allocate: drones double up on one vehicle under two names, or hold two vehicles under one. The note's addendum has the figures. The study waits for the slice below and is defined again before its run |
| **v0.3.2 Identity under scarcity** | Two custodians of one vehicle under two names contend for it: claims carry the track's position, as the M2 spec designs (§5.2). A count against the truth of drones on a vehicle already held and of vehicles with no drone on them, read before the change and gated after it. Defined in a [design note](specs/2026-11-24-identity-under-scarcity.md) | In progress. The count is built and reviewed, and changes no decision: on Valley Watch at 50 drones the team has 4.55 episodes a run of two custodians on one vehicle for over 30 s, and the station's arm none ([readings](perf/identity/before.json)). The gate's eight rows and its seeds are fixed in the note's addendum. **The change to the auction is not built** |
| **v0.3.3 A task that changes** | Vehicles that enter and leave by the roads at the terrain's edge, drones that are lost, and exercise inputs that cut links, lose a drone or send a vehicle in. Then endurance and relief, and a record of what the team saw while cut off | Planned |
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
| v0.3 Why decentralized | A central controller as a comparison arm: the station assigns every custody slot each second by an exact assignment. Four arms, three families of disruption, 3,360 runs; a measure of what the team itself watches; three charts and the superseded readings kept | [release note](releases/v0.3-why-decentralized.md) · [study note](study/v03-why-decentralized.md) · [readings](perf/why-decentralized/sweep.json) |

## Known rough edges

- Each tour step reloads the page and simulates its scene again from the start of the run: three to
  nine seconds a step on the desktop it was built on, and longer on a slower machine. A saved
  snapshot per step would remove the wait.
- A lost track's row opens no card. A vehicle found again under a new track number is not linked to
  the lost one, whose row stays in the list.
- Under View as, tracks carry the drone's own ids (`D2·#28`), and nothing on screen says what the
  two numbers are.
- The 3D view shows little relief: the terrain reads as a nearly flat sheet.
- The exercise panel's Place 1 W and Place 10 W do not say what they place, a source of
  interference.
- The station calls a climbed drone the relay when it hears it directly. The drone's own rule
  also asks that it hear a teammate and a station heartbeat that names it, which the station
  does not read. When the two differ the card shows both, and reads as a contradiction: with a
  source of interference placed on Stranded, the chip says RELAY above a sentence that says the
  drone is not the relay by its own rule.
- The Orders panel counts an order as in progress only until it reaches the station. An order
  the station holds that no drone has received yet reads "received by 0 of 6" under a head
  that says 0 in progress.
- The headline count is orange whenever not every vehicle is held, at launch too, when nothing
  is wrong. It reads as a warning.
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

## Not planned for now

Multi-hop relay chains planned by the station, mixed airframes, and voice tasking. Each is designed
in the specs and waits until the releases above are out. Two that stood here have moved up, because
the scarce-fleet pilot showed they bind: resolving identity collisions between drones is v0.3.2, and
drone loss is part of v0.3.3.

## History

The detailed roadmap through M2b, with every decision made along the way, is kept in
[history/roadmap-through-m2b.md](history/roadmap-through-m2b.md). The plans each milestone was
built from are in [plans](plans/).
