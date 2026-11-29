# Skein

A command-and-control console for a team of 50 simulated drones that find moving vehicles, keep
track of them, and keep working when their radio network is jammed or cut. It runs entirely in the
browser, on a deterministic simulation over real terrain.

![The Skein console on the Cut Off scenario, seed 1, paused at T+06:00. A map of Valley of Fire with blue drone symbols and yellow vehicle symbols. The status strip reads 11/12 held, 1 untracked, and Mesh 35/50, 1 group out. A badge on the map reads 15 OUT, LAST 1:00, and the silent drones are ringed where they were last heard.](docs/media/hero-cut-off.png)

**[Open the live demo](https://kaselunt.github.io/skein/)** · **[Take the five-minute tour](https://kaselunt.github.io/skein/?tour=1)**

Everything on screen is simulated. Skein models sensing, tracking, communications, coordination
and human supervision. It has no weapons, targeting or damage models, and the vehicles it tracks
have no affiliation.

## What it shows

- **No central controller.** Each drone runs its own tracker and bids in an auction for which
  vehicle to watch, using only what it has sensed and the messages that actually reached it.
  [Measured against a station that assigns the work](#against-a-central-controller): on a
  perfect network the difference after a repair to the team is 0.07 points of custody on the
  station's side, which 480 seeds do not show where they could have shown 0.10. With the station
  lost to 30 of the 50 drones, the arm in which the station assigns holds half a point more in
  the operator's picture, and what the drones themselves watch is not shown to differ. The team
  keeps watching without the station.
- **The ground station knows only what it hears.** The operator's picture is built from received
  reports. When a drone falls silent, the console shows where and when it was last heard, and says
  so.
- **Three views of the same moment.** *Picture* is what the station knows. *Truth* is what is
  really happening, for whoever is judging the system. *View as* is what one drone knows.
- **Every drone can say why.** Select one to read its choice, the alternatives it weighed and the
  factors behind each.
- **Time is exact.** A run is a scenario, a seed and a log of operator inputs. Scrub to any moment
  and it is replayed bit for bit.

## Five things to look for

Each link opens the demo at that moment.

| | Moment | What happens |
|---|---|---|
| 1 | [Held at a glance](https://kaselunt.github.io/skein/?tour=1) | Fifty drones search five areas of Valley of Fire, Nevada, and hold custody of twelve moving vehicles. The count at the top is how many are held by a fresh track. |
| 2 | [Hand off before losing sight](https://kaselunt.github.io/skein/?tour=2) | A drone that has held a vehicle for 45 s predicts it will lose sight of it in 18 s, and is outbid by one that had no claim on it. The old custodian keeps watching until the new one's report arrives, and the count of vehicles held never dips. Such transfers are rare by design: a drone that can follow its vehicle keeps it. |
| 3 | [Jammed](https://kaselunt.github.io/skein/?tour=3) | A jammer switches on. Links degrade, drones report what their own radios measure, and the station draws the region it has evidence for. The Truth lens shows the source, which the operator's picture never receives. |
| 4 | [Cut off, still working](https://kaselunt.github.io/skein/?tour=4) | Fifteen drones lose the network for two minutes. The console shows them as last heard and groups them. They carry on with the intent they hold and are heard again within a second of the link returning. |
| 5 | [Cut off by terrain, back by itself](https://kaselunt.github.io/skein/?tour=5) | Six drones fly behind a ridge and the station loses all of them. An order goes out with nobody to hear it. One drone climbs, the station hears the team again through it, and the order's line counts up to received by all 6. The console marks the climbed drone and names it the relay, from what the station has heard. Back in touch, the team finds its three vehicles: 3/3 held. |

The cut and the heal of moment 4, a frame for each simulated second from T+04:50 to T+07:10:

![Cut Off, seed 1, in the operator's picture. Mesh 50/50 until the cut at T+05:00; five seconds later the count reads Mesh 35/50, 1 group out, a badge reads 15 OUT and the silent drones are ringed where they were last heard. At T+07:00 the cut ends, and a second later the count reads Mesh 50/50 and 12/12 held.](docs/media/cut-and-heal.gif)

Moment 5 where the tour leaves it, the relay selected:

![Stranded, seed 1, with its order, at T+01:28 in the operator's picture, drone D3 selected. The status strip reads 3/3 held and Mesh 6/6. On the map D3 is ringed, with a small chevron above the ring and the label RELAY · 400 M AGL, alone in the south; to the north the other drones stand round a watch area, and lines join them to three tracks, T001, T006 and T007. The Orders panel on the left holds one card: Watch area · Loop west · P1, AT STATION, sent T+00:27, received by all 6. D3's card on the right carries the chip RELAY. Its summary reads: Relay for its team since it climbed at T+00:32: the station's heartbeat names it, so it holds its place and takes no vehicle, and the team keeps its link through it. A muted line under it says what the station has: its last heartbeat reported the climb and the station hears it directly. Task reads relay · holding its place, and under WHY the card gives why it climbed and why it holds its place.](docs/media/climb-relay.png)

Moment 3 in the Truth lens, and a drone's reasons with their factors open:

![Step 3 of the tour, Valley Watch (contested), seed 1, at T+05:39 in the Truth lens. A grey mark east of the ground station is the source of interference and wide hatching covers its footprint; finer hatched cells, labelled Interference (measured), are where the station has drones' reports. Four drones are labelled JAMMED. The tour's card at the lower left explains the view.](docs/media/jammed-truth.png)

![Valley Watch, seed 5, at T+04:38 with drone D19 selected and Show factors open. Its card reads: Handing T017 over to D35 since T+04:38; it watches until D35 reports. Under WHY: Outbid by D35: line of sight predicted lost in 18 s. Below, each option it weighed with its score and the factors multiplied to give it, such as hold T017, claimed by D35 at 0.83, 0.72: weight 1.0 × visibility 0.73 × travel 0.95 × (1 + 0.05). Under "Claimed by another drone", hold T009, claimed by D32 at 0.93, scores 0.83: higher than its choice, and left because D32's bid is higher still.](docs/media/why-factors.png)

## How it works

```mermaid
flowchart LR
  subgraph rust [Rust workspace]
    model["skein-model<br/>geometry, messages, terrain,<br/>radio link budget"]
    autonomy["skein-autonomy<br/>tracking, fusion, search,<br/>custody auction"]
    engine["skein-engine<br/>world truth, sensing, radio channel,<br/>jamming, tick loop, evaluator"]
    cli["skein-cli<br/>runs, gates, benchmarks"]
    wasm["skein-wasm"]
  end
  autonomy --> model
  engine --> autonomy
  engine --> model
  cli --> engine
  wasm --> engine
  subgraph browser [Browser]
    worker["Web Worker<br/>steps the engine, keeps snapshots, seeks"]
    ui["React and three.js console<br/>map, lists, cards, alerts, timeline"]
  end
  wasm --> worker
  worker -- "frames: one typed array per layer" --> ui
  ui -- "inputs, seeks, queries" --> worker
```

- **Decision code cannot see the truth.** `skein-autonomy` depends only on `skein-model`; world
  truth lives in `skein-engine`. CI fails the build if that dependency rule breaks
  ([`tools/check_boundary.py`](tools/check_boundary.py)), so a drone's decision can only use its
  own detections, the messages delivered to it and the public map.
- **Deterministic to the bit.** The simulation uses only `+ − × ÷ sqrt` on `f64`, `libm` for
  everything else, counter-based randomness, and no hash maps, clocks or threads. CI compares the
  native and WebAssembly state digests on every tick of every scenario
  ([`tools/parity/parity.sh`](tools/parity/parity.sh)).
- **Tracking.** Constant-velocity Kalman filters, chi-square gating and optimal assignment on each
  drone; reports are fused with Covariance Intersection, which needs no assumption about how
  correlated two drones' estimates are.
- **Custody.** A decentralized auction. A bid forecasts the vehicle along the road graph and checks
  terrain line of sight 20 s ahead. A custodian that can follow its vehicle keeps it; one that
  predicts losing sight can be outbid first, and keeps watching until its successor reports.
- **Radio.** Free-space loss plus one knife-edge diffraction over the terrain profile (ITU-R P.525
  and P.526), link hysteresis and per-packet errors. Jamming is added noise at each receiver.
- **Console.** Screen-space symbols in MIL-STD-2525D frames, a label solver that never overlaps
  labels, an alert queue that follows ISA-18.2, an MGRS grid, and a snapshot every ten seconds so
  any seek is exact.

The architecture walkthrough is in [docs/architecture-walkthrough.md](docs/architecture-walkthrough.md), and the detailed design is in [docs/specs](docs/specs/). Each part has a study note that explains the idea, the
equations, the tuning and the limits: [sensing and tracking](docs/study/m1a-sense-and-track.md),
[search and custody](docs/study/m1b-search-and-custody.md), [the radio](docs/study/m2a-radio.md),
[jamming](docs/study/m2b-jamming.md), [the heal](docs/study/m2c-heal.md),
[the comparison with a central controller](docs/study/v03-why-decentralized.md) and
[names that differ from drone to drone](docs/study/v032-identity.md).

## Measured, not asserted

Every figure below comes from a file or a command in this repository.

| Claim | Result | Source |
|---|---|---|
| Vehicles stay held | 83.6 % mean custody on Valley Watch over 20 seeds, against a gate of 80 % | `skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80` · [custody.json](docs/perf/m2b/custody.json) |
| A vehicle crossing a ridge stays in view | on 100 of 100 seeds a custodian's sensor can see the vehicle at every tick from 300 m before the crest to 400 m past it; since the rule below, the same drone follows it over, with no change of custodian | `skein handoff --scenario scenarios/ridge-handoff.json --seeds 100` · [keep-station.json](docs/perf/m2a/keep-station.json) |
| Custody changes hands only when it must | following the vehicle cut custody transfers by 69.6 % (3,921 to 1,193 over 20 seeds) | [keep-station.json](docs/perf/m2a/keep-station.json) |
| A cut-off group is noticed, and noticed back | marked out of contact 4.9 s after the cut and heard 0.9 s after it ends, on 20 of 20 seeds | `skein check-contact --scenario scenarios/cut-off.json --seeds 20` · [check-contact.json](docs/perf/m2a/check-contact.json) |
| The mast restores a shadowed team | all six drones heard within 1.0 s of the raise, on 20 of 20 seeds | `skein check-mast --scenario scenarios/far-valleys.json --seeds 20` · [check-mast.json](docs/perf/m2a-ui/check-mast.json) |
| Jamming is found from the team's own measurements | first evidence 2.1 to 2.2 s after the source switches on; 176,886 raised reports, every one explained by the source, on 20 of 20 seeds | `skein check-interference --scenario scenarios/valley-watch-contested.json --seeds 20 --require-activation true` · [check-interference.json](docs/perf/m2c/check-interference.json) |
| A team cut off by terrain gets back in touch by itself | on 100 of 100 seeds of Stranded a drone climbs and the station hears the team again, in 19.1 s at the median and 23.3 s at the 90th percentile, and no seed is cut off again; with no climb, 0 of 100 are heard again | `skein check-reconnect --scenario scenarios/stranded.json --seeds 100 --inputs scenarios/inputs/stranded-order.json --max-median 20 --max-p90 26` · [check-reconnect.json](docs/perf/m2c/check-reconnect.json) · [with no help](docs/perf/m2c/check-reconnect-none.json) |
| An order given during a cut lands when it heals | on Cut Off every cut-off drone holds the order within 0.1 s of the heal, on 34 of 34 seeds; on Stranded, 4.0 s after the heal at the median and 6.6 s at the most | `skein check-intent --scenario scenarios/cut-off.json --inputs scenarios/inputs/cut-off-order.json --seeds 34 --max-p90 1` · [check-intent.json](docs/perf/m2c/check-intent.json) · [check-reconnect.json](docs/perf/m2c/check-reconnect.json) |
| Two custodians of one vehicle contend for it, whatever each calls it | on Valley Watch every one of 20 seeds had two custodians on one vehicle for over 30 s, 4.55 such episodes a seed; since a claim carries where its author holds the track none has one, and all eight rows of a gate written before the change hold, read once. Such doubles do not start less often, and with gaps under a round bridged they start more often (82.5 a seed to 88.0); they last about 6 ticks. With jamming on, about half of the long ones remained on a probe | `node tools/metrics/identity.mjs --gate docs/perf/identity/after.json` (no run: it pairs the two committed readings) · [gate.json](docs/perf/identity/gate.json) · [before](docs/perf/identity/before.json) · [after](docs/perf/identity/after.json) · [probe](docs/perf/identity/contested-probe.json) · [study note](docs/study/v032-identity.md) |
| The auction is measured against a controller | on a perfect network, on 480 seeds nothing had read and by a rule committed first, the station led by 0.30 points of custody (standard error 0.04) before a fault in the team was repaired, and the difference after is 0.07 (0.04) on the station's side, not shown where 0.10 could have been; with the station lost to 30 of the 50 drones the arm in which the station assigns holds 0.51 points more (0.15) on 240 seeds, and what the team itself watches is not shown to differ there; over the study's 60 paired seeds what a drone does when no order reaches it is not told apart | `node tools/metrics/lead-replication.mjs --verify` · `node --test tools/metrics/lead-replication.test.mjs` · [replication.json](docs/perf/why-decentralized/replication.json) · `node tools/metrics/why-decentralized.mjs --sample` · [sweep.json](docs/perf/why-decentralized/sweep.json) · [the reading before](docs/perf/why-decentralized/sweep-third.json) · [below](#against-a-central-controller) |
| Native and browser builds agree | identical state digests on every tick, 16 of 16 cases, each also resumed from a snapshot mid-run | `bash tools/parity/parity.sh` |
| The engine keeps up | 1.95 ms per tick in WebAssembly with a jammer on, against a budget of 3 ms: the best of five runs on 2026-11-28, with a claim read by position, on a desktop about 5 % busy. M2c's reading was 2.8 ms, on a busy desktop where the engine before it read 2.5 ms | [wasm-tick-merged.json](docs/perf/identity/wasm-tick-merged.json) · [M2c measurements](docs/perf/m2c/measurements.md) · [M2c's wasm-tick.json](docs/perf/m2c/wasm-tick.json) |
| It is tested | 919 Rust tests and 7 more that run only in release, 1,503 web unit tests and 96 browser tests. CI runs them with the parity check, seven multi-seed gates and Ridge Handoff's 100 seeds, a sampled check of the comparison study, the identity readings and the lead's reading on other seeds held to themselves with no run, and the tour's scenes searched again and its checkpoints built again | `cargo test --workspace` · `cd web && npm test` · [ci.yml](.github/workflows/ci.yml) |

## Against a central controller

Skein's team has no central controller. v0.3 built one and measured the team against it, with the
question put so that it could come out either way. It came out against the auction, by a third of
a point of custody that the study could not explain. v0.3.2 found a fault in the team, repaired
it, ran the whole study again, and then read the lead again on 480 seeds nothing had read, by a
rule committed before the tool that made the runs existed. On a perfect network the repair
accounts for the lead, to within what those seeds can show. On those seeds the code before the
repair was run at no other setting. With the station lost to 30 of the 50 drones the controller
is ahead on the code as it stands, by half a point in the operator's picture, and what the team
itself watches is not shown to differ there.

The controller is the ground station assigning every custody slot once a second, by an exact
assignment over its own picture, with the same scoring, sensors, radio and seeds as the auction.
Four arms were run on 14 settings, from a perfect network to the station cut off from all 50
drones, on 60 paired seeds each: 3,360 runs. The lead was then read again with two of them, the
decentralized arm and the central one: 8,760 more runs, 8,160 of them on seeds no file had named
and 600 on seeds a review had already run, which are kept apart
([replication.json](docs/perf/why-decentralized/replication.json)). On a perfect network both
the code before the repair and the code after it were run.

| Arm | When no order reaches a drone, it |
|---|---|
| Decentralized | runs the auction. There are no orders |
| Central | falls back to the auction |
| Central, each for itself | takes a vehicle its own sensor is watching, and tells nobody |
| Controller alone | keeps the task it was last given, then searches |

- **On a perfect network neither is shown to hold more custody.** On 480 seeds the team is under
  the controller by 0.07 points of custody in the operator's picture, with a standard error of
  0.04. That is within two standard errors, where a lead of 0.10 points could have been shown. It is
  not the same as no difference: the figure is on the controller's side at 1.8 standard errors,
  and a lead of its own size is smaller than those seeds could have shown.
- **With the station lost to 30 of the 50 drones, the controller holds more.** Thirty drones are
  cut off from the station for four minutes of a twelve-minute run, and custody is taken over the
  whole run. The arm with the controller holds 0.51 points more in the operator's picture, with a
  standard error of 0.15, on 240 seeds. It is the one setting besides the perfect network that
  was named for a claim before the run. What the team itself watches is not shown to differ
  there: 0.13 points the team's way, standard error 0.10, where 0.28 could have been shown. Why
  the controller holds more there is not measured. On those seeds the code before the repair was
  not run there. On the study's sixty it was, and the lead there is not shown to have moved: it
  fell by 0.23 points, with a standard error of 0.38. The other twelve settings were read on the
  same 240 seeds as description, with no claim named on them. Thirteen of the fourteen differences have the controller's sign, and by what the
  team itself watches all fourteen have the team's, none of them shown. The fourteen are one
  world on one set of seeds, and neither count is a finding. The widest is 0.74 points (standard
  error 0.32, where 0.89 could have been shown) with the station lost to 45 of the 50: beyond two
  standard errors, with no claim named on it before the run.
- **The repair accounts for the controller's lead on a perfect network, to within what 480 seeds
  can show.** As first measured the controller led in all 14 settings, by 0.32 points on a
  perfect network ([the reading before](docs/perf/why-decentralized/sweep-third.json)). The team
  had a fault in a form the controller did not: a claim named its vehicle by a track's identity,
  identities differ from drone to drone, and so two drones could hold one vehicle under two
  names for minutes without contending for it. On Valley Watch every one of 20 seeds had such a
  hold lasting over 30 s. A claim now carries where its author holds the track, each reader
  matches it to a track of its own by position, and no seed has one
  ([gate.json](docs/perf/identity/gate.json),
  [design note](docs/specs/2026-11-24-identity-under-scarcity.md)). That the lead would shrink was
  predicted before the fix was built. On the study's own sixty seeds it did, by a test too weak
  to settle it and on the seeds the lead had been found on
  ([the note's correction](docs/specs/2026-11-22-why-decentralized.md#what-this-says-and-what-it-does-not)).
  So the lead was read again on both codes, on 480 seeds that no tool, test or note had named, by
  a rule committed before the tool that made the runs was written
  ([the fifth addendum](docs/specs/2026-11-22-why-decentralized.md#fifth-addendum-the-cell-and-the-fourteen-settings-read-again-on-seeds-nothing-has-read)).
  Seed against seed, the controller led by 0.30 points before the repair (standard error 0.04),
  the lead fell by 0.23 (0.04), and what remains is 0.07 (0.04), which is not shown. The team's
  custody rose by 0.32 points (0.03). The lead fell by less than that because the controller's
  own custody rose too, by 0.09 (0.03): the repair changed how a claim is read by every drone
  and by the station, in every arm, and which part moved the central arm is not separated. The run was made
  once and read twice, the second time by a fresh agent that was not shown the first reading.
  Neither reading is a committed file. What anyone can check is the arithmetic, with
  `node tools/metrics/lead-replication.mjs --verify` and
  `node --test tools/metrics/lead-replication.test.mjs`
  ([the reading, read](docs/specs/2026-11-22-why-decentralized.md#the-fifth-reading-read)).
- **What a drone does when no order reaches it made no difference that was shown.** On the study's
  sixty seeds the three arms with a controller are within 0.0011 of each other at all eight cells
  the design named for the claim, each inside two standard errors, where differences of 0.0002 to
  0.0020 could have been shown.
- **The team keeps watching when it loses its station. The operator stops seeing.** With the
  station cut off from every drone for four minutes, the operator's picture holds 1.4 % of the
  vehicles, under every arm. What the decentralized team itself watches, by its drones' own tracks,
  is the same as with no cut on all 60 seeds: it takes no task from the station, so there is
  nothing to lose. The central arm's own watch is within error of what it is with no cut. Custody
  in the picture is back at 98 % in the first ten seconds after the link returns.

The chart is of the four-arm study on its sixty seeds, where no difference between the team and
the controller was beyond two standard errors at any step. The reading on other seeds, above,
has no chart.

![Custody against disruption under four arms, in three columns: Cut Off by how long 15 of 50 drones are cut, Valley Watch (contested) by how long the source of interference is on, and Cut Off's world by how many of the 50 drones lose the station. Top row: custody in the operator's picture. The four lines run together, the decentralized line a little under the three of the arms with a controller at some steps; in the third column all four fall together from 0.73 to 0.45 as more drones are cut off. Second row: decentralized minus central, at or just under zero and inside its band of two standard errors at every step. The three rows beneath, the differences among the arms with a controller, lie on zero or inside their bands, but for one point of the last row, which is description.](docs/perf/why-decentralized/sweep.svg)

Why so little separates the arms: these scenes fly 50 drones over 12 vehicles that are all present
from the start. A search divided by gossip goes on under every arm and keeps a vehicle in view
whether or not a custodian is named, so an auction has little left to decide. A scarcer fleet,
vehicles that arrive during a cut and drones that are lost are where it might matter. None of the
three is measured. The first two are next on the [roadmap](docs/roadmap.md).

In v0.3 the study changed three times under review, and each change is in the record. Two
adversarial reviews reproduced its numbers to the last digit, and each overturned something said
about them: a baseline check too small to see what it looked for, a sentence in the design that
misnamed the measure, and a comparison arm whose rule stopped the search and would have credited
the auction with a point of custody it had not earned. The fourth reading is the same study run
whole on arms that read a claim by position. The superseded readings are kept beside it
([first](docs/perf/why-decentralized/sweep-first.json),
[second](docs/perf/why-decentralized/sweep-second.json),
[third](docs/perf/why-decentralized/sweep-third.json)). The
[design note](docs/specs/2026-11-22-why-decentralized.md) has the rules, its five addenda, the
fourth reading setting by setting and the lead as it was read again on other seeds, the [study note](docs/study/v03-why-decentralized.md) the
method of the first three readings and the questions a reviewer would ask, and the
[release note](docs/releases/v0.3-why-decentralized.md) the limits. Two more charts
show [what the team itself watches](docs/perf/why-decentralized/watched.svg) and
[custody through a run with the station lost](docs/perf/why-decentralized/return.svg).

## Limits

- **It is a simulation of a documented model.** Replay, parity and the gates show the software is
  consistent with that model. Nothing here has been validated against real radios or field data.
- **Scale.** The scenarios run 50 drones. At 200 the engine takes 18.9 ms per tick natively, over
  its 3 ms budget.
- **Tracking.** Vehicles that pass close together can swap identities, and the filter is
  overconfident while a vehicle is turning.
- **Radio.** No fading, shadowing, medium access or capacity limits, and one diffraction edge.
- **Heal.** Orders are re-sent until every drone holds them, and a team cut off by terrain climbs
  to relay. Only the Stranded scenario turns the climb on. What the console says of a climb, of
  the relay and of who has received an order is what the ground station has heard, so it trails
  the drones: on the tour's run the drone climbs at 32.7 s and the picture marks it at 43.8 s
  ([check-reconnect.json](docs/perf/m2c/check-reconnect.json), seed 1;
  [design note](docs/specs/2026-11-21-heal-console.md)). At the fleet's default altitudes a
  climbing team is still cut off again in 39 of 100 seeds with the order
  ([check-reconnect-default-altitudes.json](docs/perf/m2c/check-reconnect-default-altitudes.json)).
  Without the order it was 31 at M2c, down from 89 before the hold
  ([release note](docs/releases/m2c-heal.md)).
- **A heard drone's card is its own.** While a drone is heard, its card reads the drone's own
  record, its reasons included. The map, the lists, the counts and a silent drone's card are built
  from what the ground station has received. Sending a drone's reasons over the radio is not built
  (`web/src/guide/aboutText.test.ts` holds this to the code's branch).
- **The comparison.** The controller was measured in dense scenes only: 50 drones to 12 vehicles,
  every vehicle present from the start, cuts of at most six minutes. Custody there is read from
  the station's picture, which favours a station that assigns. The radio model has no capacity
  limit, so the size of the controller's broadcast costs it nothing. The controller is a
  comparison arm of the engine and its tools; opening a scene under it in the app is not built.

The [roadmap](docs/roadmap.md) says what comes next.

## Run it

You need Rust (the version in [`rust-toolchain.toml`](rust-toolchain.toml)), `wasm-pack` and
Node 22.

```bash
cd web
npm ci
npm run wasm     # builds the engine to WebAssembly
npm run dev      # http://localhost:5190
```

Tests and gates:

```bash
cargo test --workspace
cargo run --release -p skein-cli -- check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80
cd web && npm test && npm run build && npm run smoke
```

## How it was built

Skein was architected and verified by one systems engineer directing AI coding agents under compiler-enforced invariants and independent cleanroom evaluation. The method, the numbers and what went wrong are in [docs/how-it-was-built.md](docs/how-it-was-built.md).

## Credits and license

Terrain is USGS 3DEP elevation, roads are US Census TIGER/Line and imagery is USDA NAIP, all public
domain. The typeface is IBM Plex, under the SIL Open Font License.

Skein is licensed under either of the [MIT license](LICENSE-MIT) or the
[Apache License, Version 2.0](LICENSE-APACHE), at your option.
