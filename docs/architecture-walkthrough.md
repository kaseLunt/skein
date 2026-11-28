# Skein Architecture Walkthrough

A concise guide to Skein's core spine: the compile-time trust boundary, cross-ISA determinism,
the eight-step simulation tick, decentralized tracking/allocation, and zero-copy WASM rendering.

## 1. Workspace Graph & Epistemic Isolation

```text
skein-model       Pure geometry, terrain DEM, road graph, radio link budget, counter RNG
     ▲
skein-autonomy    Per-drone perception, Kalman filter, Covariance Intersection, custody auction,
     ▲            claim resolution, climb-to-relay, ground station picture & central baseline
     │
skein-engine      World truth, vehicle/drone kinematics, sensing, radio channel, jamming,
     ▲            deterministic tick loop, snapshots, truth-vs-picture evaluator
     │
  ┌──┴──┐
  │     │
skein-cli   skein-wasm ──▶ Web Worker (look-ahead snapshots) ──▶ React + Three.js Console
```

- **Hard invariant:** `skein-autonomy` depends *only* on `skein-model`. World truth (true vehicle
  positions, true RF links, jammer emitters) lives exclusively in `skein-engine`.
- **Enforcement:** [`tools/check_boundary.py`](../tools/check_boundary.py) walks `cargo metadata`
  in CI and fails the build if `skein-autonomy` or `skein-model` ever acquires a forbidden
  dependency. A drone that cheats by reading world truth cannot compile.

## 2. Bit-Exact Native ↔ WebAssembly Determinism

Every run is uniquely determined by `(scenario, seed, operator_inputs)`. Replaying natively on
x86_64/ARM64 and in browser WebAssembly produces identical BLAKE3 state digests on every tick:

- **Compiler-enforced math & collections ([`clippy.toml`](../clippy.toml)):** `disallowed-methods`
  bans 58 platform-dependent float methods (`f64::sin`, `mul_add`, `powi`), wall clocks
  (`Instant::now`, `SystemTime::now`), and env lookups. `disallowed-types` bans `HashMap` and
  `HashSet` (unspecified iteration order) in favor of `BTreeMap`/`BTreeSet`. All transcendentals
  route through pure-Rust `libm`.
- **Counter-based RNG ([`crates/skein-model/src/rng.rs`](../crates/skein-model/src/rng.rs)):**
  `draw(key, stream, entity, tick, index)` hashes coordinates via SplitMix64. Adding a random draw
  in one subsystem never shifts another, and each agent receives a BLAKE3-derived `AgentKey`.
- **Parity gate ([`tools/parity/parity.sh`](../tools/parity/parity.sh)):** Compiles native CLI and
  Node WASM builds and checks tick-by-tick `Sim::digest_hex()` equality across every scenario,
  including mid-run snapshot restore.

## 3. The 8-Step Tick Loop (`Sim::step`)

[`crates/skein-engine/src/sim.rs`](../crates/skein-engine/src/sim.rs) keeps `SimState` (the
serialized, hashed simulation state) cleanly separated from `StepScratch` (reused zero-allocation
tick buffers) and `EventTracker` ([`sim/events.rs`](../crates/skein-engine/src/sim/events.rs)):

1. **Scheduled inputs:** Drain operator inputs and white-cell jamming injections due at tick `t`.
2. **World kinematics:** Advance vehicles along the road graph (`vehicles::step`) and drones under
   last tick's motion command with terrain clearance protection (`kinematics::step`).
3. **Sensing:** Compute terrain-occluded sensor detections per drone (`sensing::sense`).
4. **Radio delivery:** Update antenna positions and jammer noise floor (`ni_dbm`), deliver messages
   sent on tick `t - 1` using ITU-R P.525 free-space loss + P.526 single knife-edge diffraction
   ([`crates/skein-model/src/radio.rs`](../crates/skein-model/src/radio.rs)), and record each node's
   local radio observation.
5. **Frozen drone decisions:** Every drone calls `DroneBrain::decide(&LocalView, &mut Intents)`
   against the same frozen state (order-independence is verified by a reversed-order test hook).
6. **Apply intents:** Commit each drone's new motion command and enqueue outgoing gossip/reports.
7. **Ground station step:** `StationBrain::decide` fuses received reports into the operator picture
   and broadcasts operator intent / relay plans / central orders (when in comparison mode).
8. **Truth evaluator & display events:** `Evaluator` ([`crates/skein-engine/src/evaluator.rs`](../crates/skein-engine/src/evaluator.rs))
   scores the operator picture and team watch against ground truth (read-only; never fed back into
   steps 1–7), then `Sim::display_events` diffs previous-tick station caches to emit UI events.

## 4. Tracking, Fusion & Decentralized Custody

- **Kalman Filter ([`crates/skein-autonomy/src/track/kf.rs`](../crates/skein-autonomy/src/track/kf.rs)):**
  4-state constant-velocity `[e, n, ve, vn]` filter with continuous white-noise-acceleration process
  noise and Joseph-form covariance updates to preserve symmetry and positive-definiteness under
  rounding. Validated with Bar-Shalom NEES/NIS chi-square consistency tests.
- **Covariance Intersection ([`crates/skein-autonomy/src/track/fusion.rs`](../crates/skein-autonomy/src/track/fusion.rs)):**
  Multi-hop mesh gossip introduces unknown cross-correlation between tracks. Covariance Intersection
  blends information matrices `ω A⁻¹ + (1 - ω) B⁻¹` (minimizing `trace(P)` via 24 golden-section
  steps) and is tested across adversarial cross-correlations `ρ ∈ [-1, 1]` to guarantee it never
  under-reports error covariance.
- **Position-Resolved Custody Auction ([`auction.rs`](../crates/skein-autonomy/src/auction.rs), [`resolve.rs`](../crates/skein-autonomy/src/resolve.rs)):**
  Drones run a single-slot consensus bundle auction with lease expiry and hysteresis. Because track
  IDs diverge across partitions, each claim carries its track's estimated position and tick; readers
  project their own tracks back to the claim's tick and resolve claims by gated Mahalanobis distance
  plus mismatch penalty so two custodians on one vehicle under different IDs contend cleanly.
- **Central Baseline ([`assignment.rs`](../crates/skein-autonomy/src/assignment.rs), `central.rs`):**
  Integer-scaled $O(n^3)$ Kuhn–Munkres (Hungarian) solver with lexicographic tight-edge
  tie-breaking, scored using the exact same `Scoring::bid` function as the drones so decentralized
  vs. centralized comparisons stay apples-to-apples.

## 5. Snapshots & Zero-Copy Browser Transport

- **Delta-encoded snapshots ([`snapshot.rs`](../crates/skein-engine/src/snapshot.rs), [`sim/persistence.rs`](../crates/skein-engine/src/sim/persistence.rs)):**
  Because gossip keeps 50 drones' coverage grids nearly identical, snapshots store the first grid
  whole and subsequent grids as gap-encoded patches (falling back to whole when >10% differs). A
  `proptest` proves a patch never exceeds a whole grid in `postcard` bytes.
- **Worker ↔ UI pipeline ([`crates/skein-wasm/src/lib.rs`](../crates/skein-wasm/src/lib.rs), [`web/src/worker/sim.worker.ts`](../web/src/worker/sim.worker.ts)):**
  `WasmSim` writes entity layers into reusable flat `f32` scratch vectors exported as `Float32Array`
  buffers and transferred zero-copy via `postMessage(msg, transfer)` to React/Three.js. A second
  look-ahead `WasmSim` instance runs in idle worker budget (~12 ms per 17 ms loop) taking 10-second
  snapshots so timeline scrubbing restores and fast-forwards deterministically.

## 6. Known Engineering Trade-Offs

- **Scale ceiling:** All-pairs sensing and terrain-profile link checks are $O(N^2)$—2.8 ms/tick in
  WASM at 50 drones, rising to ~18.9 ms natively at 200 drones (spatial indexing / tile-level LOS
  caching would be the next optimization).
- **Kinematics & RF fidelity:** Point-mass 3-DOF drones and single knife-edge diffraction without
  MAC/airtime contention—sufficient to exercise epistemic boundaries and partition healing, not a
  flight-dynamics or PHY simulator.
- **Tracker turn lag:** Constant-velocity filtering becomes temporarily overconfident during sharp
  road turns (an IMM multi-model filter is the standard upgrade path).
