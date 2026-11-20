# Skein

A command-and-control console for a team of 50 simulated drones that find moving vehicles, keep
track of them, and keep working when their radio network is jammed or cut. It runs entirely in the
browser, on a deterministic simulation over real terrain.

![Cut Off at T+06:00: fifteen drones are out of contact and ten of twelve vehicles are still held](docs/media/hero-cut-off.png)

**[Open the live demo](DEMO_URL)** · **[Take the three-minute tour](DEMO_URL/?tour=1)**

Everything on screen is simulated. Skein models sensing, tracking, communications, coordination
and human supervision. It has no weapons, targeting or damage models, and the vehicles it tracks
have no affiliation.

## What it shows

- **No central controller.** Each drone runs its own tracker and bids in an auction for which
  vehicle to watch, using only what it has sensed and the messages that actually reached it.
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
| 1 | [Held at a glance](DEMO_URL/?tour=1) | Fifty drones search five areas of Valley of Fire, Nevada, and hold custody of twelve moving vehicles. The count at the top is how many are held by a fresh track. |
| 2 | [Hand off before losing sight](DEMO_URL/?tour=2) | A drone that has held a vehicle for 45 s predicts it will lose sight of it in 12 s, and is outbid by one that had no claim on it. The old custodian keeps watching until the new one's report arrives, and the count of vehicles held never dips. Such transfers are rare by design: a drone that can follow its vehicle keeps it. |
| 3 | [Jammed](DEMO_URL/?tour=3) | A jammer switches on. Links degrade, drones report what their own radios measure, and the station draws the region it has evidence for. The Truth lens shows the source, which the operator's picture never receives. |
| 4 | [Cut off, still working](DEMO_URL/?tour=4) | Fifteen drones lose the network for two minutes. The console shows them as last heard and groups them. They carry on with the intent they hold and are heard again within a second of the link returning. |
| 5 | [Reach restored, and why](DEMO_URL/?tour=5) | A team working a shadowed valley is out of contact until the station raises a 90 m mast. Then select any drone to read why it is doing what it is doing. |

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

The design is in [docs/specs](docs/specs/). Each part has a study note that explains the idea, the
equations, the tuning and the limits: [sensing and tracking](docs/study/m1a-sense-and-track.md),
[search and custody](docs/study/m1b-search-and-custody.md), [the radio](docs/study/m2a-radio.md)
and [jamming](docs/study/m2b-jamming.md).

## Measured, not asserted

Every figure below comes from a file or a command in this repository.

| Claim | Result | Source |
|---|---|---|
| Vehicles stay held | 83.3 % mean custody on Valley Watch over 20 seeds, against a gate of 80 % | `skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80` · [custody.json](docs/perf/m2b/custody.json) |
| A vehicle crossing a ridge stays in view | on 100 of 100 seeds a custodian's sensor can see the vehicle at every tick from 300 m before the crest to 400 m past it; since the rule below, the same drone follows it over, with no change of custodian | `skein handoff --scenario scenarios/ridge-handoff.json --seeds 100` · [keep-station.json](docs/perf/m2a/keep-station.json) |
| Custody changes hands only when it must | following the vehicle cut custody transfers by 69.6 % (3,921 to 1,193 over 20 seeds) | [keep-station.json](docs/perf/m2a/keep-station.json) |
| A cut-off group is noticed, and noticed back | marked out of contact 4.9 s after the cut and heard 0.9 s after it ends, on 20 of 20 seeds | `skein check-contact --scenario scenarios/cut-off.json --seeds 20` · [check-contact.json](docs/perf/m2a/check-contact.json) |
| The mast restores a shadowed team | all six drones heard within 1.0 s of the raise, on 20 of 20 seeds | `skein check-mast --scenario scenarios/far-valleys.json --seeds 20` · [check-mast.json](docs/perf/m2a-ui/check-mast.json) |
| Jamming is found from the team's own measurements | first evidence 2.1 to 2.2 s after the source switches on; 172,296 raised reports, every one explained by the source, on 20 of 20 seeds | `skein check-interference --scenario scenarios/valley-watch-contested.json --seeds 20 --require-activation true` · [check-interference.json](docs/perf/m2b/check-interference.json) |
| Native and browser builds agree | identical state digests on every tick, 10 of 10 cases | `bash tools/parity/parity.sh` |
| The engine keeps up | 2.0 ms per tick in WebAssembly with a jammer on, against a budget of 3 ms | [M2b release note](docs/releases/m2b-jamming.md) |
| It is tested | 610 Rust tests, 1,376 web unit tests and 85 browser tests, with five multi-seed gates in CI | [ci.yml](.github/workflows/ci.yml) |

## Limits

- **It is a simulation of a documented model.** Replay, parity and the gates show the software is
  consistent with that model. Nothing here has been validated against real radios or field data.
- **Scale.** The scenarios run 50 drones. At 200 the engine takes 18.9 ms per tick natively, over
  its 3 ms budget.
- **Tracking.** Vehicles that pass close together can swap identities, and the filter is
  overconfident while a vehicle is turning.
- **Radio.** No fading, shadowing, medium access or capacity limits, and one diffraction edge.
- **Not built yet.** Drones climbing to relay around terrain, operator orders re-sent after a
  partition heals, and a measured comparison against a central controller.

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

Skein was built by one engineer directing AI coding agents: agents wrote the plans, the code and
the reviews, and a human made the decisions. The method, the numbers and what went wrong are in
[docs/how-it-was-built.md](docs/how-it-was-built.md).

## Credits and license

Terrain is USGS 3DEP elevation, roads are US Census TIGER/Line and imagery is USDA NAIP, all public
domain. The typeface is IBM Plex, under the SIL Open Font License.

Skein is licensed under either of the [MIT license](LICENSE-MIT) or the
[Apache License, Version 2.0](LICENSE-APACHE), at your option.
