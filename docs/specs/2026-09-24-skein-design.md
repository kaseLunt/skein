# Skein — system design and milestones M0–M1

Status: draft for owner review · 2026-09-24

Skein is a browser-based command-and-control (C2) interface over a decentralized drone team
conducting a contested reconnaissance mission. The visitor is the operator: they state intent,
grant authority and answer escalations while a heterogeneous team keeps custody of moving
ground vehicles in mountainous desert terrain as radios, GPS and drones fail. A skein is a flock
of geese in flight and a length of interwoven thread; the project is about both the swarm and
the mesh that holds it together.

This document defines the shared architecture every milestone builds on and specifies M0
(foundations) and M1 (custody) in detail. Later milestones get their own short specs on top of
this one.

---

## 1. Purpose and audience

**Goal.** A flagship portfolio project that makes hiring staff at defense-tech and autonomy
companies want to interview the author. Its main objective is a professional defense C2
presentation, look, feel and UX at Lattice's bar: M1.5 builds the C2 frame, and M7 is the
Lattice-class polish pass and the application-ready release. Cinematic work (lighting, atmosphere,
airframe models) is an optional extra, only at the very end, and there is no trailer (owner
decisions, 2026-09-28 and 2026-09-29).

**Primary audience.** Engineers and hiring managers for mission-autonomy, C2, multi-agent
planning, and autonomy integration/test roles. The closest published role is Anduril's
Full-Stack Software Engineer, Mission Autonomy (Rust/Go/C++ backend, React/TypeScript
operator UI, "real-time backend data flows seamlessly into an operator's UI", multi-agent
autonomy, GenAI agents that let operators direct autonomous assets). Shield AI's Hivemind and
discrete-planning roles emphasize GPS-denied and contested operation, multi-agent task
allocation, attrition handling and simulation-based testing.

**How it is judged.**

| Stage | Reader | Time | What must work |
|---|---|---|---|
| Screen | Recruiter | ~30 s | Resume line with accurate keywords; a live URL |
| Evaluate | Hiring manager | 2–5 min | Live link, and optionally a 45 s video (owner decision, 2026-09-28); something visibly smart happens within a minute |
| Interview | Engineers | ~1 h | Depth: estimation, fusion, allocation, comms, determinism, verification, failure cases |

**Success.** In 10 seconds a reviewer sees a swarm doing something visibly intelligent in
contested conditions. In 2 minutes they understand that it is decentralized, measured and
honest. In an interview the author can go deep on every mechanism, including where it loses.

## 2. Product principles

1. **The visitor is the operator.** Autonomy owns *how*; the operator owns *what* and *why*.
   The operator sets intent, grants authority and answers escalations. The demo also works
   hands-off: a guided opening and autoplay serve viewers who never touch the controls.
2. **Mission command.** Operator commands travel over the same radio mesh as everything else.
   When the mesh partitions, commands wait as *pending* and drones continue executing the last
   intent they actually received. Decentralization exists because the commander cannot always
   reach the team, not because central planning is weak. Where central planning wins (healthy
   links), the product says so.
3. **Knowledge versus truth.** Every participant, including the operator's ground station,
   acts only on what it has received. The UI distinguishes the operator picture, a selected
   drone's local view and evaluator truth.
4. **Every increment is visible.** Each milestone ships a working demo, run locally; hosting starts
   with the application-ready release (M7, owner decision 2026-09-27). Each change
   alters what the demo shows or what its measurements say. Process and evidence stay
   proportionate to that.
5. **Honest, not hedged.** Claims in the README are backed by a test or benchmark in the
   repository. Model simplifications live in one "About the model" panel, not as caveats on
   every label. Losses and weaknesses are retained and shown.
6. **Readable at Lattice's bar.** Clarity is a requirement, not polish (§9). Skein meets that
   bar with its own identity; it does not copy Lattice's appearance, branding or names. A
   professional C2 presentation at Lattice's bar is the main goal (owner decision OD8,
   2026-09-28; M1.5 design §9).

### Content boundary

Skein models sensing, tracking, communications, coordination and human supervision. The
mission ends with information delivered to a human operator. There is no weapon, targeting-for-
engagement, effector or damage model. Ground vehicles have *unknown* affiliation. Operator tasks
are limited to sensing, movement, relay, priorities and permissions. Jammers are environmental and
adversary comms effects: Skein measures where comms are degraded, never estimates an emitter's
position, and does no counter-jamming (owner decision, 2026-09-28; M2 spec §6.6).

## 3. Milestones

Each milestone ships a working local demo with a one-page release note, plus a study note in
`docs/study/` that explains its mechanisms for the author's interview preparation. The
application-ready release, the one put in front of hiring managers, is the finished roadmap
(M7); earlier releases are working checkpoints. The release presentation (the public URL, the
README with its GIF and architecture diagram, the "About the model" panel) is built at M7, when the
system it describes is complete (owner decision, 2026-09-27). The font, IBM Plex, arrives with the
C2 frame in M1.5 (owner decision, 2026-09-29).

| # | Milestone | Headline visible result |
|---|---|---|
| M0 | Foundations (internal) | Engine skeleton, real terrain, native/WASM parity in CI, drones and vehicles rendered from the engine, performance baseline |
| M1 | Custody | Drones search, detect and hold moving vehicles; uncertainty ellipses; anticipatory handoff before ridges; operator picture vs truth |
| M1.5 | C2 Frame | A professional C2 console that M2 and M3 build their UI into: a full-bleed map on real terrain with the exercise boundary and context terrain, a list rail, a card inspector, an alerts queue, an orders log, a Layers panel that is also the legend, the classification banner and a `T+` clock, track trails, greyscale imagery (owner decisions, 2026-09-29). Spec: `docs/specs/2026-09-29-m1-5-c2-frame-design.md` |
| M2 | Contested | Autonomy resilience when the network breaks: RF mesh with terrain blocking and jamming; partitions; relays form, including a tethered relay mast over the ground station; tracks age; operator commands pend. Spec: `docs/specs/2026-09-28-m2-contested-design.md` |
| M3 | Command | Full operator layer: drawn intent, autonomy dial, escalations with "why?", guided 45 s opening, shareable sessions |
| M4 | Attrition | Heterogeneous unarmed fleet (§5.3 platform classes); drone loss, GPS-denied zones with navigation drift, scouts vs relays, energy and return, allocation repair |
| M5 | Evidence | Native Monte Carlo harness, credible baselines (central with fallback, independent), disruption sweep with crossover, fleet-mix comparison, replay verification, tamper demonstration |
| M6 | Voice | Plain-language tasking: LLM produces a typed task proposal, the operator confirms, autonomy executes |
| M7 | Polish and release | The Lattice-class polish pass (imagery tuning, motion, per-entity history, 3D) and the application-ready release (public URL, README, "About the model" panel, §1 reworded). No trailer (owner decision, 2026-09-28; controller ruling, 2026-09-29) |
| M8 | Optional | Wildfire scenario on the same engine; native server mode with multiple operators; Lattice-style entity/task export |
| M9 | Cinematic (optional) | Lighting, atmosphere, an airframe model per platform class, effects. Only at the very end, and never at the main objective's expense (owner decision, 2026-09-28) |

M0 and M1 are specified below. The rest are intent; each gets its own spec. M1.5's and M2's are
linked in their rows.

## 4. Architecture

### 4.1 Repository layout

```
skein/
├─ crates/
│  ├─ skein-model/      shared vocabulary: geometry, observations, messages, LocalView, Intents, Terrain (read-only), radio link budget (M2)
│  ├─ skein-autonomy/   drone and ground-station decision logic; depends ONLY on skein-model
│  ├─ skein-engine/     world truth, physics, sensing, channel, scheduler, evaluator
│  ├─ skein-wasm/       thin wasm-bindgen facade over skein-engine
│  └─ skein-cli/        native headless runs, digests, benchmarks (Monte Carlo from M5)
├─ web/                 Vite + React + TypeScript + React Three Fiber
│  └─ src/ transport/ worker/ scene/ cop/ ui/ state/
├─ scenarios/           scenario files and preprocessed terrain/road tiles
├─ tools/terrain/       elevation and road preprocessing (Python; not shipped)
└─ docs/                specs/, plans/, roadmap.md, release notes, study notes
```

### 4.2 Crate boundary as an information boundary

```
skein-model     ◀── skein-autonomy
     ▲                  ▲
     └──── skein-engine ┘   (engine drives autonomy; autonomy cannot name World)
```

`skein-autonomy` has no dependency on `skein-engine`, so decision code cannot reference world
state. A drone's decision function:

```rust
pub trait Autonomy {
    fn decide(&mut self, view: &LocalView<'_>, out: &mut Intents);
}
```

- `self` holds the agent's own memory: tracks, coverage map, claims, beliefs.
- `LocalView` exposes only: own kinematic state (from M4, the navigation *estimate*), the
  current tick, observations produced by its own sensor this tick, messages delivered to it
  this tick (from M2 each carries `(from, seq)`, a transport header), the public map (terrain and
  road graph), public mission data (areas, ground-station location) and its own type parameters,
  including, from M2c, its radio parameters. From M2c it also exposes its own radio observations:
  its measured noise-plus-interference level once a second, with measurement noise, and its radio's
  neighbor table, meaning every neighbor whose directed link to it was up while that neighbor
  transmitted, with received power and last-heard tick (M2 spec §6.4, §10).
- `Intents` carries motion targets, messages to send and a compact `DecisionRecord` for "why?".

The ground station implements the same pattern with its own `LocalView` (received messages and
operator inputs; from M2a its radio parameters and own antenna height; from M2c its own radio
observations) and produces the operator picture.

### 4.3 Runtime and data flow

```
UI thread (60 fps)                      Web Worker
┌─────────────────┐   OperatorInput    ┌────────────────────────┐
│ React + R3F     │ ─────────────────▶ │ Sim (skein-engine.wasm)│
│ interpolates    │                    │ fixed 10 Hz tick       │
│ between frames  │ ◀───────────────── │ writes Frame buffers   │
└─────────────────┘  Frame (typed      └────────────────────────┘
                     arrays, transfer)
```

- The engine is a deterministic state machine: `Sim::new(scenario, seed)`, `apply(input)`
  queues an operator input for the next tick, `step()` advances one tick, `frame()` writes
  render state into struct-of-arrays buffers.
- The worker owns the `Sim`, steps it at the playback rate, and posts at most 60 frames per
  second, each carrying the latest state (coalescing ticks at high playback rates). Events
  accumulate between posts.
- The UI never computes simulation state. It keeps the two most recently received frames,
  interpolates between them at display rate, and draws. Frames produced by a seek or a start are
  marked so the UI snaps instead of sliding.
- Frames are transferable `ArrayBuffer`s. No `SharedArrayBuffer`, so no cross-origin
  isolation headers are required.

**Frame layers.**

| Layer | Content | Source |
|---|---|---|
| Truth | Drone and vehicle true poses; from M2, true links, jammers and their true footprints | World state; shown only in the Truth lens |
| Operator picture | Ground-station tracks: state, covariance, age, ID; from M1.5, station track numbers and each track's last 60 s at 1 Hz (M1.5 notes §2); coverage staleness; from M2, the fleet from heartbeats (contact, activity, out-of-contact groups), station-known links and the measured interference region (M2 spec §9) | Ground-station autonomy output |
| Selected drone | Its tracks, coverage, claims, decision record | Fetched on demand through `query` |
| Events | Detections, track confirm/drop, claims, handoffs, operator inputs; from M1.5, each track event carries its station number; transition events for alerts (custody short and met, stale and fresh); and a dropped track's last measured position and likely duplicate (M1.5 notes §3) | Engine event stream |

**`SimTransport`** is the single seam between UI and simulation:

```ts
interface SimTransport {
  start(scenarioId: string, seed: bigint): Promise<SessionInfo>;
  send(input: OperatorInput): Promise<number>; // queued for the next tick and recorded; resolves to that tick, rejects if the engine refuses it
  inject(e: ExerciseInput): Promise<number>; // from M2: exercise control, not an operator capability; recorded like send (M2 spec §8)
  onFrame(cb: (frame: Frame) => void): Unsubscribe;
  onNotice(cb: (message: string) => void): Unsubscribe; // from M1d: a notice that is not fatal, and the session goes on (the worker's look-ahead stopped, say)
  query<K extends QueryKind>(kind: K, id: EntityId): Promise<QueryResult<K>>;
  seek(tick: number): Promise<void>;
  setRate(ticksPerSecond: number): void;
}
```

M1 implements `WorkerTransport`. M8's server mode is a second implementation; no UI change.

**Seek and replay.** The worker keeps an engine snapshot every 100 ticks (10 s of simulation).
Seeking restores the nearest earlier snapshot and re-simulates forward, which is exact because
the engine is deterministic. A session is fully described by scenario ID, seed, engine version
and the input log (operator and exercise inputs); that fits in a share URL (M3).

**Channels.** All inter-agent and agent–ground-station information travels as messages through
a `Channel`. M1 uses `IdealChannel`: every message is delivered to every node at the next tick.
M2 adds `RadioChannel` beside it (M2 spec §3–§4):
- free-space loss plus one dominant knife-edge on the public terrain;
- SINR per receiver, with barrage jammers;
- delivery within one tick to the sender's two-way component, plus direct one-way receptions;
- per-packet error on a Channel stream;
- one airtime budget per component.

Swapping the channel needs no autonomy change. M2's autonomy changes (anti-entropy, identity,
relays) exist because partitions happen.

## 5. Simulation core

### 5.1 Time and tick order

A fixed 10 Hz tick (dt = 0.1 s) on an integer `u64` tick counter. Slower subsystems run on tick
multiples (allocation rounds at 1 Hz; coverage gossip at 1 Hz; custodian track reports at
2 Hz; M2 adds the cadences in M2 spec §3.6). Every tick executes in this order:

1. Apply operator inputs scheduled for this tick; from M2, also exercise inputs and scripted
   contested events.
2. Advance the world: vehicles move along roads; drones integrate the last commanded motion.
3. Sensing: compute detections per drone (range, field of regard, terrain line of sight,
   detection probability, measurement noise) into that drone's observations.
4. Channel: deliver messages sent during the previous tick. From M2: refresh links, form
   components, admit and deliver the previous tick's messages, and produce radio observations
   (M2 spec §3.4).
5. Autonomy: every drone's `decide()` runs against the same frozen state.
6. Apply all intents together: set motion targets; enqueue messages.
7. Ground station: runs its autonomy (fusion) on what it received → operator picture.
8. Emit events and update evaluator metrics.

Steps 5–6 are two-phase, so no agent observes another agent's same-tick decision and results
do not depend on iteration order.

### 5.2 Frames and units

SI units. Simulation state uses a local east-north-up (ENU) frame in meters, anchored at the
terrain tile's south-west corner. Geodetic coordinates and grid references appear only in the
terrain pipeline and UI display.

### 5.3 Motion

Drones: 3D point mass with semi-implicit Euler integration. M1 has one drone type:

| Parameter | Default |
|---|---|
| Cruise / max speed | 15 / 20 m/s |
| Max horizontal acceleration | 5 m/s², a conservative figure for the class (about 27° of tilt) |
| Turning | No separate turn-rate limit: a multirotor accelerates in any direction, so a turn at speed is bounded by the acceleration (radius v²/a, 45 m at cruise) and reversing is a straight deceleration |
| Max climb / descent | 6 / 4 m/s |
| Operating altitude | 120–400 m above ground level (AGL) |
| Search altitude | 250 m AGL |
| Observation-point altitudes | 150, 250 or 350 m AGL (chosen by scoring, §6.5) |
| Minimum clearance | 60 m AGL (terrain-following guard) |

These are representative public figures for the multirotor class below, set at the owner's
direction in M1b from two Blue UAS-cleared aircraft: Skydio X10D (20 m/s maximum, 6 m/s climb,
4 m/s descent) and Parrot ANAFI USA (14.7 m/s maximum). M1 drones have unlimited endurance; energy
and return arrive in M4.

**Planned fleet: unarmed platform classes.** Real units field a mix of unarmed reconnaissance
and relay aircraft across DoD UAS Groups 1–3, and Skein's fleet grows into that mix: many cheap
Group 1 aircraft for close work, a few Group 1–2 fixed-wing and VTOL aircraft for search, and one
or two Group 2–3 aircraft for overwatch and relay, the scarcest tier because it needs launch and
recovery infrastructure. M1's single type is the multirotor row below. Figures are approximate
public figures; the M4 spec sets per-class defaults and fleet compositions per scenario
(scenario-overridable) and cites sources. Armed variants of these airframes are out of scope
(content boundary, §2).

| Class | DoD group | Public examples | What sets it apart in the model | Role in Skein | Arrives |
|---|---|---|---|---|---|
| Multirotor quadcopter | 1 | Skydio X10D class | Hovers and turns in place; under 1 h endurance; short radio range | Close custody and re-acquisition | M1 (endurance from M4) |
| Nano multirotor | 1 | Black Hornet class | Very small sensor and radio range; well under 1 h; low altitude | Short look close to the ground station or into terrain folds | M4 |
| Hand-launched fixed-wing | 1 | RQ-20 Puma, RQ-11 Raven class | Cannot hover: minimum airspeed and bank-limited turn radius, so it orbits instead of holding a point; hours of endurance | Wide-area search; standoff custody by orbiting | M4 |
| VTOL fixed-wing hybrid | 1–3 | Quantum-Systems Vector class (Group 1–2) up to V-BAT (Group 3) | Hovers or cruises fast, with a transition cost; hours (small) to over half a day (large) of endurance; launches and recovers anywhere | Search and custody at range; GPS-denied operation | M4 |
| Small unmanned helicopter | 2 | Ghost class | Hovers; heavier sensor with longer range; about an hour or more | Overwatch custody from farther away | M4 |
| Catapult-launched long-endurance fixed-wing | 2–3 | ScanEagle (Group 2); RQ-21 Blackjack, Aerosonde class (Group 3) | Half a day or more aloft; higher altitude; larger sensor and radio range; needs launch and recovery sites; few per team | High overwatch and communications relay | M4 |
| Tethered multirotor mast | 1–2 | Tethered-UAS class | Fixed above the ground station at 90 m (Elistair Orion HL), modeled as the station's antenna height, not a node (M2 spec §3.3); unlimited endurance; no mobility | Fixed radio relay extending the ground station's reach | M2 |

Modeling consequences, specified in M4: kinematic families (hovering point mass as today;
fixed-wing with minimum speed and turn radius, where custody positioning becomes orbit selection;
VTOL with both modes), energy and return per class, sensor field of regard and range per class,
radio range and relay capability per class (M2 link budget), launch and recovery constraints, and
platform-aware allocation (hover for close custody, endurance for search, altitude for relay).

Realism over the M1 envelope (owner decision): per-class operating altitudes replace M1's single
120–400 m AGL band where a class realistically flies higher (Group 2–3 overwatch aircraft at around
1–3 km), and the scenario area may grow beyond the ≈10 × 10 km tile (a larger tile, a coarser tile,
or several tiles) so that long-endurance aircraft do not see the whole area from one orbit. The M4
spec chooses the altitudes and area, and revisits the §8.2 terrain-tile and tick budgets that
depend on them.

Vehicles: follow the road graph at 5–20 m/s with per-segment speed variation, dwell stops and
hidden route choices at junctions drawn from counter-based randomness. Vehicle altitude is the
terrain height. Vehicles do not react to observation in M1.

### 5.4 Determinism rules

- Core math uses `f64` with only IEEE-exact `+ − × ÷ sqrt`. Trigonometric, `exp` and `ln` come
  from the pure-Rust `libm` crate. `f64::sin` and similar platform-backed methods and
  `mul_add` are forbidden in simulation crates.
- No `HashMap`/`HashSet` in simulation state; use `Vec` and `BTreeMap` with sorted IDs.
- No wall clock, threads, global mutable state or I/O in `skein-model`, `skein-autonomy` or
  `skein-engine`.
- Randomness is counter-based: each draw is a pure hash of
  `(seed, stream, entity, tick, index)`. Adding a draw in one subsystem never shifts another,
  and different policies (M5) face the same underlying world.
- From M2, `Stream::Channel` and `Stream::RadioMeasure` join the streams; every message carries
  `(from, seq)`; inboxes are ordered by `(sent_tick, from, seq)`; and graph searches (BFS, DFS) visit
  nodes in ascending id (M2 spec §11).
- Clippy `disallowed_methods` / `disallowed_types` enforce the forbidden APIs.
- `Sim::digest()` hashes the canonical serialized state with BLAKE3. CI compares native and
  WASM digest streams tick-by-tick over complete scenarios; any mismatch fails CI.

### 5.5 Scenarios

A scenario file declares: terrain tile, road graph, ground-station position, fleet (type,
count, launch area), vehicles (count, start roads, speed profiles), mission areas and
priorities, duration, and an optional scripted operator (guided opening and autoplay).
Parameters in §5.3 and §6 are scenario-overridable defaults.

From M2 a scenario may also declare:
- the channel and a `radio` section, a mast, jammers with on/off windows, and link cuts;
- fleet groups: each a count with its own launch area and policy, with ids in group order and
  groups named by 0-based index.

A scenario may also commit an input log whose entries carry either `input` or `exercise` (M2 spec
§3, §6.1, §8, §14).

### 5.6 Terrain and roads

- Elevation: USGS 3DEP 1/3 arc-second (≈10 m) DEM, public domain.
- Roads: US Census TIGER/Line, public domain.
- The pipeline (`tools/terrain`, Python with `rasterio` and `numpy`) crops a ≈10 × 10 km tile,
  reprojects to the local ENU frame, quantizes elevation to a 16-bit height map at 0.1 m
  resolution and builds the road graph snapped to the terrain.
- The engine and web app load the same tile file, so terrain queries and rendering agree.
- Terrain queries: bilinear height, surface normal, and line of sight. A ray is tested at its n − 1
  interior points i/n of the way along it (i = 1 … n − 1), where n is its horizontal length over
  half a cell, rounded up, and at least 1. It is blocked where such a point is at or below the
  bilinear height; its end points are not tested (owner ruling OD39, 2026-10-03).
- From M1.5, display-only context terrain and, from M1.5d, imagery sit beside the tile; the tile
  never names them, and the engine never reads them (M1.5 design §4.4).

**Tile selection (M0 task).** A desert mountain area on US public land (Mojave / Great Basin),
not an active military installation or real conflict region. Criteria: 300–900 m relief, at
least three valleys connected by roads, at least 40 km of roads, visible ridges separating
valleys. M0 shortlists candidates with rendered previews; the owner picks.

## 6. M1 autonomy

All algorithms live in `skein-autonomy`, written lean. V2's estimator and V1's CBBA are
reference material (§12), not copied code.

### 6.1 Sensing (engine)

An abstract gimbaled electro-optical sensor:

| Parameter | Default |
|---|---|
| Maximum slant range R | 1,500 m |
| Field of regard | Depression angle ≥ 10° below horizontal |
| Line of sight | Required; terrain ray test from the sensor to a point 2 m above the vehicle's ground position (§5.6; owner ruling OD39, 2026-10-03) |
| Detection probability | `Pd(r) = 0.95 · (1 − (r/R)²)` per tick |
| Position noise (per axis) | `σ(r) = 3 m + 0.01 · r` |

Detections carry a ground-plane position with covariance and no vehicle identity. M1 has no
false alarms.

### 6.2 Tracking (each drone)

- Four-state constant-velocity Kalman filter `[e, n, ve, vn]` per track with white-noise
  acceleration process noise tuned for road vehicles.
- Association: chi-square gating on Mahalanobis distance, then global nearest neighbor via an
  optimal assignment solver over the gated cost matrix.
- Track lifecycle: tentative → confirmed after 2 detections in 3 consecutive sensing
  opportunities → dropped after coasting without updates (default 15 s for drone-local
  tracks, 30 s at the ground station).
- NIS is computed online and reported in decision records. NEES uses truth and is computed only
  by the evaluator.

### 6.3 Fusion (swarm and ground station)

- Custodians broadcast track reports at 2 Hz: track ID, state, covariance, measurement time,
  source drone.
- Reports from other nodes are associated to local tracks by gated Mahalanobis distance and
  fused with Covariance Intersection (weight chosen to minimize the fused covariance trace).
- Track identity converges deterministically: when two tracks merge, the lower originating
  `(drone_id, local_seq)` identity wins.
- The ground station runs the same association and fusion code on received reports. Its output
  is the operator picture. Each operator track carries its age since the last contributing
  measurement.
- From M2: a report whose measurement is more than 2 s old is dropped (defence in depth), and a
  collided identity yields to its originator (M2 spec §5.4).

### 6.4 Search

- Each drone keeps a coverage grid (100 m cells) of the last tick each cell was observed.
- Coverage is shared at 1 Hz as `(cell, tick)` pairs; merge takes the maximum. The merge is
  idempotent and order-independent, so duplicates and delays are harmless. From M2 each drone also
  sends a rotating anti-entropy slice of 1/60 of its grid a second, so partitions heal (M2 spec
  §4.3).
- A searching drone selects a target cell by `staleness × area priority ÷ travel cost`, with a
  penalty for cells near teammates' announced search targets. It re-selects on arrival or when
  a significantly better cell appears.

### 6.5 Custody allocation

- **Tasks.** Each confirmed track yields custody slots: one slot by default, two for
  high-priority tracks. Search is the fallback activity for drones without a slot.
- **Scoring.** A drone's bid for a slot combines track priority, predicted visibility (below),
  travel cost and a small bonus for continuity with its current task.
- **Protocol.** Consensus-based auction (CBBA with bundle length 1): each drone bids on its
  best slot where its bid exceeds the best known winning bid; drones gossip their winning-bid
  tables; for each slot the highest bid wins, ties broken by lowest drone ID; outbid drones
  release and rebid.
- **Leases.** A winning claim expires unless its holder refreshes it (default lease 5 s,
  refreshed every allocation round). This keeps the protocol live when claims stop arriving
  (partitions in M2, losses in M4).
- **Hysteresis.** A bid displaces the current holder only when it exceeds the holder's bid by a
  margin (default 10%). This prevents oscillation after convergence.
- **Positioning.** A custodian samples candidate observation points on rings around the
  track's predicted position at the three observation-point altitudes (§5.3) and flies to the
  best-scoring point (line of sight, range, travel), re-evaluating at 1 Hz. The candidates also
  include keeping station: the drone's offset from the predicted path's start point (the track
  snapped to its road, §6.6), carried to the path's mid-horizon point, at no travel cost, so a
  custodian moves with its vehicle (OD17a).
- **From M2.**
  - Claims carry the claimed track's position and resolve by gated association (M2 spec §5.2).
  - Relay tasks join the auction, with a `Relay` activity. The station's chain planner generates
    them, with standing plans and triggered one-at-a-time release.
  - Stranded drones climb, lowest value first.
  - Bridges get a continuity bonus (M2 spec §7).

### 6.6 Anticipatory handoff

The predicted path snaps the track to its nearest road segment and propagates it along the
public road graph at the track's estimated speed, continuing straight-most through junctions.
(The Kalman filter itself stays unconstrained; road-following is used only for this forecast.)
Predicted visibility is the fraction of points sampled every 2 s along that path over the next
20 s that have line of sight from the bidder's candidate observation point. As a
vehicle approaches a ridge, the current custodian's score falls and a drone positioned beyond
the ridge outbids it before line of sight is lost. A custodian that can follow its vehicle over
the ridge, holding its offset from the predicted path's start point (§6.5), keeps it: handoff
happens when it must (OD17a; Ridge Handoff still gates custody in view). Handoff is
make-before-break: the previous custodian keeps the slot until the new custodian reports a
confirmed contributing detection.

### 6.7 Decision records

Every `decide()` writes a `DecisionRecord`: current activity, the top three alternatives with
score breakdowns (priority, visibility, travel, continuity, penalties), the claims it knows
about, the most recent reason for change (for example "outbid by D07", "line of sight
predicted lost in 14 s", "lease expired"), and current NIS for held tracks. From M2 records gain
the relay option and the reasons `RelayWon`, `Climbed` and `Bridge` (M2 spec §7.1).

### 6.8 Evaluator (engine only)

Computed from truth and ground-station state; unreachable from `skein-autonomy`.

| Metric | Definition |
|---|---|
| Custody fraction | Per vehicle, the fraction of ticks 1 … T (every tick of the run, on the state at the end of the tick) on which the vehicle is *held*. On each tick a track and a vehicle form a *gated pair* when both of these hold. First, the track's newest contributing measurement is at most 5 s old: t − `meas_tick` ≤ 50 ticks. Second, the vehicle's true ground position is inside the track's 3σ gate: d² ≤ 9, where d² is the squared Mahalanobis distance of that position from the track's estimated position over the track's 2 × 2 position covariance; a covariance that is not positive definite forms no pair. The *custody association* is a one-to-one assignment over the gated pairs (global nearest neighbor, §6.10). Among all sets of gated pairs in which each track and each vehicle appears at most once, it is the set with the most pairs, and among those the least total d². When several sets tie on both, it is the first of them in this order: compare two sets vehicle by vehicle in increasing id, and at the first vehicle they treat differently, the set that pairs that vehicle comes first, and if both pair it, the set whose track for it has the lower identity `(origin, seq)`. Each tick is assigned afresh. A vehicle is held when the custody association pairs it with a track, its *holding track*. The run's figure is the mean of the per-vehicle fractions (owner decision at the M1b plan review, 2026-09-25). Reported beside it, under the same association, are the other candidate rules, each in place of the 5 s age condition: none (the 3σ gate alone); age at most 10 s; and a position standard deviation along the covariance's largest axis of at most 25 m, or of at most 50 m. The same one-to-one rule, its tie order included, applied to every track–vehicle pair whose track has a positive-definite 2 × 2 position covariance and whose vehicle is the true vehicle nearest the track's estimated position (horizontal distance, ties to the lower vehicle id, as for duplicate custody, M2 spec §13), with no age or gate condition, is the *full association*. NEES and position error use it. One of its pairs is *fresh* when the track's newest contributing measurement is at most 5 s old (t − `meas_tick` ≤ 50 ticks), and *stale* otherwise (owner ruling OD39, 2026-10-03) |
| Time to first detection | Per vehicle, from its first entry into a mission area (the first tick its true position lies inside an area; with no areas, tick 1) to the first tick on which some drone's sensor detects it (§5.1, step 3), and 0 when the detection came first. The first detection's time from the scenario start is reported per vehicle too. A run reports how many vehicles entered and how many of those were detected, with the mean and maximum time over the detected (owner ruling OD39, 2026-10-03) |
| Track breaks, identity changes, ID swaps | Per vehicle, from the custody association above. A *track break* is a tick on which the vehicle is unheld after a held tick. An *identity change* is a held tick whose holding track's identity `(origin, seq)` differs from the identity that last held the vehicle on any earlier tick; the first held tick has no identity to change from. Identities are compared as `(origin, seq)`, so a station rename of the holding track is an identity change. An *ID swap* is an identity change to an identity whose most recently held vehicle is a different one. An identity's most recently held vehicle is remembered while the identity stays in the operator picture, and forgotten at the end of the first tick it is absent. A *crowded* swap is one on a tick when another vehicle's true position is less than 100 m from this vehicle's. Each count is reported per vehicle and summed over the vehicles (owner ruling OD39, 2026-10-03) |
| NEES | Sampled on the ticks divisible by 50 (every 5 s): one sample for each vehicle that the full association (Custody fraction, above) pairs with an operator track, against that track. With x̂ and P the track's estimate and 4 × 4 covariance over `[e, n, ve, vn]` at the end of the tick, and x the vehicle's true position and ground velocity, the sample is ε = (x̂ − x)ᵀ P⁻¹ (x̂ − x), with 4 degrees of freedom. The position sample ε_pos is the same over position alone, with P's 2 × 2 position block (2 degrees of freedom). A sample whose covariance is not positive definite, or whose ε or ε_pos is not finite, is skipped, and the skipped samples are counted per class. A sample is *steady* when the vehicle's true ground velocity v (zero while dwelling) has changed by at most 0.05 m/s from tick to tick over the last 100 ticks (10 s): ‖v(k) − v(k − 1)‖ ≤ 0.05 m/s for k = t − 99 … t. No vehicle is steady before tick 101. Every other sample is *maneuvering*. Per class, the mean of the n samples is reported against two-sided 95 % chi-square bounds for the mean of n independent values with d degrees of freedom each: [q(0.025, dn) / n, q(0.975, dn) / n]. The quantile is q(p, k) = k · (1 − 2/(9k) + z_p · √(2/(9k)))³ (Wilson–Hilferty), with z_0.975 = −z_0.025 = 1.959963984540054 (owner ruling OD39, 2026-10-03) |
| Operator-picture error / age | *Position error:* on every tick, for each pair of the full association (above), the horizontal distance between the track's estimated position and the vehicle's true position. It is reported over all pairs, over the fresh pairs and over the stale pairs. *Age:* on every tick, for every operator track, t − `meas_tick` in seconds. Each summary gives the sample count, mean, maximum (the mean and maximum none when there are no samples) and counts in fixed bins, a value going to the first bin whose edge exceeds it: error 5, 10, 20, 50, 100, 200 m and the rest; age 1, 2, 5, 10, 20, 30 s and the rest. Each position-error summary adds the p95, the nearest rank over its bins: the upper edge of the first bin at which the bins' running count reaches ⌈0.95 n⌉ of the n samples, and none when that bin is the last or there are no samples. Picture age (M2 spec §13) adds the p95 (owner ruling OD39, 2026-10-03) |
| Message load | Messages and bytes per node per second |
| Identity and communication (M2) | Duplicate-custody episodes over 30 s (an identity metric, moved into the evaluator; defined in M2 spec §13), intent delivery, time to reconnect, picture age, and the other communication metrics of M2 spec §13 |

### 6.9 M1 simplifications (published in "About the model")

Ideal channel; no false alarms; perfect own navigation; abstract sensor without imagery;
vehicles do not react to observation; unlimited endurance; one drone type. From M2 the ideal
channel gives way to the radio channel, whose simplifications M2 spec §3.6 lists.

### 6.10 Known stronger alternatives and upgrade triggers

| Piece | M1 choice | Stronger option | Upgrade when |
|---|---|---|---|
| Motion model | Constant-velocity Kalman | IMM (constant velocity, coordinated turn, stopped) | NEES shows overconfidence at junctions and stops |
| Association | Global nearest neighbor | JPDA or multiple-hypothesis tracking | ID swaps when vehicles cross or travel in convoy |
| Fusion | Covariance Intersection | Channel filters (tree networks only) | Not planned; CI suits arbitrary meshes |
| Allocation | CBBA-style auction | Central optimal assignment (Hungarian) | Not a replacement; becomes the M5 central baseline and upper bound |
| Search | Staleness map | Road-aware probability map | Reacquisition after lost tracks is slow |
| Propagation (M2) | Single knife-edge + free space + earth bulge | P.526 delta-Bullington, or Deygout over three edges | Partitions hinge on multi-ridge paths, and `bench-links` allows the cost (M2 spec §3.6) |
| Relay placement (M2) | Minimum-relay widest-path BFS on a coarse corridor lattice | Burdakov et al.'s full planner; λ2 connectivity control | Chains over 3 relays, or several stranded groups at once (M2 spec §3.6) |

Each upgrade retains its predecessor for comparison.

## 7. M1 operator view

### 7.1 Screen

The exercise name comes from the terrain tile selected in M0.

```
┌──────────────────────────────────────────────────────────────────┐
│ SKEIN ▸ Exercise: <tile name>    00:12:40   ▮▮ 4×   ● 11/12 held │
├──────────────────────────────────────────────┬───────────────────┤
│                                              │ D12 · CUSTODY T-07│
│   tactical map on real terrain               │ 180 m AGL         │
│   drones with height stalks                  │ ─ Why? ────────── │
│   track ellipses fading with age             │ ▸ hold T-07  0.82 │
│   custody links drone → track                │   search C4  0.41 │
│   search coverage by age: M2                 │   hold T-03  0.38 │
│                                              │ outbid D07 @12:31 │
│ [Operator picture | Truth | View as D12]     │ LOS loss in 14 s  │
├──────────────────────────────────────────────┴───────────────────┤
│ ◀ ▶ ──●──────── timeline with event ticks ──────────  next ▸     │
└──────────────────────────────────────────────────────────────────┘
```

This is M1's screen. From M1.5 the screen is the C2 frame (M1.5 design §3): the classification
banner at both edges, the status strip, a tool rail, one full-bleed canvas under the docked panels,
and the timeline band. The panels are the list slot, open on Tracks, with Drones and Areas beside
it (M1.5 design §4.8), and the inspector, whose card takes the list slot below 1500 px wide, with a
back control to the list.

### 7.2 World rendering

- Chunked terrain mesh from the shared tile; hillshade and contour lines in the terrain shader;
  roads and mission areas draped on the surface.
- Two camera modes on one renderer: the **tactical map** (default operating view, top-down or
  tilted up to 30°) and **3D perspective** (one keypress; for terrain and line-of-sight
  reasoning and the establishing shot), with a smooth transition.
- Symbols follow MIL-STD-2525 / APP-6 frame logic: affiliation by frame shape, state by fill
  pattern and modifiers. Own drones use the friendly air frame; vehicles use the unknown ground
  frame; the ground station uses the friendly installation frame. Glyphs are hand-built.
- From M1.5 a frame's stroke keeps its 2525 meaning: solid is present, dashed is planned or
  proposed. No symbol is dashed: drones, tracks and Truth ghosts use the slot maps of M1.5 design
  §4.5. Only previews and pending order geometry are dashed: the watch area being drawn, and one the
  ground station has not applied yet.
- Symbols are drawn to MIL-STD-2525D: the friend-air arch open at its base, the installation block,
  the unknown quatrefoil; each carries its SIDC. A lost track is a hollow red square at its last
  measured position; a stale track's trail since its last measurement is dotted (2525D's
  dead-reckoning trailer).
- Drones show a height stalk to the ground and an altitude figure. Selected drones show their
  sensor footprint on the terrain.
- Operator tracks draw 2σ ellipses on the ground with a velocity leader. Age shows in two levels at
  constant hue (OD22): fresh under 10 s, stale from it at 48 % of the fresh luminance, with
  `STALE 0:12` and the attention mark; the ground station drops a track at 30 s. From M2 a silent
  drone keeps its friendly hue at a darker tone (×0.78 in linear light) with `LAST 0:42`; drones are
  never removed.
- From M1.5 (design §4.6): each operator track draws its last 60 s as a 1.5 px trail in its age
  ink, fading with age and broken at a merge; View as draws none. The selected drone's footprint is
  a smoothed outline in the selection's white over a faint fill, inside a solid range ring;
  coverage takes no hue.
- Custody links connect custodians to tracks; during make-before-break both links show.
- From M1.5 (design §4.4): the exercise boundary is a solid 2 px `--muted` line with 400 m corner
  ticks, labeled `EXERCISE AREA · 10.24 KM` over its north-west corner, at the lowest label
  priority, below a dimmed ghost's. The map draws it in paint order, so its 2 px never thin; 3D
  depth-tests it. Beyond it lies display-only context terrain: a 30.72 km square of 40 m heights at
  half luminance, with no contours, roads or labels, loaded after the first frame. The map never
  shows past it.
- From M1.5d (design §4.4): two basemaps. Relief, the hillshade and contours, is the default; Imagery
  is USDA NAIP 2022 as luminance only, its fixed stretch drawn inside Relief's range so every symbol
  keeps its contrast, contours off by default; `B` switches. An MGRS grid (1 km, 100 m when close) is
  optional on the map, off by default. Neither reaches the engine.
- From M2 (M2 spec §9):
  - Drone symbols: silent drones take the darker tone above, with a `LAST 0:42` label and a
    no-contact modifier, and handover is the north-west role modifier (M1.5 design §4.5). A degraded
    modifier marks deaf or jammed drones, and relay and climbed modifiers mark helpers.
  - Custody links are drawn only while the drone is heard.
  - Out-of-contact group outlines, the hatched "Interference (measured)" outline and the Comms layer
    (on `C`) join the map.

### 7.3 Lenses

- **Operator picture** (default): what the ground station has. From M2 the selected drone's
  footprint and panel, which come from the drone's own record, show there only while the station
  hears that drone (M2 spec §9, §10).
- **Truth**: hollow ghost markers at true vehicle positions and an error line from each
  associated track; visibly styled as the evaluator's view. From M2 it adds true links, the jammer
  ghost and its true footprint at 250 m AGL.
- **View as Dnn**: the scene re-renders from one drone's knowledge: its tracks, its coverage
  grid and the claims it knows; from M2c, also its own neighbor table.
- From M1.5 the lens switch and the lens tag are one lens bar at the visible stage's top left,
  `[Picture | Truth | View as D6] VIEW AS D6 · LOCAL KNOWLEDGE` (M1.5 design §4.3, F11); the lens
  frames stay around the visible stage.
- The lenses drive the lists and the card as they drive the map (M1.5 design §5, F37). Truth adds
  the evaluator's column and the vehicles not in the picture; View as lists the drone's own tracks
  by its own names, never a station number. The alert queue, its count and the red toast stay the
  operator's in every lens, so no alarm is hidden by the view; under View as they name tracks by
  identity, and no station number shows (M1.5c).

### 7.4 Selection and inspection

- Drone: activity, altitude, current slot, "Why?" (top three options with score bars and the
  last reason for change). From M2 a selected drone that is not heard shows its footprint at the
  station's position for it and a panel frozen at its last heartbeat (M2 spec §9).
- Track: contributing drones, covariance, age, NIS history, custody history.
- Focus and context: selection highlights related entities and dims the rest to ~40%.
- From M1.5 (design §4.7–§4.8): the Tracks, Drones and Areas lists, searchable by station number
  or identity, where a row selects and flies to its entity in at most 400 ms. The selection's card
  runs from a plain summary through a facts grid (grid reference, altitude above ground and sea
  level, range and grid bearing from the ground station, last report) to its sections and an action
  bar. A drone's WHY puts its choice first and its math under Show factors. An operator track is
  named by its station number, `T039`; its fused identity is only its Origin fact.

### 7.5 Timeline and controls

Play/pause, rates 1×–16×, scrubbing via seek, event ticks (detections, handoffs, drops), and
"next event". M1 operator inputs: draw a priority watch area; set a track to high priority
(two custody slots). Both pass through the ground station as recorded `OperatorInput`s.

From M1.5 (design §4.3, F9, F12, F45):
- Every moment the view shows is mission-elapsed time, `T+05:10`. The status strip and the timeline
  show one clock, in Plex Mono.
- A time chip says `AT HEAD`, `REPLAY · head T+07:40` (a click returns to the head, which the slider
  marks) or, once the playhead and the simulated head both reach the run's end, `RUN COMPLETE`. The
  clock, the chip and the head mark read one sample, so they never disagree. From M1.5d nothing shows
  the run playing at its end: the play control shows Play and is off, Space does nothing, the rate
  chip shows paused, and Set high priority is off as Watch area is, each saying why (owner decision
  OD43).
- One notice line under the slider holds one text at a time: the jump notice or the branch notice.
  The strip's hover tip takes the same line in turn.
- Other operator feedback is a neutral notice at the top center of the visible stage, stepped clear
  of the stage furniture.
- The cursor readout gives the ground under the pointer as MGRS to 10 m, truncated, or as latitude
  and longitude after a click, with its elevation above mean sea level:
  `11S QA 2231 3450 · 612 m MSL`, the datum the drone card names too. A tile with no UTM frame reads
  its own meters, `E 1270 m N 645 m`. From M1.5d a grid reference typed into a list's search offers a
  Go to that centers its square, or frames a square of 1 km or more, and marks nothing on the map.
- `[`, `]` and a mark on the strip jump to an event: playback pauses, the event's track (or
  drone) is selected, and the drones it names are labelled and pulse once (M1.5 design §5, F34).
- Three lanes above the slider: Tracks, Custody, Orders. Below 720 px tall they fold into one strip
  (M1.5 design §4.3).
- The Orders panel shows each input's chips, `SENT` → `AT STATION`, `REFUSED`, `ENDED` (M1.5 design
  §4.10). From M1.5d, while paused, an input the station has not yet applied says it applies on play,
  on its card and on the priority button (owner decision OD43).

From M2:
- Intent reaches the drones by anti-entropy (M2 spec §4.2).
- An order card's chips go on from `AT STATION` to `RECEIVED 31/50` → `DONE`, with a hover listing
  the drones not yet confirmed (M2 spec §4.2).
- Exercise inputs (M2 spec §8) mark the timeline. The exercise-control panel opens on `X` and is not
  an operator control.

### 7.6 Status strip

Mission clock, fleet status by activity, custody summary ("11/12 held"), message rate. From M2,
`Mesh N/M · k groups out`.

From M1.5 the HUD is the status strip, under the classification banner (M1.5 design §4.3). It
holds:
- the wordmark and the exercise;
- the mission clock with its play state, rate and time chip;
- the custody figure;
- the fleet and the message rate.

M1.5c adds the alerts bell; M2 and M3 fill their reserved slots. When the strip lacks room its parts
give way in one order (M1.5 design §3.2): the exercise name first, then the message rate, then M2a's
Mesh readout, and below the name's floor the name leaves for the wordmark's tooltip; the bell, `T+`
and the date-time group never drop. From M1.5d the Keys button stands at the tool rail's foot at
every width (owner decision OD42). From M1.5d Space plays and pauses on a focused list row or event
mark too, which select or jump with Enter or a click (owner decision OD44); text fields keep Space
for typing, and a native control the keyboard reached keeps it as its press (M1.5 design §5). A
held Space toggles once. The keys list is a modal dialog: while it is open, only `?` and Esc act. `KEY_PLAN`
(`web/src/ui/keys.ts`) reserves `C` and `X` for M2 and `A` and `D` for M3 (M1.5 design §5).

## 8. Quality

### 8.1 Tests

| Layer | Examples |
|---|---|
| Algorithm unit | Kalman against analytic solutions; assignment against brute force on small matrices; line of sight against dense sampling; Covariance Intersection consistency |
| Property (proptest) | Auction converges to a conflict-free assignment within bounded rounds on random static cases; no reassignment after convergence under hysteresis. From M2, heal convergence and relay non-oscillation (M2 spec §13) |
| Behavior scenario | Ridge Handoff: the held vehicle stays in some custodian's view from 300 m before the crest to 400 m past it in ≥ 95 % of 100 seeds, as defined in §13 (how many seeds hand custody over, and a tall-ridge diagnostic, are reported, not gated; owner ruling OD39, 2026-10-03). Crossing: ID swaps counted and reported. Valley Watch: custody fraction ≥ the threshold set from the first baseline. From M2: Far Valleys, Cut Off, Stranded, the five-beat headline test and the measured-region test (M2 spec §13–§14) |
| Determinism | Same seed twice → identical digest stream; native vs WASM digest streams identical (CI gate). From M1.5c, the display events are restore-invariant: a run restored at a snapshot emits the events a straight run does (`display_events_regenerate_identically_after_a_restore`) |
| Metrics summary | Per-scenario summary JSON committed; PRs show behavioral diffs |
| Web unit (vitest) | Frame decoding, transport, label placement, lens state. From M1.5, font coverage: each committed IBM Plex file's character table against the characters the view shows. From M1.5c, the slot maps of every symbol (`slotMaps.test.ts`), each symbol's frame against its SIDC (`symbolGeometry.test.ts`), and the alert count against ISA-18.2's lines (`alertCount.test.ts`, its 20-seed run opt-in under `ALERTS=1`). From M1.5d, the imagery header test (`budgets.test.ts`: one gray component, its size, its checksums) |
| Web smoke (Playwright) | App loads, simulation runs, selection and lenses work, no console errors; screenshots captured. From M1.5, the classification banner at both edges, never covered, and every label inside the visible stage, clear of the stage furniture. From M1.5d, the focus audit (`@heavy`: content that leaves under the focus never drops it to the page); the swarm gate (at the five-second test's two ticks every area with three or more drones inside is named at the fit, and every area label reads its Areas list row's figure, on every animation frame, playing, after a seek, under View as and while an area pends) |
| Readability (Playwright, opt-in) | `READABILITY=1`: the reference scenes, and from M1.5d the Imagery scenes and the MIL-STD-1472H block (reported; one pair gated, the attention words on a label's pill at 6:1) |
| Accessibility | axe contrast checks on the running app |

Byte-exact comparisons are limited to native/WASM parity and replay. Everything else asserts
behavior.

### 8.2 Performance budgets

Lattice publishes no interface performance budgets. Its public claims are sub-second latency from
sensor data to command and control, operator views on desktops and mobile phones, and edge
hardware at the tactical edge. Skein's budgets follow those claims and the standard web
responsiveness thresholds (RAIL: respond within 100 ms, 16.7 ms frames; Core Web Vitals "good":
interaction to next paint ≤ 200 ms, largest contentful paint ≤ 2.5 s, layout shift ≤ 0.1).
Sources: [Anduril C2](https://www.anduril.com/command-and-control/),
[Lattice SDK](https://www.anduril.com/lattice/lattice-sdk),
[Lattice for public safety](https://www.anduril.com/news/anduril-s-lattice-a-trusted-dual-use-commercial-and-military-platform-for-public-safety-security),
[Voyager Gateway 1](https://www.anduril.com/news/anduril-introduces-voyager-gateway-1-rugged-edge-compute-for-the-dismounted-operator),
[Menace edge software](https://defensescoop.com/2025/05/07/anduril-palantir-partnership-menace-edge-software/),
[RAIL](https://web.dev/articles/rail), [Core Web Vitals](https://web.dev/articles/vitals).

Reference hardware: the owner's desktop; a mid-to-high-end 2026 laptop, the machine a hiring manager
or an engineer is likely to use (owner decision OD35, 2026-10-02); a current mid-range phone. Laptop
and phone rows are measured from M1c on. The budgets are unchanged, and the laptop's rows are
reported, never gated (OD5; M1.5 design §7).

| Budget | Target |
|---|---|
| Engine tick, Valley Watch (50 drones, 12 vehicles), WASM | ≤ 3 ms (16× playback under half a core). From M2, measured on Valley Watch (contested) with the jammer on (M2 spec §12) |
| Render frame time, p95, desktop and laptop | ≤ 16.7 ms |
| Interaction response (select, lens switch, scrub, command), desktop and laptop | Visible response ≤ 100 ms; interaction to next paint ≤ 200 ms |
| Engine state to screen, 1× playback | First visible change ≤ 100 ms (Lattice's "sub-second" end to end, with room for the simulated network). The frame is shown whole one tick later by design, because the view interpolates between the two latest frames (§4.3); that figure is reported (owner decision, 2026-09-28) |
| Time to interactive, desktop and laptop | ≤ 3 s |
| Largest contentful paint; cumulative layout shift | ≤ 2.5 s; ≤ 0.1 |
| Phone | Best-effort: the picture renders and the guided opening plays. Measured and reported, never gated. No design choice is made for the phone's sake: it gets reduced fidelity through device-sized settings (resolution, look-ahead window), never a smaller system (owner decision, 2026-09-27). Full operator interaction targets desktop and laptop |
| WASM size, gzipped | ≤ 1.5 MB |
| Terrain tile | ≤ 5 MB |
| Seek to any simulated tick | ≤ 500 ms, with a visible preview ≤ 100 ms. Seeking beyond the simulated horizon is bounded by simulation speed and shows its progress; the time for the look-ahead to cover the run is measured and reported per machine (owner decision, 2026-09-28) |
| Layout at a laptop's size (from M1.5) | Gated by smoke checks at emulated 1366 × 768 and 1366 × 630 viewports, a 1366 × 768 screen less its taskbar and browser chrome, with a capture of each (M1.5 design §3.2). The laptop's performance is reported only if the owner runs the probe (owner decision OD5) |
| Fonts; context terrain (from M1.5) | ≤ 250 KB of IBM Plex files committed (111,888 B at M1.5a); ≤ 1.2 MB of context heights (1,179,648 B), loaded after the first frame (M1.5 design §7; `web/src/budgets.test.ts`) |
| Render frame time in Imagery, p95, desktop (from M1.5d) | ≤ 16.7 ms at 16×, as in Relief. Met at M1.5d: 0.9 ms uncapped, and no frame dropped at the display's 60 Hz (`docs/perf/m1-5/d-desktop-uncapped.json`, `d-desktop.json`) |
| Long animation frames, desktop (from M1.5d) | None over 50 ms during 16× playback, in Relief and in Imagery. Met at M1.5d: none in either, in both probe runs (`d-measurements.md`) |
| Imagery (from M1.5d) | ≤ 1.6 MB, fetched only on a switch to Imagery. Met at M1.5d: 1,473,124 B, none fetched at load (`budgets.test.ts`; the probe's `load.transferredBytes.imagery` 0) |
| Default cold load (from M1.5d) | ≤ 5 MB transferred, the worker's fetches included. Met at M1.5d: 3,689,342 B (`d-desktop.json`) |
| Scale probe (headless, 200 and 500 drones) | Reported, not gated |

### 8.3 CI

One GitHub Actions workflow: Rust format, clippy (with determinism lints), tests, WASM build and
parity check; web lint, typecheck, unit tests, build and Playwright smoke. Pull requests get a
Vercel preview. Production deploys only after the owner approves the first public release.

### 8.4 Evidence policy

No per-increment receipts, contracts or evidence ladders. Evidence is tests in CI, committed
metrics summaries, and one release note per milestone with a metrics table and a clip. README
claims cite a test or benchmark.

## 9. Readability rules

1. Color is reserved for meaning. Dark desaturated base map; relief through light, not hue.
   Blue friendly, yellow unknown, amber/red only for attention. Track age in two levels at constant
   hue (OD22). Imagery is luminance only; the banner's green is a marking, not a state; controls use
   the neutral `--control`.
2. Symbols are screen-space: constant pixel size, dark halo for contrast over any terrain.
   Altitude is a stalk and a number, never perspective shrinkage.
3. The tactical map is the default operating view; 3D perspective is one keypress away.
4. Labels never overlap: collision-aware placement prioritized selected > high priority > alerts >
   others; low priority hides first; displaced labels get leader lines. Tested: zero overlaps in
   reference scenes. From M1.5d an area's label may stand by points along its own outline (each
   side's middle, then its quarter points) as well as its vertex mean, just inside first, else just
   outside, never in a neighbor (a place is refused where the box's center or a corner lies inside
   another area that does not also hold the label's own point), a far place with a leader that meets
   the outline across; area labels rank by the drones inside, then P1 above P2, between searching
   drones and held tracks and drones (owner decision OD42). Each area's label reads its name, its
   priority and the drones inside, `Highway corridor · P2 · 44` (a pending area's `· pending ·` in
   place of its priority): the Areas list's figure from the same count, changing at the text
   figures' rate (rule 7), but for a new list of areas (below), and on the same frame as the list's
   row. Where the lens shows the list no count the label shows none; under View as both count the
   viewed drone alone (owner decision OD43). A landing is read at once only when the figures were
   last read a quiet second or more before, else at the next figure tick, so a dragged timeline
   changes them at most once a second; after a paused seek they can show the previous reading for up
   to a second while the track labels' names show the landed tick. Under View as they show none only
   after a switch, until the first figure tick after the viewed drone's answer (but for an area new
   to the lens, below); within the lens a frame without the answer reads nothing, so the figures
   last read stand, never zeros, and a drag changes them at most once a second there too. Under View
   as a new list of areas keeps each area's figure as last read, an area that left with the viewed
   drone's answer and came back included, and an area new to the lens (the drone's own watch area
   when its answer first lands) is given its own figure at once, kept until the figure tick; in the
   operator's lenses a new list (an area drawn or applied) reads every figure at once, off the
   figure clock.
5. Detail follows zoom: aggregated badges ("6 searching") when zoomed out, individuals zoomed in.
6. Focus and context: selection highlights related entities and dims others to ~40%.
7. One type family, IBM Plex: Sans, with Mono for identifiers, clocks and coordinates; tabular
   figures; ≥12 px; WCAG AA contrast. Text uses only characters the Plex files draw, and symbols
   such as ▶, ▲ and ✓ are icons, not text. Changing values update at a limited rate so they do not
   jitter: text figures once a second, the clock four times a second; the views that move geometry
   or keep labels clear refresh twice a second. A name is not a figure: the first frame that shows a
   seek's landing names every track by the landed tick's station number, while its figures wait for
   their tick.
8. Motion means something: entities move because they move; the only other animation is a brief
   pulse on a state change, an alert, or what an event jump reveals (the drones it names, the alert
   row or order card it opens), and an operator-requested camera move, or one that brings a new
   selection into sight, of at most 400 ms: the fly and the switch between the map and 3D either
   way (`moveMs`, held by value in `flight.test.ts`).
9. Video-safe: lines ≥ 1.5 px, no hairlines.

Validation: automated contrast, overlap and symbol-size checks, from M1.5 the slot maps for every
symbol, and from M2 a check that no two drone states share a stroke or modifier; the five-second
test at each milestone (from one screenshot, a newcomer can say how many vehicles are held, which
one is in trouble and, from M1.5, where the swarm is working, and from M2 which drones are out of
contact); the `readability-auditor` agent (§11).

## 10. Dependencies

| Area | Package | Purpose |
|---|---|---|
| Rust core | `libm` | Deterministic transcendental functions |
| | `serde`, `serde_json` | Scenario files |
| | `postcard` | Compact snapshots |
| | `blake3` | State digests |
| Rust WASM | `wasm-bindgen`, `js-sys` | Browser facade |
| Rust dev | `proptest`, `criterion` | Property tests, benchmarks |
| Build tool | `wasm-pack` | WASM builds for the browser and for the Node-based parity check |
| Web | `react`, `react-dom`, `three`, `@react-three/fiber`, `@react-three/drei`, `zustand` | UI and rendering |
| Web dev | `vite`, `typescript`, `vitest`, `@playwright/test`, `@axe-core/playwright`, `eslint` | Build and test |
| Terrain tool | Python, `rasterio`, `numpy` | Tile preparation; not shipped |

Data: USGS 3DEP elevation, US Census TIGER/Line roads and USDA NAIP 2022 imagery (public domain;
the imagery from M1.5d, display only). Type: IBM Plex Sans and
Plex Mono, self-hosted font files under the SIL Open Font License, no package (owner decision OD11,
2026-09-29; M1.5 design §4.2). Adding a dependency beyond this list requires owner approval.

## 11. Development workflow

- **Loop.** Per milestone: short spec → implementation plan → small pull requests to `main`,
  each passing CI and each changing something testable → local preview → release note and
  study note. The hosted preview starts at M7.
- **Status.** `docs/roadmap.md`, one screen: milestone table and current focus.
- **Project instructions.** A lean `CLAUDE.md` (under 60 lines) carrying the content boundary,
  determinism rules, crate boundary, readability rules and evidence policy.
- **Review agents** (in `.claude/agents/`, started fresh for each review):
  - `cold-visitor`: receives only a URL and "you are a hiring manager at a defense-tech autonomy
    company". Drives the app through browser automation tools without repository access.
    Reports its 5-second and 3-minute conclusions and every point of confusion.
  - `readability-auditor`: captures fixed viewports and zoom levels and reports pass/fail with
    screenshots for each rule in §9.
  - `autonomy-reviewer`: adversarial review of tracking, fusion and allocation changes: leaks
    past `LocalView`, determinism violations, consistency math, correctness against the
    literature. Runs the tests.
- **Cross-model review.** Codex review for changes to the determinism core and estimation math.

## 12. Reuse from earlier work

Algorithms and lessons are re-implemented; code is not copied wholesale. All sources are the
owner's own repositories.

| Source | Informs |
|---|---|
| `anduril/v2/engine/src/estimator.rs` | Constant-velocity Kalman filter, NIS/NEES handling |
| `anduril/v2/engine/src/geometry.rs`, `motion.rs` | Line-of-sight queries; determinism doctrine (IEEE-exact core, vendored transcendentals) |
| `anduril/v2/engine/src/channel.rs` | Counter-based per-message draws and drop-reason codes (M2). Its attenuation model of jamming is not reused, since jamming adds interference at the receiver |
| Legacy V1 `autonomy/src/coordination/engagement_cbba.rs` | CBBA structure, re-targeted from engagement to sensing custody |
| `swarm-observatory/src/ui/Scene.tsx` | Instanced rendering, zero-allocation frame loop, frame-rate-independent camera easing |
| Observatory tamper demonstration | M5 tamper moment |
| Certus civilian campaign design | Counter-based randomness keyed to world coordinates; retaining losses; fair baselines |

`certus-civilian`, `swarm-observatory` and `anduril` remain unchanged as references. The legacy V1
`autonomy/src/coordination/gossip.rs` this table once listed for M2's gossip patterns is not on
disk. It was searched for in `anduril`, `anduril-v9`, `anduril-observatory`, `certus-civilian`,
`swarm-observatory` and their histories, and M2 does not need it.

## 13. M0 and M1 scope and exit criteria

### M0 Foundations (internal)

Scope: workspace and crates (§4.1); lean `CLAUDE.md`; CI workflow; terrain pipeline and tile
shortlist; engine skeleton (tick loop, scenario loading, counter-based randomness, digests,
snapshot/restore, drones flying waypoints, vehicles on roads); WASM worker behind
`SimTransport`; web rendering of terrain and instanced truth entities with interpolation.

Exit criteria:
- Native/WASM parity passes in CI.
- 50 drones and 12 vehicles move over the selected real terrain in the local web build.
- Seek restores and re-simulates correctly.
- Performance baseline recorded against §8.2.

### M1 Custody (first release; the first public one is M7's, owner decision 2026-09-27)

Scope: §6, §7 and §9, with scenarios Valley Watch (demo: 50 drones, 12 vehicles, ≈10 × 10 km,
20 min), Ridge Handoff, Crossing and Convergence.

Exit criteria:
- Ridge Handoff: the held vehicle stays in the view of some custodian from 300 m before the crest
  to 400 m past it in ≥ 95 % of 100 seeds (seeds 1–100). Each seed is judged on the state at the
  end of every tick (§5.1, step 8):
  - **Custodian:** a drone whose own duty on that tick is custody of a slot or its handover (§6.5,
    §6.6). Ridge Handoff has one vehicle and no false alarms (§6.1), so every slot is on a track
    of that vehicle. The duty alone makes a drone a custodian. This custodian is Ridge Handoff's;
    duplicate custody (M2 spec §13) defines its own.
  - **Crossing window:** x is the vehicle's true east coordinate minus 2,000 m; the crest is the
    line e = 2,000 m. The window opens on the first tick at which x passes the 300 m mark toward the
    crest (x < −300 m on the tick before and x ≥ −300 m on this tick, or x > 300 m before and
    x ≤ 300 m now) while some drone is a custodian. The vehicle is then *held by a custodian*. The
    window closes on the first later tick at which the vehicle is at least 400 m past the crest, on
    the side opposite the one it approached from. Only the first such crossing counts. A seed whose
    window never opens, or does not close before the run ends, fails.
  - **In view:** a custodian has the vehicle in view when the sensor geometry of §6.1 allows a
    detection, without the detection draw. The geometry: horizontal distance at most R; the target
    point 2 m above the ground at the vehicle's true position; slant range to that point at most R;
    depression to it at least 10°; and terrain line of sight to it (§5.6).
  - **Pass:** on every tick after the opening tick, up to and including the closing tick, some
    custodian has the vehicle in view. A tick on which none has is *lost*. A seed passes with no
    lost tick.
  Reported, not gated: the number of seeds in which custody changes hands (more than one distinct
  drone is a custodian on some tick of the window, the opening tick included), and a tall-ridge
  diagnostic that classifies every lost tick as infeasible (no allowed observation point sees the
  vehicle) or missed (owner ruling OD39, 2026-10-03).
- Convergence: conflict-free, non-oscillating assignments (property tests pass).
- Valley Watch: custody fraction meets the threshold set from its first recorded baseline.
- Steady NEES (§6.8) does not exceed its chi-square upper bound (no overconfidence). Steady samples
  stand in for straight road at constant speed. A filter tuned for real maneuvers is conservative
  while a vehicle holds its velocity, so the lower side is reported, not gated. Over Straight Road
  seeds 1–10, the steady samples of the ten runs are pooled, n of them; the criterion holds when
  n ≥ 500, no steady sample is skipped, the mean ε ≤ q(0.975, 4n) / n and the mean
  ε_pos ≤ q(0.975, 2n) / n. The filter's two-sided consistency is shown against truth generated
  from its own model. Failures at turns (the maneuvering class) are recorded as the IMM upgrade
  case (owner ruling OD39, 2026-10-03).
- Determinism: parity and exact seek/replay pass.
- All §8.2 budgets met.
- Readability: automated checks pass; the `cold-visitor`, run against a local preview, passes
  the five-second test; findings are fixed or recorded in the release note.
- Released as a working local demo with its release note and study note. The Vercel preview,
  public URL, README with GIF, architecture diagram and "About the model" panel move to M7
  (owner decision, 2026-09-27).

Out of M1: the C2 frame (M1.5); RF and jamming (M2); full command layer (M3); attrition, GPS
denial, energy and multiple drone types (M4); baselines and Monte Carlo (M5); plain-language
tasking (M6); the Lattice-class polish pass and the application-ready release (M7); cinematic
presentation, optional and last (M9) (owner decisions, 2026-09-28 and 2026-09-29).

## 14. Risks

| Risk | Mitigation |
|---|---|
| Process outgrows product again | Visible-progress rule; one-screen roadmap; evidence policy (§8.4) |
| Browser CPU ceiling, especially M2 pairwise links with terrain tests | A link cache in state with a staggered 1 Hz refresh and range culling; `bench-links` before the model is locked (M2 spec §3.4–§3.5); scale probe in M0 |
| A dependency or API breaks native/WASM determinism | Parity gate on every PR; clippy bans |
| Tracking or fusion errors visible to domain experts | `autonomy-reviewer`, cross-model review, NEES/NIS evaluation, literature-referenced tests |
| Clutter at 50+ entities | Aggregation by zoom, label priority, readability tests |
| Terrain/road preprocessing takes longer than expected | Pipeline and shortlist are M0 work; a single tile suffices for M1 |

## 15. Decisions deferred to later specs

- The exact terrain tile (M0 shortlist; owner selects).
- ~~M2 RF parameters, jammer model and partition visualization.~~ Decided in the M2 spec,
  `docs/specs/2026-09-28-m2-contested-design.md` (owner decisions, 2026-09-27 and 2026-09-28).
- M6 language-model provider, key handling and hosting of any proxy.
- Timing of making the repository public (owner decision at M1 release).
