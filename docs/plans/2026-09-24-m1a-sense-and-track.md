# M1a Sense and Track Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Drones detect ground vehicles with a range-limited, terrain-occluded sensor, track them with a constant-velocity Kalman filter and optimal assignment, fuse each other's track reports with Covariance Intersection, and the ground station builds an operator picture that the web app draws as 2σ ellipses with velocity leaders fading along one staleness ramp, while an engine-only evaluator measures custody, identity, NEES, error, age and message load against truth.

**Architecture:** Sensing (tick step 3) and the evaluator (step 8) live in `skein-engine`, the only crate that sees truth. Everything a drone or the ground station knows arrives through `LocalView`/`StationView`: its own identity-free detections, messages, the public map and its own sensor and tracking parameters. One reusable `Perception` struct in `skein-autonomy` (Kalman filter, Hungarian assignment, Covariance Intersection, track lifecycle, reports) runs on every drone and, with a station role, on the ground station; M1b's custody brain will own the same struct. A new frame layer carries the operator picture to the web app, whose layout the worker checks against the engine at start.

**Tech Stack:** Rust 1.93.0 (edition 2024), wasm-bindgen 0.2.128 via wasm-pack, React 19, three 0.185, @react-three/fiber 9, zustand 5, Vite 8, Vitest 4, Playwright 1.61. No new dependencies.

**Spec:** [`docs/specs/2026-09-24-skein-design.md`](../specs/2026-09-24-skein-design.md). Read §2 (principles), §4.2–4.3 (information boundary, frames), §5.1 (tick order), §5.4 (determinism), §6.1–6.3 (sensing, tracking, fusion), §6.8 (evaluator), §6.10 (upgrade triggers), §8 (quality, budgets), §10 (dependencies) and §13 (M1 exit criteria). The M0 plan (`docs/plans/2026-09-24-m0-foundations.md`) is the style reference and describes the code this plan builds on.

**Scope.** M1 is split into three sequential plans. This plan, M1a, delivers sensing, per-drone tracking, fusion at drones and the ground station, the operator picture with track age, the evaluator metrics that exist without allocation, headless metric summaries, full-length parity for every scenario, and the operator picture in the web app. Drones keep M0's patrol movement. M1b (search, CBBA custody, anticipatory handoff, decision records, new scenarios) and M1c (symbols, lenses, selection, timeline, HUD, operator inputs, readability checks, release) follow.

## Global Constraints

- Repository root: `C:\Users\kasel\source\repos\skein` (Windows; run shell commands in Git Bash unless noted). Line endings LF (`.gitattributes`).
- Rust toolchain `1.93.0`, edition `2024`, `resolver = "3"`, target `wasm32-unknown-unknown` for the WASM crate.
- Tick rate 10 Hz; `DT = 0.1` s. Snapshots every 100 ticks. Tick order is spec §5.1: inputs, world, sensing, channel, decisions, intents, ground station, evaluator.
- Determinism (in `skein-model`, `skein-autonomy`, `skein-engine`): `f64` with only `+ − × ÷ sqrt`; `sin/cos/atan2/log/exp` from `libm`; never `f64::sin` etc., `mul_add`, `powi`, `%` on floats, `HashMap`/`HashSet`, wall clock, threads, I/O or globals. Clippy (`clippy.toml`) bans the platform `f64` and `f32` transcendentals, `mul_add`, `powi`, `Instant::now`, `SystemTime::now`, `env::var(_os)` and the hash collections; float `%`, threads, I/O, globals and the randomness rule are enforced by review.
- Randomness: world draws only via `skein_model::rng::draw`; agent draws only via `LocalView::rng()`. New streams are appended (`SensorDetect = 6`, `SensorNoise = 7`); never renumber a stream.
- `skein-autonomy` must never depend on `skein-engine` (checked by `tools/check_boundary.py`). Truth-reading code (sensing, the evaluator) lives only in `skein-engine`. Detections carry no vehicle identity, and their order carries none either.
- Content boundary: no weapons, targeting-for-engagement, effectors or damage models. Vehicles have unknown affiliation.
- Rust crate versions: `libm = "0.2.16"`, `serde = "1.0.229"`, `serde_json = "1.0.151"`, `postcard = "1.1.3"`, `blake3 = "1.8.7"`, `wasm-bindgen = "0.2.128"`, `js-sys = "0.3.105"`, `proptest = "1.11.0"`, `criterion = "0.8.2"`. M1a adds no dependency; `proptest` becomes a dev-dependency of `skein-autonomy`.
- Web versions: `react`/`react-dom` `^19.2.7`, `three` `^0.185.1`, `@react-three/fiber` `^9.6.1`, `@react-three/drei` `^10.7.7`, `zustand` `^5.0.14`, `vite` `^8.1.1`, `typescript` `~6.0.2`, `vitest` `^4.1.9`, `@playwright/test` `^1.61.1`, `eslint` `^10.6.0`, plus the M0-approved dev tooling. No web dependency is added.
- Local dev server port 5190 (`vite` and `vite preview`).
- Run `cargo fmt --all` before every lint step; the code blocks in this plan are not guaranteed to match rustfmt's layout.
- Native and WASM digests must match over every committed scenario at full length (`tools/parity/cases.txt`). Never loosen the check. Any task that changes `SimState` or its behaviour reruns `bash tools/parity/parity.sh`.
- Frame strides are defined once in `crates/skein-engine/src/frame.rs` and mirrored in `web/src/transport/frame.ts`; the worker refuses to start when they disagree.
- Commits: conventional commits, staged by file name, no `Co-Authored-By` trailers.
- Coordinates: engine ENU meters; three.js maps `(e, n, u) → (x = e, y = u, z = −n)`; headings clockwise from north.
- Release-note and README numbers come from commands in this plan, copied exactly, never rounded up or estimated.

## Review Focus

1. **Vehicles close together or crossing** (in Valley Watch one vehicle spends 36 % of its ticks within 100 m of another) must never produce two tracks with the same identity or a corrupted picture; swaps are counted and reported, not hidden. Tests: Task 7 (`tests/crossing.rs`, merge and identity-first tests), Task 8 (`identities_stay_unique_and_covariances_healthy_through_a_long_run`), Task 9 (crowded-swap accounting).
2. **Long runs with coasting, merging and repeated fusion** must keep every covariance finite and positive definite; a NaN would silently break gating and draw nothing. Tests: Task 2 (non-positive-definite inputs return `None`), Task 5 (CI consistency for any correlation), Task 8 (3,000-tick health check over every drone and the station), Task 13 (ellipse of a nearly singular covariance is finite).
3. **Seeking or restoring while tracks, reports in flight and evaluator totals exist** must reproduce the direct run exactly. Tests: the existing restore and branch tests in `sim.rs` now exercise tracking (Tasks 6–9), `run-wasm.mjs`'s snapshot-resume check over all three scenarios (Task 11), the existing Playwright seek tests (Task 13).
4. **Scenario files with extreme sensor or tracking values** (a report period shorter than a tick, a mistyped field, a confirmation window larger than 8) must load or fail with a message naming the field, never panic or stall. Tests: Task 1 (`sensor_validation_names_the_field`, `tracking_validation_names_the_field`, `periods_shorter_than_a_tick_round_up_to_one_tick`, `sensor_and_tracking_sections_are_optional_and_strict`).
5. **A track the station stops hearing about** must visibly age and vanish at 30 s, and a track that appears or merges between two frames must not slide from another track's position. Tests: Task 7 (`station_tracks_drop_after_thirty_seconds_without_a_measurement`), Task 12 (`interpolateTracksInto` matches by identity; exact frame age), Task 13 (staleness ramp).

## How this plan was checked, and where it departs from the design brief

Every code block below was compiled and run in a scratch copy of the repository before this plan was written: all Rust tests, `cargo clippy -D warnings`, `tools/check_boundary.py`, `bash tools/parity/parity.sh` over all three scenarios at full length (identical native and WASM digests, including the snapshot-resume check), `vitest`, `tsc`, `eslint` and the Playwright smoke suite. The prototype was not committed; nothing in the repository changed while writing this plan. Numbers quoted below come from that prototype on the owner's machine (Intel Core Ultra 7 265KF). Because the engine is deterministic, following the code exactly reproduces them; a different number means different behaviour, and the executor finds out why before recording it.

Five points depart from, or sharpen, the design brief. Each was forced by a measurement:

1. **NEES on straight road: the upper bound is gated, the lower bound is reported.** A constant-velocity filter whose process noise allows for road-vehicle maneuvers is *conservative* whenever the vehicle holds its velocity exactly: its covariance covers accelerations that do not happen. This is not an implementation fault. In a Monte Carlo of the filter alone, the steady-state 4-dof NEES is about 2.05 for every process noise from 0.1 to 5 m²/s³, and it only reaches 4 when the process noise is zero. On the straight-road test world (10 seeds, 1,085 decorrelated samples) the prototype's operator picture measured steady NEES 1.90 against two-sided 95 % bounds 3.83–4.17 (position-only 1.40 against 1.88–2.12), and 6.44 while maneuvering. So a two-sided time-averaged test on scenario tracks cannot pass honestly. This plan instead (a) checks the filter's two-sided consistency the textbook way, against truth generated from the filter's own model (Task 3: NEES 3.995 inside 3.777–4.229, NIS 2.007 inside 1.977–2.023), and (b) on the straight-road world gates the side that matters to an operator, overconfidence, printing both sides for the release note (Task 10). Maneuvering NEES above the bound is recorded as the IMM upgrade case (spec §13, §6.10).
2. **Process noise 10 m²/s³ with a 99.9 % gate (13.8155), not a 99 % gate.** M0 vehicles change velocity instantly at road nodes and U-turn instantly at dead ends. At the closest-range noise (σ = 6 m) and 90 % detection probability, the fraction of 40 runs in which the filter held a vehicle through an instant U-turn was 0/40 at q = 2, 25/40 at q = 5, 39/40 at q = 10 and 40/40 at q = 20; instant right-angle turns and stops were held at q = 10. Task 3 pins this in a test.
3. **Confirmed tracks associate first.** With single-stage GNN, a new tentative track (wide velocity prior, so a wide gate) wins detections that an established track explains, because its Mahalanobis cost is smaller. One 4σ measurement outlier then grows into a confirmed duplicate that alternates with the real track. On the straight-road world this caused up to 27 identity changes per run and a second operator track for up to 55 s; associating confirmed tracks before tentative ones (the practice of SORT-style "matching cascades") brought seed 1 to 0 identity changes and one operator track throughout. A "re-acquire a lagging track" rule was also tried and removed: it changed nothing measurable.
4. **Tracking parameters are scenario-overridable too.** Spec §5.5 makes every §6 parameter a scenario-overridable default, so `TrackingParams` joins `SensorParams` in `params.rs`, in the scenario file and in `LocalView`/`StationView` (own type parameters, spec §4.2).
5. **Report state time.** A `TrackReport` has exactly the brief's fields. Its state and covariance are the sender's estimate at the enclosing message's `sent_tick` (the sender predicts all tracks to its current tick every tick), and `meas_tick` is the latest contributing measurement, which the station turns into the track's age. Receivers predict from `sent_tick` to their own tick. Reports are associated identity-first (a report whose identity a node already holds always fuses into that track, which follows a reporter through maneuvers the kinematic gate would miss), then by gated global nearest neighbour one source at a time.

One finding needs an owner decision (Task 14 records it in the release note and the roadmap's open decisions): **seeking far forward now misses the 500 ms budget.** Seek restores the latest snapshot at or before the target and re-simulates forward. M1a ticks cost about 0.36–0.50 ms in WASM (M0: 0.015 ms), so a seek into time not yet simulated costs about 0.7 s per 1,000 ticks. In the headless perf probe, a seek from 7:24 to 18:12 of Valley Watch (6,480 ticks past the latest snapshot) took 4.39 s, while a backward seek took 96 ms. The fix, a background look-ahead simulation in the worker that fills snapshots ahead of playback, is proposed for M1c; Task 14 measures and records the miss.

## Measurements this plan relies on

Measured on the M0 code (a throwaway probe) and on this plan's prototype, Valley Watch seed 1 unless noted:

| Quantity | Value | Consequence for the design |
|---|---|---|
| Drone–vehicle pairs within the field of regard per tick | 59 (M0 geometry) | Only these pay for a terrain ray (1.15 µs each natively, 68 µs per tick) |
| Visible pairs per tick; drones seeing a visible vehicle | 56; 4.7 on average, up to 18 | Without custody, every seer reports: fusion load dominates the tick |
| Messages per tick | 11–19 (5 heartbeats, the rest reports) | Report size ≈ 175 bytes; message load is recorded per node |
| Native tick, prototype, 12,000 ticks | 283 µs mean (M0: 3.9 µs); sensing about 75 µs of it | Far inside the 3 ms WASM budget |
| WASM tick in Node / headless Chromium | 0.36 ms / 0.50 ms | §8.2 engine-tick budget met with 6× margin |
| Snapshot size | 106 KB (0.07 ms to take) | 120 snapshots per session ≈ 13 MB in the worker |
| Seek, headless probe | backward 96 ms; 6,480 ticks forward 4.39 s | The far-forward seek budget is missed (see above) |
| First operator track | tick 3 (0.3 s) | The Playwright check waits 10 simulated seconds |
| Two vehicles within 100 m of each other | up to 36 % of one vehicle's ticks | 134 of 138 identity swaps happen then (the JPDA/MHT trigger, §6.10) |
| Valley Watch custody fraction | 0.821 (vehicle 7 never enters any drone's field of regard) | The first recorded baseline M1's exit criterion refers to |

## Foundations for M1b and M1c

Each row is a decision made in M1a that a later plan depends on, and where it is built and guarded.

| Later plan | What it relies on | Where it is built and guarded |
|---|---|---|
| M1b custody | One reusable `Perception` (tracks, fusion, reports) owned by the brain; `reports(view, wanted, out)` lets a custody brain report only the tracks it holds | Tasks 6, 7 (`reports_follow_the_two_hertz_phase…` tests the `wanted` filter) |
| M1b custody | `skein_model::sensor::observable`: the same field-of-regard and line-of-sight geometry the engine senses with, for predicted visibility and observation-point scoring | Tasks 1, 6 (sensing opportunities use it) |
| M1b custody / M5 baseline | `track::assign::assign`: optimal assignment with forbidden pairs, the central-allocation baseline | Task 4 (proptest against brute force) |
| M1b Ridge Handoff | Evaluator custody, breaks, first-held times; straight-road and scripted worlds generated like `testworld.rs` | Tasks 9, 10 |
| M1b/M1c tuning | `SensorParams` and `TrackingParams` overridable per scenario | Task 1 |
| M1c decision records | NIS of every own update kept on the track (`Track::nis`) | Tasks 3, 6 |
| M1c symbols and lenses | Operator-track frame layer with stable, ordered identities and age; one staleness ramp and colour tokens; truth drawn neutral | Tasks 12, 13 |
| M1c seek budget | Measured cost of far-forward seek; proposed look-ahead snapshots | Task 14 (release note) |
| M2 contested | Encoded size of every message, per node (`Metrics::bytes_by_node`), the input to an RF capacity model; reports de-duplicated by (source, identity) for relayed copies | Tasks 7, 8 |
| M5 evidence | Per-scenario metric summaries committed and checked in CI | Task 11 |

## File structure

| File | Responsibility | Task |
|---|---|---|
| `crates/skein-model/src/params.rs` | `SensorParams`, `TrackingParams` beside `DroneParams`: defaults, validation, tick conversion | 1 |
| `crates/skein-model/src/sensor.rs` | `Detection`, `observable` (range, depression, line of sight), identity-free ordering | 1 |
| `crates/skein-model/src/msg.rs` | `TrackId` (ordered), `TrackReport`, `Payload::TrackReport` | 1 |
| `crates/skein-model/src/view.rs` | `LocalView` gains observations, sensor and tracking parameters; `StationView` gains tracking parameters | 1 |
| `crates/skein-model/src/linalg.rs` | Fixed-size matrices: products, Cholesky, SPD inverse, Mahalanobis distance | 2 |
| `crates/skein-model/src/stats.rs` | Chi-square quantiles and two-sided bounds on a mean | 2 |
| `crates/skein-autonomy/src/track/kf.rs` | Constant-velocity Kalman filter: initiate, predict, innovation, Joseph update | 3 |
| `crates/skein-autonomy/src/track/assign.rs` | Hungarian assignment with forbidden pairs | 4 |
| `crates/skein-autonomy/src/track/fusion.rs` | Covariance Intersection with the trace-minimizing weight | 5 |
| `crates/skein-autonomy/src/track/tracker.rs` | `Perception`: lifecycle, association, reports, report fusion, merging, station role | 6, 7 |
| `crates/skein-engine/src/sensing.rs` | Tick step 3: detections from truth with Pd and noise, keyed per pair | 8 |
| `crates/skein-engine/src/evaluator.rs` | Step 8: custody, first detection, breaks, identity changes, swaps, NEES, error, age | 9 |
| `crates/skein-engine/src/testworld.rs` | Adds the straight-road world | 10 |
| `crates/skein-cli/src/lib.rs` | Run summary with evaluation and message load; writes both test worlds | 10, 11 |
| `tools/metrics/` | Committed per-scenario summaries and their CI check | 11 |
| `crates/skein-engine/src/frame.rs`, `crates/skein-wasm/src/lib.rs` | Operator-track frame layer; strides exported to the web app | 12 |
| `web/src/transport/frame.ts` | Track stride and offsets, stride check, identity-matched interpolation | 12 |
| `web/src/scene/{Tracks.tsx,ellipse.ts,palette.ts}` | Ellipses, markers and leaders; eigen-decomposition; staleness ramp and colour tokens | 13 |

---

### Task 1: Sensor and tracking parameters, detections, track reports and the widened information boundary

**Files:**
- Modify: `crates/skein-model/src/params.rs` (add `SensorParams`, `TrackingParams`, tests), `crates/skein-model/src/msg.rs` (add `TrackId`, `TrackReport`, a `Payload` variant, tests), `crates/skein-model/src/view.rs`, `crates/skein-model/src/rng.rs`, `crates/skein-model/src/lib.rs`
- Create: `crates/skein-model/src/sensor.rs`
- Modify: `crates/skein-engine/src/scenario.rs`, `crates/skein-engine/src/testworld.rs`, `crates/skein-engine/src/sim.rs`
- Modify: `crates/skein-autonomy/tests/brains.rs`
- Regenerate: `scenarios/test-ridges.json`

**Interfaces:**
- Consumes (M0): `geom::{Vec2, Vec3}`, `terrain::Terrain::{height_at, line_of_sight}`, `msg::{NodeId, Message, Payload}`, `view::{LocalView, StationView}`, `scenario::{Scenario, ScenarioBundle}`.
- Produces:
  - `params::SensorParams { max_range_m, min_depression_deg, pd_max, sigma_base_m, sigma_per_m }` (defaults 1500, 10, 0.95, 3, 0.01) with `validate() -> Result<(), String>`, `pd(r) -> f64`, `sigma(r) -> f64`, `min_depression_sin() -> f64`.
  - `params::TrackingParams { process_noise, initial_speed_sd, gate, merge_gate, confirm_hits: u8, confirm_window: u8, drone_drop_s, station_drop_s, report_period_s }` (defaults 10, 15, 13.8155, 9.4877, 2, 3, 15, 30, 0.5) with `validate()`, `report_period_ticks(dt) -> u64` and `TrackingParams::ticks(seconds, dt) -> u64` (both at least 1).
  - `sensor::{TARGET_HEIGHT_M = 2.0, Detection { tick: u64, pos: Vec2, cov: [[f64; 2]; 2] }, observable(&SensorParams, &Terrain, sensor: Vec3, ground: Vec2) -> Option<f64> (slant range), sort_detections(&mut [Detection])}`.
  - `msg::{TrackId { origin: NodeId, seq: u32 } (Ord: origin, then seq), TrackReport { id, state: [f64; 4], cov: [[f64; 4]; 4], meas_tick: u64, source: NodeId }, Payload::TrackReport(TrackReport)}`.
  - `rng::Stream::{SensorDetect = 6, SensorNoise = 7}`.
  - `LocalView` gains `observations: &'a [Detection]`, `sensor: &'a SensorParams`, `tracking: &'a TrackingParams`; `StationView` gains `tracking: &'a TrackingParams`.
  - `Scenario` gains `#[serde(default)] sensor: SensorParams` and `#[serde(default)] tracking: TrackingParams`, both validated.

- [ ] **Step 1: Write the failing tests**

Append to `crates/skein-model/src/params.rs` (the file has no test module yet):
```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sensor_defaults_follow_the_spec() {
        let s = SensorParams::default();
        assert!(s.validate().is_ok());
        assert_eq!(s.pd(0.0), 0.95);
        assert_eq!(s.pd(750.0), 0.95 * 0.75);
        assert_eq!(s.pd(1500.0), 0.0);
        assert_eq!(s.pd(1500.1), 0.0);
        assert_eq!(s.pd(-1.0), 0.0);
        assert_eq!(s.sigma(0.0), 3.0);
        assert_eq!(s.sigma(1000.0), 13.0);
        assert!((s.min_depression_sin() - 0.173_648_177_666_930_3).abs() < 1e-15);
    }

    #[test]
    fn sensor_validation_names_the_field() {
        let bad = |edit: fn(&mut SensorParams)| {
            let mut s = SensorParams::default();
            edit(&mut s);
            s.validate().unwrap_err()
        };
        assert!(bad(|s| s.max_range_m = 0.0).contains("sensor.max_range_m"));
        assert!(bad(|s| s.pd_max = 1.5).contains("sensor.pd_max"));
        assert!(bad(|s| s.pd_max = f64::NAN).contains("sensor.pd_max"));
        assert!(bad(|s| s.min_depression_deg = 90.0).contains("sensor.min_depression_deg"));
        assert!(bad(|s| s.sigma_per_m = -0.1).contains("sensor.sigma_per_m"));
    }

    #[test]
    fn tracking_defaults_are_valid_and_convert_to_ticks() {
        let t = TrackingParams::default();
        assert!(t.validate().is_ok());
        assert_eq!(t.report_period_ticks(0.1), 5);
        assert_eq!(TrackingParams::ticks(t.drone_drop_s, 0.1), 150);
        assert_eq!(TrackingParams::ticks(t.station_drop_s, 0.1), 300);
    }

    #[test]
    fn periods_shorter_than_a_tick_round_up_to_one_tick() {
        let t = TrackingParams {
            report_period_s: 0.01,
            ..TrackingParams::default()
        };
        assert_eq!(t.report_period_ticks(0.1), 1);
        assert_eq!(TrackingParams::ticks(0.001, 0.1), 1);
    }

    #[test]
    fn tracking_validation_names_the_field() {
        let bad = |edit: fn(&mut TrackingParams)| {
            let mut t = TrackingParams::default();
            edit(&mut t);
            t.validate().unwrap_err()
        };
        assert!(bad(|t| t.process_noise = 0.0).contains("tracking.process_noise"));
        assert!(bad(|t| t.gate = f64::INFINITY).contains("tracking.gate"));
        assert!(bad(|t| t.confirm_hits = 0).contains("tracking.confirm_hits"));
        assert!(bad(|t| t.confirm_hits = 4).contains("tracking.confirm_hits"));
        assert!(bad(|t| t.confirm_window = 9).contains("tracking.confirm_window"));
    }
}
```

Create `crates/skein-model/src/sensor.rs` with only its tests for now:
```rust
#[cfg(test)]
mod tests {
    use super::*;

    fn flat() -> Terrain {
        Terrain::from_heights("flat", 301, 301, 10.0, vec![100.0; 301 * 301]).unwrap()
    }

    #[test]
    fn a_vehicle_below_the_sensor_is_observable_at_its_slant_range() {
        let t = flat();
        let p = SensorParams::default();
        let sensor = Vec3::new(1500.0, 1500.0, 352.0);
        let r = observable(&p, &t, sensor, Vec2::new(1500.0, 1500.0)).unwrap();
        assert!((r - 250.0).abs() < 1e-9, "{r}");
        let r = observable(&p, &t, sensor, Vec2::new(2100.0, 1500.0)).unwrap();
        assert!((r - (600.0f64 * 600.0 + 250.0 * 250.0).sqrt()).abs() < 1e-9);
    }

    #[test]
    fn range_and_depression_limit_the_field_of_regard() {
        let t = flat();
        let p = SensorParams::default();
        // 250 m above the target point: beyond 1,418 m horizontally the depression is under 10°.
        let sensor = Vec3::new(100.0, 1500.0, 352.0);
        assert!(observable(&p, &t, sensor, Vec2::new(1500.0, 1500.0)).is_some());
        assert!(observable(&p, &t, sensor, Vec2::new(1530.0, 1500.0)).is_none());
        // Low and far: inside 1,500 m but only about 3.8° below horizontal.
        let low = Vec3::new(100.0, 1500.0, 182.0);
        assert!(observable(&p, &t, low, Vec2::new(1300.0, 1500.0)).is_none());
        // Directly beyond the maximum slant range.
        let high = Vec3::new(100.0, 1500.0, 1700.0);
        assert!(observable(&p, &t, high, Vec2::new(100.0, 1500.0)).is_none());
    }

    #[test]
    fn terrain_hides_a_vehicle_behind_a_wall() {
        let mut h = vec![100.0; 301 * 301];
        for r in 0..301 {
            for c in 150..=152 {
                h[r * 301 + c] = 600.0;
            }
        }
        let t = Terrain::from_heights("wall", 301, 301, 10.0, h).unwrap();
        let p = SensorParams::default();
        let sensor = Vec3::new(1000.0, 1500.0, 352.0);
        assert!(observable(&p, &t, sensor, Vec2::new(1400.0, 1500.0)).is_some());
        assert!(observable(&p, &t, sensor, Vec2::new(1600.0, 1500.0)).is_none());
    }

    #[test]
    fn detection_order_does_not_depend_on_input_order() {
        let d = |e: f64, n: f64| Detection {
            tick: 1,
            pos: Vec2::new(e, n),
            cov: [[9.0, 0.0], [0.0, 9.0]],
        };
        let mut a = vec![d(5.0, 1.0), d(-2.0, 7.0), d(5.0, -1.0), d(0.0, 0.0)];
        let mut b = vec![d(0.0, 0.0), d(5.0, -1.0), d(-2.0, 7.0), d(5.0, 1.0)];
        sort_detections(&mut a);
        sort_detections(&mut b);
        assert_eq!(a, b);
        assert_eq!(a[0].pos, Vec2::new(-2.0, 7.0));
        assert_eq!(a[2].pos, Vec2::new(5.0, -1.0));
    }
}
```
and register it in `crates/skein-model/src/lib.rs` by adding, after `pub mod roads;`:
```rust
pub mod sensor;
```

Replace the test module at the bottom of `crates/skein-model/src/msg.rs` with:
```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn operator_input_json_is_the_web_contract() {
        let input = OperatorInput::SetPatrolArea(PatrolArea {
            center: Vec2::new(1.0, 2.0),
            radius: 3.0,
        });
        assert_eq!(
            serde_json::to_string(&input).unwrap(),
            r#"{"SetPatrolArea":{"center":{"e":1.0,"n":2.0},"radius":3.0}}"#
        );
        let parsed: OperatorInput =
            serde_json::from_str(r#"{"SetPatrolArea":{"center":{"e":1,"n":2},"radius":3}}"#)
                .unwrap();
        assert_eq!(parsed, input);
    }

    #[test]
    fn track_ids_order_by_origin_then_sequence() {
        let id = |origin, seq| TrackId { origin, seq };
        assert!(id(1, 9) < id(2, 0));
        assert!(id(2, 0) < id(2, 1));
        assert_eq!(id(3, 4).min(id(3, 2)), id(3, 2));
    }

    #[test]
    fn a_track_report_survives_a_round_trip() {
        let report = TrackReport {
            id: TrackId { origin: 7, seq: 3 },
            state: [1.0, 2.0, 3.0, 4.0],
            cov: [
                [4.0, 0.0, 1.0, 0.0],
                [0.0, 4.0, 0.0, 1.0],
                [1.0, 0.0, 2.0, 0.0],
                [0.0, 1.0, 0.0, 2.0],
            ],
            meas_tick: 99,
            source: 7,
        };
        let msg = Message {
            from: 7,
            to: Dest::Broadcast,
            sent_tick: 100,
            payload: Payload::TrackReport(report),
        };
        let json = serde_json::to_string(&msg).unwrap();
        assert_eq!(serde_json::from_str::<Message>(&json).unwrap(), msg);
    }
}
```

In `crates/skein-engine/src/scenario.rs`, extend `rejects_bad_values` and add a test. Replace:
```rust
        let err = with(|s| s.drone.min_agl = 500.0).unwrap_err();
        assert!(err.to_string().contains("min_agl"), "{err}");
    }
```
with:
```rust
        let err = with(|s| s.drone.min_agl = 500.0).unwrap_err();
        assert!(err.to_string().contains("min_agl"), "{err}");
        let err = with(|s| s.sensor.max_range_m = -1.0).unwrap_err();
        assert!(err.to_string().contains("sensor.max_range_m"), "{err}");
        let err = with(|s| s.tracking.confirm_window = 1).unwrap_err();
        assert!(err.to_string().contains("tracking.confirm_hits"), "{err}");
    }

    #[test]
    fn sensor_and_tracking_sections_are_optional_and_strict() {
        let f = test_ridges_files();
        let mut v: serde_json::Value = serde_json::from_str(&f.scenario_json).unwrap();
        let obj = v.as_object_mut().unwrap();
        obj.remove("sensor");
        obj.remove("tracking");
        let s = Scenario::from_json(&v.to_string()).unwrap();
        assert_eq!(s.sensor, SensorParams::default());
        assert_eq!(s.tracking, TrackingParams::default());
        let typo = f
            .scenario_json
            .replacen("\"max_range_m\"", "\"max_rang_m\"", 1);
        assert!(Scenario::from_json(&typo).is_err());
    }
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-model -p skein-engine`
Expected: FAIL to compile (`SensorParams`, `TrackingParams`, `observable`, `Detection`, `TrackId`, `TrackReport` not found).

- [ ] **Step 3: Implement the model vocabulary**

In `crates/skein-model/src/params.rs`, replace everything above the test module with:
```rust
//! Per-type parameters: drone flight (spec §5.3), sensor (§6.1) and tracking (§6.2–6.3).
//! Scenario files may override any field.

use core::f64::consts::{FRAC_PI_3, PI};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct DroneParams {
    /// m/s
    pub cruise_speed: f64,
    /// m/s
    pub max_speed: f64,
    /// m/s², horizontal
    pub max_accel: f64,
    /// rad/s
    pub max_turn_rate: f64,
    /// m/s
    pub max_climb: f64,
    /// m/s
    pub max_descent: f64,
    /// m above ground: the terrain-following guard
    pub min_agl: f64,
    /// m above ground while searching
    pub search_agl: f64,
    /// m above ground
    pub max_agl: f64,
}

impl Default for DroneParams {
    fn default() -> Self {
        Self {
            cruise_speed: 18.0,
            max_speed: 25.0,
            max_accel: 4.0,
            max_turn_rate: FRAC_PI_3,
            max_climb: 5.0,
            max_descent: 5.0,
            min_agl: 60.0,
            search_agl: 250.0,
            max_agl: 400.0,
        }
    }
}

impl DroneParams {
    pub fn validate(&self) -> Result<(), String> {
        let fields = [
            ("cruise_speed", self.cruise_speed),
            ("max_speed", self.max_speed),
            ("max_accel", self.max_accel),
            ("max_turn_rate", self.max_turn_rate),
            ("max_climb", self.max_climb),
            ("max_descent", self.max_descent),
            ("min_agl", self.min_agl),
            ("search_agl", self.search_agl),
            ("max_agl", self.max_agl),
        ];
        for (name, value) in fields {
            if !(value.is_finite() && value > 0.0) {
                return Err(format!("drone.{name} must be positive, found {value}"));
            }
        }
        if self.cruise_speed > self.max_speed {
            return Err("drone.cruise_speed must not exceed drone.max_speed".into());
        }
        if !(self.min_agl < self.search_agl && self.search_agl <= self.max_agl) {
            return Err("drone altitudes must satisfy min_agl < search_agl <= max_agl".into());
        }
        Ok(())
    }
}

/// An abstract gimbaled electro-optical sensor (spec §6.1).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct SensorParams {
    /// Maximum slant range R, m.
    pub max_range_m: f64,
    /// Field of regard: the line of sight must point at least this far below horizontal, degrees.
    pub min_depression_deg: f64,
    /// Detection probability at zero range: `Pd(r) = pd_max · (1 − (r/R)²)` per tick.
    pub pd_max: f64,
    /// Per-axis position noise at zero range, m: `σ(r) = sigma_base_m + sigma_per_m · r`.
    pub sigma_base_m: f64,
    /// Growth of the per-axis position noise with slant range, m per m.
    pub sigma_per_m: f64,
}

impl Default for SensorParams {
    fn default() -> Self {
        Self {
            max_range_m: 1500.0,
            min_depression_deg: 10.0,
            pd_max: 0.95,
            sigma_base_m: 3.0,
            sigma_per_m: 0.01,
        }
    }
}

impl SensorParams {
    pub fn validate(&self) -> Result<(), String> {
        for (name, value) in [
            ("max_range_m", self.max_range_m),
            ("sigma_base_m", self.sigma_base_m),
        ] {
            if !(value.is_finite() && value > 0.0) {
                return Err(format!("sensor.{name} must be positive, found {value}"));
            }
        }
        if !(self.sigma_per_m.is_finite() && self.sigma_per_m >= 0.0) {
            return Err(format!(
                "sensor.sigma_per_m must be non-negative, found {}",
                self.sigma_per_m
            ));
        }
        if !(self.pd_max > 0.0 && self.pd_max <= 1.0) {
            return Err(format!(
                "sensor.pd_max must be in (0, 1], found {}",
                self.pd_max
            ));
        }
        if !(self.min_depression_deg >= 0.0 && self.min_depression_deg < 90.0) {
            return Err(format!(
                "sensor.min_depression_deg must be in [0, 90), found {}",
                self.min_depression_deg
            ));
        }
        Ok(())
    }

    /// Detection probability at slant range `r`; zero outside `[0, R]`.
    pub fn pd(&self, r: f64) -> f64 {
        if !(r >= 0.0 && r <= self.max_range_m) {
            return 0.0;
        }
        let x = r / self.max_range_m;
        self.pd_max * (1.0 - x * x)
    }

    /// Per-axis position noise at slant range `r`, m.
    pub fn sigma(&self, r: f64) -> f64 {
        self.sigma_base_m + self.sigma_per_m * r
    }

    /// Sine of the minimum depression angle.
    pub fn min_depression_sin(&self) -> f64 {
        libm::sin(self.min_depression_deg * (PI / 180.0))
    }
}

/// Tracking and fusion parameters (spec §6.2–6.3).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct TrackingParams {
    /// Continuous white-noise-acceleration spectral density per axis, m²/s³.
    pub process_noise: f64,
    /// Per-axis velocity standard deviation of a track born from one detection, m/s.
    pub initial_speed_sd: f64,
    /// Chi-square gate on the 2-dof position Mahalanobis distance (99.9 %).
    pub gate: f64,
    /// Chi-square threshold on the 4-dof state distance below which two local tracks merge (95 %).
    pub merge_gate: f64,
    /// A tentative track is confirmed by `confirm_hits` detections within its first
    /// `confirm_window` sensing opportunities, and deleted when it cannot reach them.
    pub confirm_hits: u8,
    pub confirm_window: u8,
    /// A drone drops a track with no contributing measurement for this long, s.
    pub drone_drop_s: f64,
    /// The ground station drops a track with no contributing measurement for this long, s.
    pub station_drop_s: f64,
    /// Seconds between one drone's track reports (2 Hz).
    pub report_period_s: f64,
}

impl Default for TrackingParams {
    fn default() -> Self {
        Self {
            process_noise: 10.0,
            initial_speed_sd: 15.0,
            gate: 13.8155,
            merge_gate: 9.4877,
            confirm_hits: 2,
            confirm_window: 3,
            drone_drop_s: 15.0,
            station_drop_s: 30.0,
            report_period_s: 0.5,
        }
    }
}

impl TrackingParams {
    pub fn validate(&self) -> Result<(), String> {
        for (name, value) in [
            ("process_noise", self.process_noise),
            ("initial_speed_sd", self.initial_speed_sd),
            ("gate", self.gate),
            ("merge_gate", self.merge_gate),
            ("drone_drop_s", self.drone_drop_s),
            ("station_drop_s", self.station_drop_s),
            ("report_period_s", self.report_period_s),
        ] {
            if !(value.is_finite() && value > 0.0) {
                return Err(format!("tracking.{name} must be positive, found {value}"));
            }
        }
        if !(1 <= self.confirm_hits
            && self.confirm_hits <= self.confirm_window
            && self.confirm_window <= 8)
        {
            return Err(format!(
                "tracking.confirm_hits and tracking.confirm_window must satisfy \
                 1 <= hits <= window <= 8, found {} and {}",
                self.confirm_hits, self.confirm_window
            ));
        }
        Ok(())
    }

    /// Ticks between one drone's reports, at least one.
    pub fn report_period_ticks(&self, dt: f64) -> u64 {
        (self.report_period_s / dt).round().max(1.0) as u64
    }

    /// A duration in seconds as whole ticks, at least one.
    pub fn ticks(seconds: f64, dt: f64) -> u64 {
        (seconds / dt).round().max(1.0) as u64
    }
}
```

In `crates/skein-model/src/sensor.rs`, insert above the tests:
```rust
//! Sensor geometry shared by the engine, which senses truth, and by decision code, which predicts
//! where its own sensor could see. Detections carry no vehicle identity (spec §6.1).

use crate::geom::{Vec2, Vec3};
use crate::params::SensorParams;
use crate::terrain::Terrain;
use serde::{Deserialize, Serialize};

/// Height above the ground of the point on a vehicle that the sensor must see, m.
pub const TARGET_HEIGHT_M: f64 = 2.0;

/// One detection: a ground-plane position with its covariance, m and m².
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Detection {
    pub tick: u64,
    pub pos: Vec2,
    pub cov: [[f64; 2]; 2],
}

/// The slant range from `sensor` to a vehicle standing at `ground` when the vehicle is inside the
/// field of regard (range and depression angle) and terrain does not hide it; `None` otherwise.
pub fn observable(p: &SensorParams, terrain: &Terrain, sensor: Vec3, ground: Vec2) -> Option<f64> {
    if (sensor.horiz() - ground).norm() > p.max_range_m {
        return None;
    }
    let target = ground.with_up(terrain.height_at(ground) + TARGET_HEIGHT_M);
    let slant = (sensor - target).norm();
    if slant > p.max_range_m || sensor.u - target.u < slant * p.min_depression_sin() {
        return None;
    }
    terrain.line_of_sight(sensor, target).then_some(slant)
}

/// Order detections by position (east, then north) with a total order on `f64`, so the order of a
/// drone's detection list reveals nothing about which vehicle produced which detection.
pub fn sort_detections(list: &mut [Detection]) {
    list.sort_by(|a, b| {
        a.pos
            .e
            .total_cmp(&b.pos.e)
            .then(a.pos.n.total_cmp(&b.pos.n))
    });
}
```

In `crates/skein-model/src/msg.rs`, replace everything above the test module with:
```rust
//! Messages between participants and operator inputs. All information moves as messages.

use crate::geom::{Vec2, Vec3};
use serde::{Deserialize, Serialize};

pub type NodeId = u32;

/// The ground station is node 0; drones are nodes 1..=N.
pub const GROUND_STATION: NodeId = 0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Dest {
    Broadcast,
    Node(NodeId),
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct PatrolArea {
    pub center: Vec2,
    pub radius: f64,
}

/// A track's identity: the node that created it and that node's sequence number. The derived
/// order compares `origin`, then `seq`; when two tracks merge, the lower identity survives
/// (spec §6.3).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct TrackId {
    pub origin: NodeId,
    pub seq: u32,
}

/// One node's estimate of one track (spec §6.3).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TrackReport {
    pub id: TrackId,
    /// `[e, n, ve, vn]` at the enclosing message's `sent_tick`, m and m/s.
    pub state: [f64; 4],
    /// Covariance of `state`.
    pub cov: [[f64; 4]; 4],
    /// Tick of the latest measurement that contributed to the estimate.
    pub meas_tick: u64,
    /// The drone whose tracker produced the estimate.
    pub source: NodeId,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Payload {
    /// A drone's own-state report at 1 Hz. The operator's picture of its fleet comes only from these.
    Heartbeat { pos: Vec3, vel: Vec3 },
    /// Operator intent relayed by the ground station. Higher `seq` supersedes lower.
    PatrolArea { area: PatrolArea, seq: u64 },
    /// A confirmed track, broadcast at 2 Hz by drones that are observing it.
    TrackReport(TrackReport),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Message {
    pub from: NodeId,
    pub to: Dest,
    pub sent_tick: u64,
    pub payload: Payload,
}

/// Operator commands. Serialized as serde's externally tagged JSON, which the web app mirrors:
/// `{"SetPatrolArea":{"center":{"e":1.0,"n":2.0},"radius":3.0}}`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum OperatorInput {
    SetPatrolArea(PatrolArea),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ScheduledInput {
    pub tick: u64,
    pub input: OperatorInput,
}
```

In `crates/skein-model/src/rng.rs`, append two streams to `Stream` (never renumber the others):
```rust
    DroneLaunch = 5,
    SensorDetect = 6,
    SensorNoise = 7,
    Autonomy = 100,
```

In `crates/skein-model/src/view.rs`:
- replace `use crate::params::DroneParams;` with `use crate::params::{DroneParams, SensorParams, TrackingParams};` and add `use crate::sensor::Detection;` after `use crate::roads::RoadGraph;`;
- in `LocalView`, replace
```rust
    /// Messages delivered to this drone this tick.
    pub inbox: &'a [Message],
    pub map: PublicMap<'a>,
    pub mission: &'a MissionPublic,
    pub params: &'a DroneParams,
    pub rng_key: AgentKey,
```
with
```rust
    /// Messages delivered to this drone this tick.
    pub inbox: &'a [Message],
    /// This drone's own detections this tick, in position order (spec §6.1).
    pub observations: &'a [Detection],
    pub map: PublicMap<'a>,
    pub mission: &'a MissionPublic,
    pub params: &'a DroneParams,
    pub sensor: &'a SensorParams,
    pub tracking: &'a TrackingParams,
    pub rng_key: AgentKey,
```
- in `StationView`, add after `pub mission: &'a MissionPublic,`:
```rust
    pub tracking: &'a TrackingParams,
```

- [ ] **Step 4: Carry the parameters through the scenario and the tick loop**

In `crates/skein-engine/src/scenario.rs`, replace `use skein_model::params::DroneParams;` with `use skein_model::params::{DroneParams, SensorParams, TrackingParams};`, add two fields after `pub drone: DroneParams,`:
```rust
    #[serde(default)]
    pub sensor: SensorParams,
    #[serde(default)]
    pub tracking: TrackingParams,
```
and replace the last line of `validate`, `s.drone.validate().map_err(ScenarioError::Invalid)`, with:
```rust
        s.drone.validate().map_err(ScenarioError::Invalid)?;
        s.sensor.validate().map_err(ScenarioError::Invalid)?;
        s.tracking.validate().map_err(ScenarioError::Invalid)
```

In `crates/skein-engine/src/testworld.rs`, replace `use skein_model::params::DroneParams;` with `use skein_model::params::{DroneParams, SensorParams, TrackingParams};` and, in the `Scenario` literal, replace `drone: DroneParams::default(),` with:
```rust
        drone: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
```

In `crates/skein-engine/src/sim.rs`, in `step`, replace
```rust
        let params = &bundle.scenario.drone;
        let seed = self.state.seed;
```
with
```rust
        let params = &bundle.scenario.drone;
        let sensor = &bundle.scenario.sensor;
        let tracking = &bundle.scenario.tracking;
        let seed = self.state.seed;
```
In the `LocalView` literal, replace
```rust
                inbox: &self.inboxes[d.id as usize],
                map,
                mission: &self.mission,
                params,
                rng_key: d.rng_key,
```
with (sensing arrives in Task 8; until then drones see nothing)
```rust
                inbox: &self.inboxes[d.id as usize],
                observations: &[],
                map,
                mission: &self.mission,
                params,
                sensor,
                tracking,
                rng_key: d.rng_key,
```
and in the `StationView` literal add `tracking,` after `mission: &self.mission,`.

In `crates/skein-autonomy/tests/brains.rs`:
- replace `use skein_model::params::DroneParams;` with `use skein_model::params::{DroneParams, SensorParams, TrackingParams};`;
- add `sensor: SensorParams,` and `tracking: TrackingParams,` to `struct World` after `params: DroneParams,`, and `sensor: SensorParams::default(),` and `tracking: TrackingParams::default(),` after `params: DroneParams::default(),` in `world()`;
- in `view()`, add `observations: &[],` after `inbox,`, and `sensor: &w.sensor,` and `tracking: &w.tracking,` after `params: &w.params,`;
- in the `StationView` literal of `station_keeps_the_newest_heartbeat_and_relays_operator_intent`, add `tracking: &w.tracking,` after `mission: &w.mission,`;
- the `match o.payload` in that test must stay exhaustive: add the arm
```rust
            Payload::TrackReport(_) => panic!("station sends no track reports"),
```

- [ ] **Step 5: Regenerate the committed test world**

The test world's scenario file is serialized from the `Scenario` struct, so it gains `sensor` and `tracking` sections.

Run:
```bash
cargo run -q -p skein-cli -- gen-test-tile --out scenarios
git status --short scenarios
```
Expected: four `wrote …` lines, and only ` M scenarios/test-ridges.json` changed (it now ends with the `sensor` and `tracking` sections at their defaults). `scenarios/valley-watch-m0.json` is hand-written and keeps loading with defaults.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `cargo test --workspace`
Expected: PASS, including 5 new `params` tests, 4 `sensor` tests, 2 new `msg` tests and `sensor_and_tracking_sections_are_optional_and_strict`. Digests are unchanged: `SimState` did not change.

- [ ] **Step 7: Lint, check parity, commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
python tools/check_boundary.py
bash tools/parity/parity.sh
git add crates/skein-model/src/params.rs crates/skein-model/src/sensor.rs crates/skein-model/src/msg.rs crates/skein-model/src/view.rs crates/skein-model/src/rng.rs crates/skein-model/src/lib.rs crates/skein-engine/src/scenario.rs crates/skein-engine/src/testworld.rs crates/skein-engine/src/sim.rs crates/skein-autonomy/tests/brains.rs scenarios/test-ridges.json
git commit -m "feat(model): add sensor and tracking parameters, detections and track reports"
```
Expected: clippy clean, `information boundary ok`, two `parity ok` lines.

---

### Task 2: Fixed-size linear algebra and chi-square bounds

**Files:**
- Create: `crates/skein-model/src/linalg.rs`, `crates/skein-model/src/stats.rs`
- Modify: `crates/skein-model/src/lib.rs`

**Interfaces:**
- Produces:
  - `linalg::{Vector<N>, Matrix<N>, Vec4, Mat2, Mat4}` (row-major arrays) and `zeros, identity, diag, add, sub, scale, mul, transpose, mul_vec, vec_add, vec_sub, trace, symmetrize`, `top_left(&Mat4) -> Mat2` (position block), `cholesky(&Matrix<N>) -> Option<Matrix<N>>` (lower factor; `None` unless positive definite), `spd_inverse(&Matrix<N>) -> Option<Matrix<N>>` (exactly symmetric), `spd_inverse_trace(&Matrix<N>) -> Option<f64>`, `mahalanobis2(&Vector<N>, &Matrix<N>) -> Option<f64>`.
  - `stats::{Z_975, chi_square_quantile(dof, z) -> f64, mean_bounds_95(dof, samples) -> (f64, f64)}`.

Every operation uses only `+ − × ÷ sqrt` in a fixed order, so native and WASM agree bit for bit (spec §5.4). Inverses go through Cholesky because every matrix inverted in this plan is a covariance.

- [ ] **Step 1: Write the failing tests**

Create `crates/skein-model/src/linalg.rs` with only its tests:
```rust
#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    fn close<const N: usize>(a: &Matrix<N>, b: &Matrix<N>, tol: f64) -> bool {
        (0..N).all(|i| (0..N).all(|j| (a[i][j] - b[i][j]).abs() <= tol))
    }

    #[test]
    fn products_transposes_and_traces() {
        let a = [[1.0, 2.0], [3.0, 4.0]];
        let b = [[0.0, 1.0], [1.0, 0.0]];
        assert_eq!(mul(&a, &b), [[2.0, 1.0], [4.0, 3.0]]);
        assert_eq!(transpose(&a), [[1.0, 3.0], [2.0, 4.0]]);
        assert_eq!(trace(&a), 5.0);
        assert_eq!(mul_vec(&a, &[1.0, 1.0]), [3.0, 7.0]);
        assert_eq!(add(&a, &b), [[1.0, 3.0], [4.0, 4.0]]);
        assert_eq!(sub(&a, &a), zeros::<2>());
        assert_eq!(scale(&identity::<2>(), 3.0), diag([3.0, 3.0]));
        assert_eq!(symmetrize(&a), [[1.0, 2.5], [2.5, 4.0]]);
    }

    #[test]
    fn cholesky_and_inverse_of_known_matrices() {
        let a = [[4.0, 2.0], [2.0, 3.0]];
        let l = cholesky(&a).unwrap();
        assert!(close(&l, &[[2.0, 0.0], [1.0, 2.0f64.sqrt()]], 1e-15));
        let inv = spd_inverse(&a).unwrap();
        assert!(close(&inv, &[[0.375, -0.25], [-0.25, 0.5]], 1e-15));
        assert!((spd_inverse_trace(&a).unwrap() - 0.875).abs() < 1e-15);
        // dᵀ a⁻¹ d for d = (1, 2): 0.375 − 1.0 + 2.0.
        assert!((mahalanobis2(&[1.0, 2.0], &a).unwrap() - 1.375).abs() < 1e-15);

        let d = diag([1.0, 4.0, 9.0, 16.0]);
        assert_eq!(cholesky(&d).unwrap(), diag([1.0, 2.0, 3.0, 4.0]));
        assert!(close(
            &spd_inverse(&d).unwrap(),
            &diag([1.0, 0.25, 1.0 / 9.0, 0.0625]),
            1e-16
        ));
    }

    #[test]
    fn rejects_matrices_that_are_not_positive_definite() {
        assert!(cholesky(&[[1.0, 2.0], [2.0, 1.0]]).is_none());
        assert!(cholesky(&zeros::<4>()).is_none());
        assert!(spd_inverse(&[[f64::NAN, 0.0], [0.0, 1.0]]).is_none());
        assert!(mahalanobis2(&[1.0, 1.0], &[[-1.0, 0.0], [0.0, 1.0]]).is_none());
    }

    fn spd4(b: [f64; 16]) -> Mat4 {
        let mut m = zeros::<4>();
        for i in 0..4 {
            for j in 0..4 {
                m[i][j] = b[i * 4 + j];
            }
        }
        // bᵀ b + I/2 is symmetric positive definite and well conditioned for entries in [-1, 1].
        add(&mul(&transpose(&m), &m), &scale(&identity::<4>(), 0.5))
    }

    proptest! {
        #[test]
        fn inverse_times_matrix_is_the_identity(b in proptest::array::uniform16(-1.0f64..1.0)) {
            let a = spd4(b);
            let inv = spd_inverse(&a).unwrap();
            prop_assert!(close(&mul(&a, &inv), &identity::<4>(), 1e-9));
            prop_assert_eq!(inv, transpose(&inv));
            let t = spd_inverse_trace(&a).unwrap();
            prop_assert!((t - trace(&inv)).abs() <= 1e-9 * t.abs().max(1.0));
            let d = [b[0], b[5], b[10], b[15]];
            let direct = {
                let v = mul_vec(&inv, &d);
                d[0] * v[0] + d[1] * v[1] + d[2] * v[2] + d[3] * v[3]
            };
            prop_assert!((mahalanobis2(&d, &a).unwrap() - direct).abs() <= 1e-9);
        }
    }
}
```

Create `crates/skein-model/src/stats.rs` with only its tests:
```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quantiles_match_tables() {
        // Exact values from chi-square tables.
        for (dof, z, exact) in [
            (10.0, Z_975, 20.483),
            (10.0, -Z_975, 3.247),
            (100.0, Z_975, 129.561),
            (100.0, -Z_975, 74.222),
        ] {
            let q = chi_square_quantile(dof, z);
            assert!((q - exact).abs() < 0.05, "dof {dof}, z {z}: {q} vs {exact}");
        }
    }

    #[test]
    fn mean_bounds_narrow_around_the_dof_as_samples_grow() {
        let (lo, hi) = mean_bounds_95(4.0, 600);
        assert!(
            (lo - 3.777).abs() < 0.002 && (hi - 4.229).abs() < 0.002,
            "{lo} {hi}"
        );
        let (lo, hi) = mean_bounds_95(2.0, 10_000);
        assert!(lo < 2.0 && hi > 2.0 && hi - lo < 0.08, "{lo} {hi}");
    }
}
```

In `crates/skein-model/src/lib.rs`, add `pub mod linalg;` after `pub mod geom;` and `pub mod stats;` after `pub mod sensor;`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-model`
Expected: FAIL to compile (`cholesky`, `spd_inverse`, `mean_bounds_95` … not found).

- [ ] **Step 3: Implement**

In `crates/skein-model/src/linalg.rs`, insert above the tests:
```rust
//! Small fixed-size linear algebra for estimation. Matrices are row-major arrays and every
//! operation uses only IEEE `+ − × ÷ sqrt` in a fixed order, so native and WASM builds agree bit
//! for bit (spec §5.4). Inverses are for symmetric positive-definite matrices (covariances) and
//! go through a Cholesky factorization.
#![allow(
    clippy::needless_range_loop,
    reason = "index loops mirror the matrix formulas"
)]

pub type Vector<const N: usize> = [f64; N];
pub type Matrix<const N: usize> = [[f64; N]; N];
pub type Vec4 = Vector<4>;
pub type Mat2 = Matrix<2>;
pub type Mat4 = Matrix<4>;

pub fn zeros<const N: usize>() -> Matrix<N> {
    [[0.0; N]; N]
}

pub fn identity<const N: usize>() -> Matrix<N> {
    let mut m = zeros::<N>();
    for i in 0..N {
        m[i][i] = 1.0;
    }
    m
}

pub fn diag<const N: usize>(d: [f64; N]) -> Matrix<N> {
    let mut m = zeros::<N>();
    for i in 0..N {
        m[i][i] = d[i];
    }
    m
}

pub fn add<const N: usize>(a: &Matrix<N>, b: &Matrix<N>) -> Matrix<N> {
    let mut m = zeros::<N>();
    for i in 0..N {
        for j in 0..N {
            m[i][j] = a[i][j] + b[i][j];
        }
    }
    m
}

pub fn sub<const N: usize>(a: &Matrix<N>, b: &Matrix<N>) -> Matrix<N> {
    let mut m = zeros::<N>();
    for i in 0..N {
        for j in 0..N {
            m[i][j] = a[i][j] - b[i][j];
        }
    }
    m
}

pub fn scale<const N: usize>(a: &Matrix<N>, k: f64) -> Matrix<N> {
    let mut m = zeros::<N>();
    for i in 0..N {
        for j in 0..N {
            m[i][j] = a[i][j] * k;
        }
    }
    m
}

pub fn mul<const N: usize>(a: &Matrix<N>, b: &Matrix<N>) -> Matrix<N> {
    let mut m = zeros::<N>();
    for i in 0..N {
        for j in 0..N {
            let mut s = 0.0;
            for k in 0..N {
                s += a[i][k] * b[k][j];
            }
            m[i][j] = s;
        }
    }
    m
}

pub fn transpose<const N: usize>(a: &Matrix<N>) -> Matrix<N> {
    let mut m = zeros::<N>();
    for i in 0..N {
        for j in 0..N {
            m[i][j] = a[j][i];
        }
    }
    m
}

pub fn mul_vec<const N: usize>(a: &Matrix<N>, v: &Vector<N>) -> Vector<N> {
    let mut out = [0.0; N];
    for i in 0..N {
        let mut s = 0.0;
        for k in 0..N {
            s += a[i][k] * v[k];
        }
        out[i] = s;
    }
    out
}

pub fn vec_add<const N: usize>(a: &Vector<N>, b: &Vector<N>) -> Vector<N> {
    let mut out = [0.0; N];
    for i in 0..N {
        out[i] = a[i] + b[i];
    }
    out
}

pub fn vec_sub<const N: usize>(a: &Vector<N>, b: &Vector<N>) -> Vector<N> {
    let mut out = [0.0; N];
    for i in 0..N {
        out[i] = a[i] - b[i];
    }
    out
}

pub fn trace<const N: usize>(a: &Matrix<N>) -> f64 {
    let mut s = 0.0;
    for i in 0..N {
        s += a[i][i];
    }
    s
}

/// `(a + aᵀ) / 2`: removes the asymmetry that rounding leaves in a covariance.
pub fn symmetrize<const N: usize>(a: &Matrix<N>) -> Matrix<N> {
    let mut m = zeros::<N>();
    for i in 0..N {
        for j in 0..N {
            m[i][j] = 0.5 * (a[i][j] + a[j][i]);
        }
    }
    m
}

/// The upper-left 2 × 2 block: the position covariance of a `[e, n, ve, vn]` state.
pub fn top_left(a: &Mat4) -> Mat2 {
    [[a[0][0], a[0][1]], [a[1][0], a[1][1]]]
}

/// Lower-triangular `L` with `L Lᵀ = a`, or `None` unless `a` is symmetric positive definite
/// (only the lower triangle of `a` is read).
pub fn cholesky<const N: usize>(a: &Matrix<N>) -> Option<Matrix<N>> {
    let mut l = zeros::<N>();
    for j in 0..N {
        let mut d = a[j][j];
        for k in 0..j {
            d -= l[j][k] * l[j][k];
        }
        if !(d.is_finite() && d > 0.0) {
            return None;
        }
        let ljj = d.sqrt();
        l[j][j] = ljj;
        for i in (j + 1)..N {
            let mut s = a[i][j];
            for k in 0..j {
                s -= l[i][k] * l[j][k];
            }
            l[i][j] = s / ljj;
        }
    }
    Some(l)
}

/// Inverse of a lower-triangular matrix with a non-zero diagonal, by forward substitution.
fn lower_inverse<const N: usize>(l: &Matrix<N>) -> Matrix<N> {
    let mut inv = zeros::<N>();
    for i in 0..N {
        inv[i][i] = 1.0 / l[i][i];
        for j in 0..i {
            let mut s = 0.0;
            for k in j..i {
                s -= l[i][k] * inv[k][j];
            }
            inv[i][j] = s / l[i][i];
        }
    }
    inv
}

/// Inverse of a symmetric positive-definite matrix: `a⁻¹ = L⁻ᵀ L⁻¹`. The result is exactly
/// symmetric.
pub fn spd_inverse<const N: usize>(a: &Matrix<N>) -> Option<Matrix<N>> {
    let m = lower_inverse(&cholesky(a)?);
    let mut inv = zeros::<N>();
    for i in 0..N {
        for j in 0..=i {
            let mut s = 0.0;
            for k in i..N {
                s += m[k][i] * m[k][j];
            }
            inv[i][j] = s;
            inv[j][i] = s;
        }
    }
    Some(inv)
}

/// `trace(a⁻¹)` for a symmetric positive-definite matrix without forming the inverse: the sum of
/// the squared entries of `L⁻¹`.
pub fn spd_inverse_trace<const N: usize>(a: &Matrix<N>) -> Option<f64> {
    let m = lower_inverse(&cholesky(a)?);
    let mut s = 0.0;
    for i in 0..N {
        for j in 0..=i {
            s += m[i][j] * m[i][j];
        }
    }
    Some(s)
}

/// Squared Mahalanobis distance `dᵀ s⁻¹ d` for a symmetric positive-definite `s`.
pub fn mahalanobis2<const N: usize>(d: &Vector<N>, s: &Matrix<N>) -> Option<f64> {
    let l = cholesky(s)?;
    let mut y = [0.0; N];
    let mut sum = 0.0;
    for i in 0..N {
        let mut v = d[i];
        for k in 0..i {
            v -= l[i][k] * y[k];
        }
        y[i] = v / l[i][i];
        sum += y[i] * y[i];
    }
    Some(sum)
}
```

In `crates/skein-model/src/stats.rs`, insert above the tests:
```rust
//! Chi-square bounds for consistency tests of estimators (NEES, NIS).

/// Standard normal quantile at 0.975: the half-width of a two-sided 95 % interval.
pub const Z_975: f64 = 1.959_963_984_540_054;

/// Chi-square quantile with `dof` degrees of freedom at the standard normal quantile `z`
/// (Wilson–Hilferty; within 0.05 of the exact value for `dof` ≥ 10).
pub fn chi_square_quantile(dof: f64, z: f64) -> f64 {
    let a = 2.0 / (9.0 * dof);
    let t = 1.0 - a + z * a.sqrt();
    dof * t * t * t
}

/// Two-sided 95 % bounds on the mean of `samples` independent chi-square values with `dof`
/// degrees of freedom each: the sum is chi-square with `dof · samples` degrees of freedom.
pub fn mean_bounds_95(dof: f64, samples: u64) -> (f64, f64) {
    let n = samples as f64;
    let k = dof * n;
    (
        chi_square_quantile(k, -Z_975) / n,
        chi_square_quantile(k, Z_975) / n,
    )
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-model`
Expected: PASS, including 4 `linalg` tests (one a proptest over random well-conditioned 4 × 4 matrices) and 2 `stats` tests.

- [ ] **Step 5: Lint, commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/skein-model/src/linalg.rs crates/skein-model/src/stats.rs crates/skein-model/src/lib.rs
git commit -m "feat(model): add fixed-size linear algebra and chi-square bounds"
```

---

### Task 3: Constant-velocity Kalman filter

**Files:**
- Create: `crates/skein-autonomy/src/track/mod.rs`, `crates/skein-autonomy/src/track/kf.rs`
- Modify: `crates/skein-autonomy/src/lib.rs`

**Interfaces:**
- Consumes: `linalg::{Mat2, Mat4, Vec4, add, mul, transpose, mul_vec, symmetrize, top_left, spd_inverse, mahalanobis2, identity, zeros, cholesky}`, `stats::mean_bounds_95`, `rng::{draw, normal, unit, Stream}` (tests only).
- Produces: `skein_autonomy::track::kf::{Estimate { x: Vec4, p: Mat4 } (Copy, serde) + pos() + vel() + pos_cov(), initiate(z: Vec2, r: &Mat2, speed_sd) -> Estimate, transition(dt) -> Mat4, process_noise(q, dt) -> Mat4, predict(&Estimate, q, dt) -> Estimate, Innovation { y, s, d2 }, innovation(&Estimate, z, &Mat2) -> Option<Innovation>, update(&Estimate, z, &Mat2) -> Option<(Estimate, f64 /* NIS */)>}`.

The state is `[e, n, ve, vn]`; process noise is continuous white-noise acceleration with spectral density `q` per axis (Bar-Shalom, Li and Kirubarajan, *Estimation with Applications to Tracking and Navigation*, §6.2); the update uses the Joseph form so the covariance stays symmetric positive definite under rounding. The choice `q = 10 m²/s³` is justified by a test: M0 vehicles change velocity instantly at road nodes and dead ends, and the filter must hold them through it.

- [ ] **Step 1: Write the failing tests**

Create `crates/skein-autonomy/src/track/mod.rs`:
```rust
//! Perception: per-drone tracking (spec §6.2) and track-to-track fusion (§6.3).

pub mod kf;
```

Create `crates/skein-autonomy/src/track/kf.rs` with only its tests:
```rust
#[cfg(test)]
mod tests {
    use super::*;
    use skein_model::rng::{Stream, draw, normal, unit};
    use skein_model::stats::mean_bounds_95;

    const DT: f64 = 0.1;
    const Q: f64 = 10.0;
    const GATE: f64 = 13.8155;

    fn close(a: &Mat4, b: &Mat4, tol: f64) -> bool {
        (0..4).all(|i| (0..4).all(|j| (a[i][j] - b[i][j]).abs() <= tol))
    }

    /// One standard normal draw for test run `run`, component `c`, tick `k`.
    fn gauss(run: u64, c: u64, k: u64) -> f64 {
        normal(
            draw(run, Stream::Autonomy, c, k, 0),
            draw(run, Stream::Autonomy, c, k, 1),
        )
    }

    #[test]
    fn prediction_moves_the_state_and_adds_process_noise() {
        let est = Estimate {
            x: [0.0, 0.0, 2.0, -1.0],
            p: linalg::identity::<4>(),
        };
        let p = predict(&est, 3.0, 2.0);
        assert_eq!(p.x, [4.0, -2.0, 2.0, -1.0]);
        // Position: 1 + dt²·1 + q·dt³/3 = 1 + 4 + 8; position–velocity: dt + q·dt²/2 = 2 + 6;
        // velocity: 1 + q·dt = 7.
        assert_eq!(
            p.p,
            [
                [13.0, 0.0, 8.0, 0.0],
                [0.0, 13.0, 0.0, 8.0],
                [8.0, 0.0, 7.0, 0.0],
                [0.0, 8.0, 0.0, 7.0],
            ]
        );
    }

    #[test]
    fn two_short_predictions_equal_one_long_one() {
        let est = Estimate {
            x: [10.0, -4.0, 3.0, 1.5],
            p: [
                [9.0, 1.0, 2.0, 0.5],
                [1.0, 8.0, 0.3, 1.8],
                [2.0, 0.3, 4.0, 0.2],
                [0.5, 1.8, 0.2, 3.0],
            ],
        };
        let twice = predict(&predict(&est, Q, DT), Q, DT);
        let once = predict(&est, Q, 2.0 * DT);
        assert!(close(&twice.p, &once.p, 1e-12));
        assert!((0..4).all(|i| (twice.x[i] - once.x[i]).abs() < 1e-12));
    }

    #[test]
    fn an_update_matches_the_hand_computed_result() {
        let est = Estimate {
            x: [0.0; 4],
            p: linalg::diag([4.0, 4.0, 1.0, 1.0]),
        };
        let r = linalg::diag([4.0, 4.0]);
        let (post, nis) = update(&est, Vec2::new(2.0, 0.0), &r).unwrap();
        // S = 8 I, K = [0.5 I; 0], so x = (1, 0) and the position variance halves.
        assert!((post.x[0] - 1.0).abs() < 1e-12 && post.x[1].abs() < 1e-12);
        assert!(close(&post.p, &linalg::diag([2.0, 2.0, 1.0, 1.0]), 1e-12));
        assert!((nis - 0.5).abs() < 1e-12);
    }

    #[test]
    fn a_new_track_starts_at_the_detection_with_a_wide_velocity_prior() {
        let r = [[9.0, 1.0], [1.0, 16.0]];
        let e = initiate(Vec2::new(5.0, 6.0), &r, 15.0);
        assert_eq!(e.x, [5.0, 6.0, 0.0, 0.0]);
        assert_eq!(e.pos_cov(), r);
        assert_eq!((e.p[2][2], e.p[3][3], e.p[0][2]), (225.0, 225.0, 0.0));
    }

    /// When the truth moves exactly as the filter assumes, NEES and NIS must be chi-square
    /// distributed: the textbook consistency check (Bar-Shalom, Li and Kirubarajan, §5.4).
    #[test]
    fn the_filter_is_consistent_when_the_truth_follows_its_model() {
        let sigma = 6.0;
        let r = linalg::diag([sigma * sigma; 2]);
        let q_chol = linalg::cholesky(&process_noise(Q, DT)).unwrap();
        let (mut nees_sum, mut nees_n) = (0.0, 0u64);
        let (mut nis_sum, mut nis_n) = (0.0, 0u64);
        for run in 0..100u64 {
            let mut truth = [0.0, 0.0, 15.0, 5.0];
            let z0 = Vec2::new(sigma * gauss(run, 10, 0), sigma * gauss(run, 11, 0));
            let mut est = initiate(z0, &r, 15.0);
            for k in 1..=300u64 {
                let w = [
                    gauss(run, 0, k),
                    gauss(run, 1, k),
                    gauss(run, 2, k),
                    gauss(run, 3, k),
                ];
                truth = linalg::vec_add(
                    &linalg::mul_vec(&transition(DT), &truth),
                    &linalg::mul_vec(&q_chol, &w),
                );
                est = predict(&est, Q, DT);
                let z = Vec2::new(
                    truth[0] + sigma * gauss(run, 10, k),
                    truth[1] + sigma * gauss(run, 11, k),
                );
                let (post, nis) = update(&est, z, &r).unwrap();
                est = post;
                if k >= 20 {
                    nis_sum += nis;
                    nis_n += 1;
                }
                if k % 50 == 0 {
                    let e = linalg::vec_sub(&est.x, &truth);
                    nees_sum += linalg::mahalanobis2(&e, &est.p).unwrap();
                    nees_n += 1;
                }
            }
        }
        let nees = nees_sum / nees_n as f64;
        let (lo, hi) = mean_bounds_95(4.0, nees_n);
        assert!(lo <= nees && nees <= hi, "NEES {nees} outside [{lo}, {hi}]");
        let nis = nis_sum / nis_n as f64;
        let (lo, hi) = mean_bounds_95(2.0, nis_n);
        assert!(lo <= nis && nis <= hi, "NIS {nis} outside [{lo}, {hi}]");
    }

    /// Runs of a vehicle that drives east at `speed` and at tick 300 turns instantly (the M0
    /// vehicle model changes velocity instantly at road nodes). Returns how many of `runs` runs
    /// keep every later detection inside the gate for all but isolated ticks.
    fn holds_through(turn: fn(f64) -> Vec2, q: f64, sigma: f64, runs: u64) -> u64 {
        let r = linalg::diag([sigma * sigma; 2]);
        let speed = 18.0;
        let mut held = 0;
        for run in 0..runs {
            let mut pos = Vec2::ZERO;
            let mut est = initiate(pos, &r, 15.0);
            let mut misses = 0;
            let mut worst = 0;
            for k in 1..600u64 {
                let vel = if k < 300 {
                    Vec2::new(speed, 0.0)
                } else {
                    turn(speed)
                };
                pos += vel * DT;
                est = predict(&est, q, DT);
                if unit(draw(run, Stream::Autonomy, 20, k, 0)) >= 0.9 {
                    continue;
                }
                let z = Vec2::new(
                    pos.e + sigma * gauss(run, 10, k),
                    pos.n + sigma * gauss(run, 11, k),
                );
                if innovation(&est, z, &r).unwrap().d2 > GATE {
                    misses += 1;
                    worst = worst.max(misses);
                } else {
                    misses = 0;
                    est = update(&est, z, &r).unwrap().0;
                }
            }
            if worst < 5 {
                held += 1;
            }
        }
        held
    }

    /// The reason for `process_noise` = 10 m²/s³ with a 99.9 % gate: the filter must hold a vehicle
    /// through the M0 truth model's instantaneous turns, stops and dead-end U-turns at the
    /// closest-range noise (σ = 6 m at 300 m), where the gate is tightest.
    #[test]
    fn default_tuning_holds_vehicles_through_instant_maneuvers() {
        let uturn = |v: f64| Vec2::new(-v, 0.0);
        let right_angle = |v: f64| Vec2::new(0.0, v);
        let stop = |_: f64| Vec2::ZERO;
        assert_eq!(holds_through(right_angle, Q, 6.0, 40), 40);
        assert_eq!(holds_through(stop, Q, 6.0, 40), 40);
        let u = holds_through(uturn, Q, 6.0, 40);
        assert!(u >= 36, "held through {u} of 40 U-turns");
        // A quieter filter loses most U-turns: the tuning is not arbitrary.
        let quiet = holds_through(uturn, 2.0, 6.0, 40);
        assert!(quiet < u, "q = 2 held {quiet}, q = 10 held {u}");
    }
}
```

In `crates/skein-autonomy/src/lib.rs`, add `pub mod track;` after `pub mod station;`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-autonomy --lib`
Expected: FAIL to compile (`Estimate`, `predict`, `update`, `initiate` not found).

- [ ] **Step 3: Implement the filter**

In `crates/skein-autonomy/src/track/kf.rs`, insert above the tests:
```rust
//! Four-state constant-velocity Kalman filter over `[e, n, ve, vn]` with continuous
//! white-noise-acceleration process noise (spec §6.2). Detections measure position, so the
//! measurement matrix is `H = [I₂ 0]` and is applied by indexing rather than multiplication.
#![allow(
    clippy::needless_range_loop,
    reason = "index loops mirror the filter equations"
)]

use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::linalg::{self, Mat2, Mat4, Vec4};

/// A state estimate and its covariance, m and m/s.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Estimate {
    pub x: Vec4,
    pub p: Mat4,
}

impl Estimate {
    pub fn pos(&self) -> Vec2 {
        Vec2::new(self.x[0], self.x[1])
    }

    pub fn vel(&self) -> Vec2 {
        Vec2::new(self.x[2], self.x[3])
    }

    pub fn pos_cov(&self) -> Mat2 {
        linalg::top_left(&self.p)
    }
}

/// A track born from one detection: its position, zero velocity with a wide prior.
pub fn initiate(z: Vec2, r: &Mat2, speed_sd: f64) -> Estimate {
    let v = speed_sd * speed_sd;
    Estimate {
        x: [z.e, z.n, 0.0, 0.0],
        p: [
            [r[0][0], r[0][1], 0.0, 0.0],
            [r[1][0], r[1][1], 0.0, 0.0],
            [0.0, 0.0, v, 0.0],
            [0.0, 0.0, 0.0, v],
        ],
    }
}

pub fn transition(dt: f64) -> Mat4 {
    let mut f = linalg::identity::<4>();
    f[0][2] = dt;
    f[1][3] = dt;
    f
}

/// Continuous white-noise acceleration with spectral density `q` per axis, integrated over `dt`.
pub fn process_noise(q: f64, dt: f64) -> Mat4 {
    let a = q * dt * dt * dt / 3.0;
    let b = q * dt * dt / 2.0;
    let c = q * dt;
    [
        [a, 0.0, b, 0.0],
        [0.0, a, 0.0, b],
        [b, 0.0, c, 0.0],
        [0.0, b, 0.0, c],
    ]
}

/// `x ← F x`, `P ← F P Fᵀ + Q`.
pub fn predict(est: &Estimate, q: f64, dt: f64) -> Estimate {
    let f = transition(dt);
    let fpf = linalg::mul(&linalg::mul(&f, &est.p), &linalg::transpose(&f));
    Estimate {
        x: linalg::mul_vec(&f, &est.x),
        p: linalg::symmetrize(&linalg::add(&fpf, &process_noise(q, dt))),
    }
}

/// The innovation of a position measurement `z` with covariance `r`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Innovation {
    pub y: [f64; 2],
    pub s: Mat2,
    /// `yᵀ S⁻¹ y`: the squared Mahalanobis distance used for gating, and the NIS.
    pub d2: f64,
}

pub fn innovation(est: &Estimate, z: Vec2, r: &Mat2) -> Option<Innovation> {
    let y = [z.e - est.x[0], z.n - est.x[1]];
    let s = linalg::add(&est.pos_cov(), r);
    let d2 = linalg::mahalanobis2(&y, &s)?;
    Some(Innovation { y, s, d2 })
}

/// Measurement update with the covariance in Joseph form, which stays symmetric positive
/// definite under rounding. Returns the posterior and the NIS.
pub fn update(est: &Estimate, z: Vec2, r: &Mat2) -> Option<(Estimate, f64)> {
    let inn = innovation(est, z, r)?;
    let s_inv = linalg::spd_inverse(&inn.s)?;
    // K = P Hᵀ S⁻¹: the first two columns of P times S⁻¹.
    let mut k = [[0.0; 2]; 4];
    for i in 0..4 {
        for j in 0..2 {
            k[i][j] = est.p[i][0] * s_inv[0][j] + est.p[i][1] * s_inv[1][j];
        }
    }
    let mut x = est.x;
    for i in 0..4 {
        x[i] += k[i][0] * inn.y[0] + k[i][1] * inn.y[1];
    }
    let mut a = linalg::identity::<4>();
    for i in 0..4 {
        a[i][0] -= k[i][0];
        a[i][1] -= k[i][1];
    }
    let apa = linalg::mul(&linalg::mul(&a, &est.p), &linalg::transpose(&a));
    let mut krk = linalg::zeros::<4>();
    for i in 0..4 {
        for j in 0..4 {
            let mut s = 0.0;
            for m in 0..2 {
                for n in 0..2 {
                    s += k[i][m] * r[m][n] * k[j][n];
                }
            }
            krk[i][j] = s;
        }
    }
    let p = linalg::symmetrize(&linalg::add(&apa, &krk));
    Some((Estimate { x, p }, inn.d2))
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-autonomy --lib track::kf`
Expected: PASS, 6 tests. For the record, the prototype measured NEES 3.995 (bounds 3.777–4.229, 600 samples) and NIS 2.007 (bounds 1.977–2.023, 28,100 samples) in `the_filter_is_consistent_when_the_truth_follows_its_model`, and held 39 of 40 instant U-turns at q = 10 against 0 of 40 at q = 2. Both tests use fixed seeds, so they pass or fail deterministically; if the consistency test fails, check the filter against the three hand-computed tests first. A correct filter lands outside two-sided 95 % bounds for one seed set in twenty, so do not change seeds to make a failure pass without saying so in the commit message.

- [ ] **Step 5: Lint, commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/skein-autonomy/src/track/mod.rs crates/skein-autonomy/src/track/kf.rs crates/skein-autonomy/src/lib.rs
git commit -m "feat(autonomy): add the constant-velocity Kalman filter with consistency tests"
```

---

### Task 4: Optimal assignment for global nearest neighbour

**Files:**
- Create: `crates/skein-autonomy/src/track/assign.rs`
- Modify: `crates/skein-autonomy/src/track/mod.rs`, `crates/skein-autonomy/Cargo.toml`, `Cargo.lock` (updated by cargo)

**Interfaces:**
- Produces: `skein_autonomy::track::assign::assign(rows, cols, cost: impl Fn(usize, usize) -> Option<f64>) -> Vec<Option<usize>>`: for each row its column or `None`; `None` costs are forbidden (gated out). The result has the most allowed pairs possible and, among those, the least total cost; ties resolve by index order.

The solver is the Hungarian (Kuhn–Munkres) algorithm with row and column potentials, O(n²m), transposing when there are more rows than columns. Forbidden pairs cost `1e6`, far above any sum of gated costs (each below 20), so the minimum-cost complete assignment uses as few forbidden pairs as possible; those are then dropped from the result.

- [ ] **Step 1: Write the failing tests**

In `crates/skein-autonomy/Cargo.toml`, add between `[dependencies]` and `[lints]`:
```toml
[dev-dependencies]
proptest.workspace = true
```

Create `crates/skein-autonomy/src/track/assign.rs` with only its tests:
```rust
#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    fn table(t: &[Vec<Option<f64>>]) -> impl Fn(usize, usize) -> Option<f64> + '_ {
        move |r, c| t[r][c]
    }

    /// (pairs, total cost) of an assignment.
    fn score(t: &[Vec<Option<f64>>], a: &[Option<usize>]) -> (usize, f64) {
        let mut pairs = 0;
        let mut total = 0.0;
        for (r, c) in a.iter().enumerate() {
            if let Some(c) = c {
                pairs += 1;
                total += t[r][*c].expect("only allowed pairs are returned");
            }
        }
        (pairs, total)
    }

    /// Every partial matching of allowed pairs: the most pairs, then the least cost.
    fn brute(t: &[Vec<Option<f64>>], row: usize, used: &mut Vec<bool>) -> (usize, f64) {
        if row == t.len() {
            return (0, 0.0);
        }
        let mut best = brute(t, row + 1, used);
        for c in 0..used.len() {
            if let (false, Some(cost)) = (used[c], t[row][c]) {
                used[c] = true;
                let (p, s) = brute(t, row + 1, used);
                used[c] = false;
                let cand = (p + 1, s + cost);
                if cand.0 > best.0 || (cand.0 == best.0 && cand.1 < best.1) {
                    best = cand;
                }
            }
        }
        best
    }

    #[test]
    fn picks_the_cheaper_global_assignment_over_the_greedy_one() {
        // Greedy would give row 0 its cheapest column (0) and leave row 1 with cost 9.
        let t = vec![vec![Some(1.0), Some(2.0)], vec![Some(2.0), Some(9.0)]];
        assert_eq!(assign(2, 2, table(&t)), vec![Some(1), Some(0)]);
    }

    #[test]
    fn prefers_more_pairs_and_leaves_forbidden_pairs_unassigned() {
        // Row 1 can only take column 0, so row 0 takes column 1 even though column 0 is cheaper.
        let t = vec![vec![Some(1.0), Some(8.0)], vec![Some(8.0), None]];
        assert_eq!(assign(2, 2, table(&t)), vec![Some(1), Some(0)]);
        let none = vec![vec![None, None], vec![None, None], vec![None, None]];
        assert_eq!(assign(3, 2, table(&none)), vec![None, None, None]);
        assert!(assign(0, 3, |_, _| Some(1.0)).is_empty());
        assert_eq!(assign(2, 0, |_, _| Some(1.0)), vec![None, None]);
    }

    #[test]
    fn handles_more_rows_than_columns() {
        let t = vec![vec![Some(5.0)], vec![Some(1.0)], vec![Some(3.0)]];
        assert_eq!(assign(3, 1, table(&t)), vec![None, Some(0), None]);
    }

    proptest! {
        #[test]
        fn matches_brute_force_on_small_matrices(
            rows in 1usize..=5,
            cols in 1usize..=5,
            cells in proptest::collection::vec(proptest::option::weighted(0.7, 0.0f64..14.0), 25),
        ) {
            let t: Vec<Vec<Option<f64>>> =
                (0..rows).map(|r| (0..cols).map(|c| cells[r * 5 + c]).collect()).collect();
            let a = assign(rows, cols, table(&t));
            prop_assert_eq!(a.len(), rows);
            let mut seen = vec![false; cols];
            for c in a.iter().flatten() {
                prop_assert!(!seen[*c], "column {} assigned twice", c);
                seen[*c] = true;
            }
            let (pairs, total) = score(&t, &a);
            let (best_pairs, best_total) = brute(&t, 0, &mut vec![false; cols]);
            prop_assert_eq!(pairs, best_pairs);
            prop_assert!((total - best_total).abs() < 1e-9, "{} vs {}", total, best_total);
        }
    }
}
```

In `crates/skein-autonomy/src/track/mod.rs`, add `pub mod assign;` above `pub mod kf;`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-autonomy --lib track::assign`
Expected: FAIL to compile (`assign` not found).

- [ ] **Step 3: Implement the solver**

In `crates/skein-autonomy/src/track/assign.rs`, insert above the tests:
```rust
//! Optimal assignment for global-nearest-neighbour association (spec §6.2): the Hungarian
//! (Kuhn–Munkres) algorithm on a rectangular cost matrix whose gated-out pairs are forbidden.
//! The result has the most allowed pairs possible and, among those, the least total cost.
#![allow(
    clippy::needless_range_loop,
    reason = "the algorithm is written over 1-based indices"
)]

/// Cost standing in for a forbidden pair. Allowed costs must be non-negative and sum to far less
/// than this (gated squared distances are below 20 each).
const FORBIDDEN: f64 = 1.0e6;

/// Assign rows to columns. `cost(r, c)` is `None` for a forbidden pair. Returns, for each row, its
/// column or `None`. Ties resolve by index order, so the result is deterministic.
pub fn assign(
    rows: usize,
    cols: usize,
    cost: impl Fn(usize, usize) -> Option<f64>,
) -> Vec<Option<usize>> {
    let mut out = vec![None; rows];
    if rows == 0 || cols == 0 {
        return out;
    }
    // The algorithm below needs at most as many rows as columns; transpose otherwise.
    let transposed = rows > cols;
    let (n, m) = if transposed {
        (cols, rows)
    } else {
        (rows, cols)
    };
    let at = |i: usize, j: usize| -> f64 {
        let c = if transposed { cost(j, i) } else { cost(i, j) };
        c.unwrap_or(FORBIDDEN)
    };
    let mut a = vec![0.0; (n + 1) * (m + 1)];
    for i in 1..=n {
        for j in 1..=m {
            a[i * (m + 1) + j] = at(i - 1, j - 1);
        }
    }
    // Potentials u (rows) and v (columns); p[j] is the row matched to column j (0 = none).
    let mut u = vec![0.0; n + 1];
    let mut v = vec![0.0; m + 1];
    let mut p = vec![0usize; m + 1];
    let mut way = vec![0usize; m + 1];
    for i in 1..=n {
        p[0] = i;
        let mut j0 = 0;
        let mut minv = vec![f64::INFINITY; m + 1];
        let mut used = vec![false; m + 1];
        loop {
            used[j0] = true;
            let i0 = p[j0];
            let mut delta = f64::INFINITY;
            let mut j1 = 0;
            for j in 1..=m {
                if !used[j] {
                    let cur = a[i0 * (m + 1) + j] - u[i0] - v[j];
                    if cur < minv[j] {
                        minv[j] = cur;
                        way[j] = j0;
                    }
                    if minv[j] < delta {
                        delta = minv[j];
                        j1 = j;
                    }
                }
            }
            for j in 0..=m {
                if used[j] {
                    u[p[j]] += delta;
                    v[j] -= delta;
                } else {
                    minv[j] -= delta;
                }
            }
            j0 = j1;
            if p[j0] == 0 {
                break;
            }
        }
        loop {
            let j1 = way[j0];
            p[j0] = p[j1];
            j0 = j1;
            if j0 == 0 {
                break;
            }
        }
    }
    for j in 1..=m {
        let i = p[j];
        if i == 0 {
            continue;
        }
        let (r, c) = if transposed {
            (j - 1, i - 1)
        } else {
            (i - 1, j - 1)
        };
        if cost(r, c).is_some() {
            out[r] = Some(c);
        }
    }
    out
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-autonomy --lib track::assign`
Expected: PASS, 4 tests; `matches_brute_force_on_small_matrices` compares cardinality and total cost with exhaustive search on 256 random matrices up to 5 × 5 with 30 % forbidden pairs.

- [ ] **Step 5: Lint, commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/skein-autonomy/src/track/assign.rs crates/skein-autonomy/src/track/mod.rs crates/skein-autonomy/Cargo.toml Cargo.lock
git commit -m "feat(autonomy): add optimal assignment for global nearest neighbour"
```

---

### Task 5: Covariance Intersection

**Files:**
- Create: `crates/skein-autonomy/src/track/fusion.rs`
- Modify: `crates/skein-autonomy/src/track/mod.rs`

**Interfaces:**
- Consumes: `kf::Estimate`, `linalg::{add, sub, scale, cholesky, spd_inverse, spd_inverse_trace, mul_vec, vec_add}`.
- Produces: `skein_autonomy::track::fusion::{CI_ITERATIONS = 24, Fused { est: Estimate, omega: f64 }, covariance_intersection(&Estimate, &Estimate) -> Option<Fused>}`.

`P⁻¹ = ω A⁻¹ + (1 − ω) B⁻¹`, `x = P (ω A⁻¹ a + (1 − ω) B⁻¹ b)`, with `ω ∈ [0, 1]` minimizing `trace P` (Julier and Uhlmann, 1997). `trace P(ω)` is convex in ω, so a fixed 24-iteration golden-section search (bracket ≈ 1e-5) finds the minimum deterministically; the endpoints are also evaluated so the result is never worse than either input. When one covariance is smaller than the other in every direction (their difference has a Cholesky factor), that estimate is the exact minimizer and is returned without iterating: common when a fresh report meets a coasting track, and it keeps fusion cheap (the dominant cost of an M1a tick).

- [ ] **Step 1: Write the failing tests**

Create `crates/skein-autonomy/src/track/fusion.rs` with only its tests:
```rust
#[cfg(test)]
mod tests {
    use super::*;
    use skein_model::rng::{Stream, draw, unit};

    fn est(x: [f64; 4], p: Mat4) -> Estimate {
        Estimate { x, p }
    }

    fn close(a: &Mat4, b: &Mat4, tol: f64) -> bool {
        (0..4).all(|i| (0..4).all(|j| (a[i][j] - b[i][j]).abs() <= tol))
    }

    #[test]
    fn fusing_an_estimate_with_itself_returns_it() {
        let a = est(
            [1.0, 2.0, 3.0, 4.0],
            [
                [9.0, 1.0, 2.0, 0.5],
                [1.0, 8.0, 0.3, 1.8],
                [2.0, 0.3, 4.0, 0.2],
                [0.5, 1.8, 0.2, 3.0],
            ],
        );
        let f = covariance_intersection(&a, &a).unwrap();
        assert!(close(&f.est.p, &a.p, 1e-9));
        assert!((0..4).all(|i| (f.est.x[i] - a.x[i]).abs() < 1e-9));
    }

    #[test]
    fn an_estimate_better_in_every_direction_wins_outright() {
        let a = est([0.0; 4], linalg::diag([4.0, 4.0, 4.0, 4.0]));
        let b = est([1.0, 1.0, 0.0, 0.0], linalg::identity::<4>());
        let f = covariance_intersection(&a, &b).unwrap();
        assert_eq!((f.est, f.omega), (b, 0.0));
        let f = covariance_intersection(&b, &a).unwrap();
        assert_eq!((f.est, f.omega), (b, 1.0));
    }

    #[test]
    fn crossing_ellipses_fuse_tighter_than_either() {
        // a knows east well, b knows north well.
        let a = est([0.0, 0.0, 0.0, 0.0], linalg::diag([1.0, 100.0, 4.0, 4.0]));
        let b = est([10.0, 10.0, 0.0, 0.0], linalg::diag([100.0, 1.0, 4.0, 4.0]));
        let f = covariance_intersection(&a, &b).unwrap();
        assert!((f.omega - 0.5).abs() < 1e-4, "ω {}", f.omega);
        let t = linalg::trace(&f.est.p);
        assert!(t < linalg::trace(&a.p) && t < linalg::trace(&b.p));
        // P = diag(1.98, 1.98, 4, 4); x = (0.099, 9.9, 0, 0).
        assert!((f.est.p[0][0] - 200.0 / 101.0).abs() < 1e-6);
        assert!((f.est.x[0] - 0.099).abs() < 1e-3 && (f.est.x[1] - 9.9).abs() < 1e-3);
    }

    fn random_spd(seed: u64) -> Mat4 {
        let m: Mat4 = std::array::from_fn(|i| {
            std::array::from_fn(|j| {
                2.0 * unit(draw(seed, Stream::Autonomy, i as u64, j as u64, 0)) - 1.0
            })
        });
        linalg::add(
            &linalg::mul(&linalg::transpose(&m), &m),
            &linalg::scale(&linalg::identity::<4>(), 0.2),
        )
    }

    /// Covariance Intersection never under-reports its error, whatever the correlation between
    /// the inputs' errors (Julier and Uhlmann, 1997). For errors with covariances A, B and
    /// cross-covariance C, the fused error covariance is Wa A Waᵀ + Wa C Wbᵀ + Wb Cᵀ Waᵀ + Wb B Wbᵀ
    /// with Wa = ω P A⁻¹ and Wb = (1 − ω) P B⁻¹; it must never exceed P.
    #[test]
    fn ci_is_consistent_for_any_cross_correlation() {
        let swap = [
            [0.0, 1.0, 0.0, 0.0],
            [1.0, 0.0, 0.0, 0.0],
            [0.0, 0.0, 0.0, 1.0],
            [0.0, 0.0, 1.0, 0.0],
        ];
        for seed in 0..20u64 {
            let (pa, pb) = (random_spd(2 * seed), random_spd(2 * seed + 1));
            let a = est([0.0; 4], pa);
            let b = est([1.0, -1.0, 0.5, 0.0], pb);
            let f = covariance_intersection(&a, &b).unwrap();
            let p = f.est.p;
            let wa = linalg::mul(
                &linalg::scale(&p, f.omega),
                &linalg::spd_inverse(&pa).unwrap(),
            );
            let wb = linalg::mul(
                &linalg::scale(&p, 1.0 - f.omega),
                &linalg::spd_inverse(&pb).unwrap(),
            );
            let (la, lb) = (
                linalg::cholesky(&pa).unwrap(),
                linalg::cholesky(&pb).unwrap(),
            );
            for m in [linalg::identity::<4>(), swap] {
                for rho in [-1.0, -0.5, 0.0, 0.5, 0.9, 1.0] {
                    // C = ρ La M Lbᵀ keeps the joint covariance positive semi-definite.
                    let c = linalg::scale(
                        &linalg::mul(&linalg::mul(&la, &m), &linalg::transpose(&lb)),
                        rho,
                    );
                    let t = |x: &Mat4, y: &Mat4, z: &Mat4| {
                        linalg::mul(&linalg::mul(x, y), &linalg::transpose(z))
                    };
                    let actual = linalg::add(
                        &linalg::add(&t(&wa, &pa, &wa), &t(&wb, &pb, &wb)),
                        &linalg::add(&t(&wa, &c, &wb), &t(&wb, &linalg::transpose(&c), &wa)),
                    );
                    let slack = linalg::add(
                        &linalg::sub(&p, &actual),
                        &linalg::scale(&linalg::identity::<4>(), 1e-9),
                    );
                    assert!(
                        linalg::cholesky(&linalg::symmetrize(&slack)).is_some(),
                        "seed {seed}, ρ {rho}: fused covariance under-reports the error"
                    );
                }
            }
        }
    }
}
```

In `crates/skein-autonomy/src/track/mod.rs`, add `pub mod fusion;` after `pub mod assign;`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-autonomy --lib track::fusion`
Expected: FAIL to compile (`covariance_intersection` not found).

- [ ] **Step 3: Implement**

In `crates/skein-autonomy/src/track/fusion.rs`, insert above the tests:
```rust
//! Track-to-track fusion (spec §6.3). Covariance Intersection fuses two estimates of the same
//! state whose cross-correlation is unknown, as in any mesh where reports echo through several
//! nodes: `P⁻¹ = ω A⁻¹ + (1 − ω) B⁻¹` and `x = P (ω A⁻¹ a + (1 − ω) B⁻¹ b)`, with `ω ∈ [0, 1]`
//! chosen to minimize `trace P`.

use crate::track::kf::Estimate;
use skein_model::linalg::{self, Mat4};

/// Golden-section iterations for the weight: the bracket shrinks to 0.618^24 ≈ 1e-5.
pub const CI_ITERATIONS: u32 = 24;
const INV_PHI: f64 = 0.618_033_988_749_894_9;

/// A fused estimate and the weight given to the first input.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Fused {
    pub est: Estimate,
    pub omega: f64,
}

fn blend(ai: &Mat4, bi: &Mat4, omega: f64) -> Mat4 {
    linalg::add(&linalg::scale(ai, omega), &linalg::scale(bi, 1.0 - omega))
}

/// Covariance Intersection of `a` and `b` (see the module comment). When one covariance is
/// smaller than the other in every direction, that estimate is the exact minimizer and is
/// returned unchanged. `None` only when a covariance is not positive definite.
pub fn covariance_intersection(a: &Estimate, b: &Estimate) -> Option<Fused> {
    if linalg::cholesky(&linalg::sub(&a.p, &b.p)).is_some() {
        return Some(Fused {
            est: *b,
            omega: 0.0,
        });
    }
    if linalg::cholesky(&linalg::sub(&b.p, &a.p)).is_some() {
        return Some(Fused {
            est: *a,
            omega: 1.0,
        });
    }
    let ai = linalg::spd_inverse(&a.p)?;
    let bi = linalg::spd_inverse(&b.p)?;
    let trace_at = |w: f64| linalg::spd_inverse_trace(&blend(&ai, &bi, w));
    let (mut lo, mut hi) = (0.0, 1.0);
    let mut x1 = hi - INV_PHI * (hi - lo);
    let mut x2 = lo + INV_PHI * (hi - lo);
    let mut f1 = trace_at(x1)?;
    let mut f2 = trace_at(x2)?;
    for _ in 0..CI_ITERATIONS {
        if f1 <= f2 {
            hi = x2;
            x2 = x1;
            f2 = f1;
            x1 = hi - INV_PHI * (hi - lo);
            f1 = trace_at(x1)?;
        } else {
            lo = x1;
            x1 = x2;
            f1 = f2;
            x2 = lo + INV_PHI * (hi - lo);
            f2 = trace_at(x2)?;
        }
    }
    let mut omega = 0.5 * (lo + hi);
    let mut best = trace_at(omega)?;
    for edge in [0.0, 1.0] {
        let t = trace_at(edge)?;
        if t < best {
            best = t;
            omega = edge;
        }
    }
    let p = linalg::spd_inverse(&blend(&ai, &bi, omega))?;
    let info = linalg::vec_add(
        &linalg::mul_vec(&linalg::scale(&ai, omega), &a.x),
        &linalg::mul_vec(&linalg::scale(&bi, 1.0 - omega), &b.x),
    );
    Some(Fused {
        est: Estimate {
            x: linalg::mul_vec(&p, &info),
            p,
        },
        omega,
    })
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-autonomy --lib track::fusion`
Expected: PASS, 4 tests. `ci_is_consistent_for_any_cross_correlation` checks, for 20 random pairs and 12 admissible cross-covariances each (correlations −1 to 1, aligned and swapped axes), that the fused covariance minus the fused estimate's true error covariance is positive semi-definite.

- [ ] **Step 5: Lint, commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/skein-autonomy/src/track/fusion.rs crates/skein-autonomy/src/track/mod.rs
git commit -m "feat(autonomy): add covariance intersection with the trace-minimizing weight"
```

---

### Task 6: Per-drone tracker and reports

**Files:**
- Create: `crates/skein-autonomy/src/track/tracker.rs`
- Create: `crates/skein-autonomy/tests/common/mod.rs`, `crates/skein-autonomy/tests/tracking.rs`
- Modify: `crates/skein-autonomy/src/track/mod.rs`, `crates/skein-autonomy/src/lib.rs`, `crates/skein-autonomy/src/patrol.rs`

**Interfaces:**
- Consumes: `kf::{Estimate, initiate, predict, innovation, update}`, `assign::assign`, `sensor::{Detection, observable}`, `msg::{TrackId, TrackReport, Payload, Dest}`, `params::TrackingParams`, `view::{LocalView, Outgoing}`.
- Produces (re-exported at the crate root as `skein_autonomy::{Perception, Role, Track, TrackStatus}`):
  - `TrackStatus { Tentative, Confirmed }`; `Role { Drone, Station }`.
  - `Track { pub id: TrackId, pub status, pub est: Estimate, pub meas_tick: u64, pub own_tick: Option<u64>, pub nis: f64, /* private: hits, opportunities */ }` with `Track::confirmed(id, est, meas_tick) -> Track` and `is_confirmed()`.
  - `Perception::new(Role)`, `Default` (the ground station's), `role()`, `tracks() -> &[Track]` (identity order), `track(TrackId) -> Option<&Track>`, `step_drone(&LocalView)`, `reports(&LocalView, wanted: impl Fn(&Track) -> bool, out: &mut Vec<Outgoing>)`.
  - `PatrolBrain::perception() -> &Perception`; `PatrolBrain::decide` now tracks and reports.

What a drone does each tick (`step_drone`): predict every track to the current tick; associate this tick's detections by gated global nearest neighbour (gate `tracking.gate` on the 2-dof innovation), confirmed tracks first, then tentative ones; update the matched tracks and keep each update's NIS; count sensing opportunities for tentative tracks and confirm or delete them; start a tentative track for each unused detection; drop tracks with no contributing measurement for `drone_drop_s`.

A **sensing opportunity** for a tentative track is a tick on which this drone detected it, or on which its predicted position is inside this drone's field of regard and in terrain line of sight on the public map (`skein_model::sensor::observable`, the geometry the engine senses with). Birth is the first opportunity and the first hit. A track is confirmed at `confirm_hits` (2) hits within its first `confirm_window` (3) opportunities and deleted when it cannot reach them; ticks on which the drone could not have seen the vehicle do not count against it.

**Reports** (spec §6.3): on the drone's 2 Hz phase, when `(tick + id)` is a multiple of `report_period_ticks` (5), every confirmed track that one of the drone's own detections updated since its previous report round is broadcast as a `TrackReport`, if the brain's `wanted` filter accepts it. `PatrolBrain` accepts every track; M1b's custody brain will pass only the tracks it holds.

- [ ] **Step 1: Write the failing tests**

Create `crates/skein-autonomy/tests/common/mod.rs` (shared by this task's and the next task's tests):
```rust
//! A flat test world and view builders shared by the perception tests.
#![allow(dead_code, reason = "each test file uses a different subset")]

use skein_model::geom::{Vec2, Vec3};
use skein_model::msg::{Dest, Message, PatrolArea, Payload, TrackId, TrackReport};
use skein_model::params::{DroneParams, SensorParams, TrackingParams};
use skein_model::rng::AgentKey;
use skein_model::roads::RoadGraph;
use skein_model::sensor::Detection;
use skein_model::terrain::Terrain;
use skein_model::view::{LocalView, MissionPublic, NavState, PublicMap, StationView};

pub const DT: f64 = 0.1;
pub const GROUND_M: f64 = 500.0;

pub struct World {
    pub terrain: Terrain,
    pub roads: RoadGraph,
    pub mission: MissionPublic,
    pub params: DroneParams,
    pub sensor: SensorParams,
    pub tracking: TrackingParams,
}

/// 3,000 m square, flat at 500 m.
pub fn world() -> World {
    let area = PatrolArea {
        center: Vec2::new(1500.0, 1500.0),
        radius: 1000.0,
    };
    World {
        terrain: Terrain::from_heights("flat", 301, 301, 10.0, vec![GROUND_M; 301 * 301]).unwrap(),
        roads: RoadGraph::empty(),
        mission: MissionPublic {
            ground_station: Vec2::new(1500.0, 1500.0),
            initial_patrol: area,
        },
        params: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
    }
}

/// A drone at `pos`, 250 m above the ground.
pub fn drone_view<'a>(
    w: &'a World,
    tick: u64,
    id: u32,
    pos: Vec2,
    inbox: &'a [Message],
    observations: &'a [Detection],
) -> LocalView<'a> {
    LocalView {
        tick,
        dt: DT,
        id,
        nav: NavState {
            pos: pos.with_up(GROUND_M + 250.0),
            vel: Vec3::ZERO,
        },
        inbox,
        observations,
        map: PublicMap {
            terrain: &w.terrain,
            roads: &w.roads,
        },
        mission: &w.mission,
        params: &w.params,
        sensor: &w.sensor,
        tracking: &w.tracking,
        rng_key: AgentKey::derive(1, id),
    }
}

pub fn station_view<'a>(w: &'a World, tick: u64, inbox: &'a [Message]) -> StationView<'a> {
    StationView {
        tick,
        dt: DT,
        inbox,
        operator_inputs: &[],
        map: PublicMap {
            terrain: &w.terrain,
            roads: &w.roads,
        },
        mission: &w.mission,
        tracking: &w.tracking,
    }
}

/// A detection at `pos` with 5 m noise per axis.
pub fn det(tick: u64, pos: Vec2) -> Detection {
    Detection {
        tick,
        pos,
        cov: [[25.0, 0.0], [0.0, 25.0]],
    }
}

/// A broadcast report of track `id` from `source`, sent at `sent_tick`.
pub fn report(source: u32, sent_tick: u64, id: TrackId, pos: Vec2, vel: Vec2) -> Message {
    Message {
        from: source,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::TrackReport(TrackReport {
            id,
            state: [pos.e, pos.n, vel.e, vel.n],
            cov: [
                [16.0, 0.0, 4.0, 0.0],
                [0.0, 16.0, 0.0, 4.0],
                [4.0, 0.0, 9.0, 0.0],
                [0.0, 4.0, 0.0, 9.0],
            ],
            meas_tick: sent_tick,
            source,
        }),
    }
}

pub fn id(origin: u32, seq: u32) -> TrackId {
    TrackId { origin, seq }
}
```

Create `crates/skein-autonomy/tests/tracking.rs`:
```rust
//! Per-drone tracking: association, confirmation over sensing opportunities, coasting, reports.

mod common;

use common::{det, drone_view, id, world};
use skein_autonomy::{DroneAutonomy, PatrolBrain, Perception, Role, TrackStatus};
use skein_model::geom::Vec2;
use skein_model::msg::{Payload, TrackReport};
use skein_model::view::Intents;

const HERE: Vec2 = Vec2::new(1500.0, 1500.0);
/// Out of sensor range of the vehicle below.
const AWAY: Vec2 = Vec2::new(100.0, 100.0);

/// A vehicle driving east at 10 m/s, 100 m from the drone at `HERE`.
fn vehicle(tick: u64) -> Vec2 {
    Vec2::new(1600.0 + tick as f64, 1500.0)
}

#[test]
fn two_detections_in_three_opportunities_confirm_a_track() {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    p.step_drone(&drone_view(&w, 1, 3, HERE, &[], &[det(1, vehicle(1))]));
    assert_eq!(p.tracks().len(), 1);
    assert_eq!(
        (p.tracks()[0].id, p.tracks()[0].status),
        (id(3, 0), TrackStatus::Tentative)
    );
    // Missed while in view, then seen again: two hits in three opportunities.
    p.step_drone(&drone_view(&w, 2, 3, HERE, &[], &[]));
    assert_eq!(p.tracks()[0].status, TrackStatus::Tentative);
    p.step_drone(&drone_view(&w, 3, 3, HERE, &[], &[det(3, vehicle(3))]));
    let t = &p.tracks()[0];
    assert_eq!(
        (t.status, t.own_tick, t.meas_tick),
        (TrackStatus::Confirmed, Some(3), 3)
    );
    assert!((t.est.pos() - vehicle(3)).norm() < 1.0);
}

#[test]
fn a_tentative_track_missed_twice_while_in_view_is_deleted() {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    p.step_drone(&drone_view(&w, 1, 3, HERE, &[], &[det(1, vehicle(1))]));
    p.step_drone(&drone_view(&w, 2, 3, HERE, &[], &[]));
    assert_eq!(p.tracks().len(), 1);
    p.step_drone(&drone_view(&w, 3, 3, HERE, &[], &[]));
    assert!(p.tracks().is_empty());
}

#[test]
fn a_miss_while_the_track_is_out_of_view_is_not_an_opportunity() {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    p.step_drone(&drone_view(&w, 1, 3, HERE, &[], &[det(1, vehicle(1))]));
    // The drone flies out of range: nine ticks without detections do not count against it.
    for k in 2..=10 {
        p.step_drone(&drone_view(&w, k, 3, AWAY, &[], &[]));
    }
    assert_eq!(p.tracks()[0].status, TrackStatus::Tentative);
    p.step_drone(&drone_view(&w, 11, 3, HERE, &[], &[det(11, vehicle(11))]));
    assert_eq!(p.tracks()[0].status, TrackStatus::Confirmed);
}

#[test]
fn a_confirmed_track_coasts_then_drops_after_fifteen_seconds() {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    for k in 1..=2 {
        p.step_drone(&drone_view(&w, k, 3, HERE, &[], &[det(k, vehicle(k))]));
    }
    assert_eq!(p.tracks()[0].status, TrackStatus::Confirmed);
    for k in 3..=152 {
        p.step_drone(&drone_view(&w, k, 3, HERE, &[], &[]));
    }
    assert_eq!(p.tracks().len(), 1, "150 ticks without a measurement");
    p.step_drone(&drone_view(&w, 153, 3, HERE, &[], &[]));
    assert!(p.tracks().is_empty());
}

/// Run drone 3 for `ticks` ticks, detecting the vehicle while `sees(tick)`, and collect its reports.
fn reports_of(
    ticks: u64,
    sees: fn(u64) -> bool,
    wanted: fn(u64) -> bool,
) -> Vec<(u64, TrackReport)> {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    let mut sent = Vec::new();
    for k in 1..=ticks {
        let d = if sees(k) {
            vec![det(k, vehicle(k))]
        } else {
            vec![]
        };
        let v = drone_view(&w, k, 3, HERE, &[], &d);
        p.step_drone(&v);
        let mut out = Vec::new();
        p.reports(&v, |_| wanted(k), &mut out);
        for o in out {
            if let Payload::TrackReport(r) = o.payload {
                sent.push((k, r));
            }
        }
    }
    sent
}

#[test]
fn reports_follow_the_two_hertz_phase_and_carry_only_observed_confirmed_tracks() {
    // Drone 3 reports when (tick + 3) is a multiple of 5: ticks 2, 7, 12, …
    let sent = reports_of(17, |k| k <= 7, |_| true);
    assert_eq!(sent.iter().map(|(k, _)| *k).collect::<Vec<_>>(), vec![2, 7]);
    let r = &sent[1].1;
    assert_eq!((r.id, r.source, r.meas_tick), (id(3, 0), 3, 7));
    assert!((r.state[0] - vehicle(7).e).abs() < 1.0);
    // The brain decides which tracks go out: a custody brain (M1b) reports only what it holds.
    assert!(
        reports_of(17, |k| k <= 7, |k| k != 7)
            .iter()
            .all(|(k, _)| *k == 2)
    );
}

#[test]
fn an_established_track_keeps_a_detection_that_a_new_tracks_wide_gate_also_covers() {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    for k in 1..=50 {
        p.step_drone(&drone_view(&w, k, 3, HERE, &[], &[det(k, vehicle(k))]));
    }
    // A 40 m outlier falls outside the established track's gate and starts a tentative track.
    let outlier = [det(51, vehicle(51) - Vec2::new(40.0, 0.0))];
    p.step_drone(&drone_view(&w, 51, 3, HERE, &[], &outlier));
    assert_eq!(p.tracks().len(), 2);
    // The next detection lies inside both gates, and closer (in Mahalanobis terms) to the new
    // track's wide one. Confirmed tracks choose first, so the established track takes it.
    let next = [det(52, vehicle(52) - Vec2::new(20.0, 0.0))];
    p.step_drone(&drone_view(&w, 52, 3, HERE, &[], &next));
    assert_eq!(p.track(id(3, 0)).unwrap().own_tick, Some(52));
    assert_eq!(p.track(id(3, 1)).unwrap().own_tick, Some(51));
}

#[test]
fn two_vehicles_side_by_side_keep_their_own_tracks() {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    let other = |k: u64| vehicle(k) + Vec2::new(0.0, 60.0);
    for k in 1..=100 {
        let mut d = vec![det(k, vehicle(k)), det(k, other(k))];
        skein_model::sensor::sort_detections(&mut d);
        p.step_drone(&drone_view(&w, k, 3, HERE, &[], &d));
    }
    let t = p.tracks();
    assert_eq!(t.len(), 2);
    assert_eq!((t[0].id, t[1].id), (id(3, 0), id(3, 1)));
    assert!((t[0].est.pos() - vehicle(100)).norm() < 1.0);
    assert!((t[1].est.pos() - other(100)).norm() < 1.0);
    assert!(
        t.iter()
            .all(|t| (t.est.vel() - Vec2::new(10.0, 0.0)).norm() < 0.5)
    );
}

#[test]
fn the_patrol_brain_tracks_what_it_sees_and_reports_it() {
    let w = world();
    let mut brain = PatrolBrain::new(w.mission.initial_patrol);
    let mut out = Intents::default();
    for k in 1..=2 {
        out.clear();
        brain.decide(
            &drone_view(&w, k, 3, HERE, &[], &[det(k, vehicle(k))]),
            &mut out,
        );
    }
    assert_eq!(brain.perception().tracks().len(), 1);
    assert!(
        out.outbox
            .iter()
            .any(|o| matches!(&o.payload, Payload::TrackReport(r) if r.id == id(3, 0)))
    );
}
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-autonomy --test tracking`
Expected: FAIL to compile (`Perception`, `Role`, `TrackStatus`, `PatrolBrain::perception` not found).

- [ ] **Step 3: Implement the tracker**

Create `crates/skein-autonomy/src/track/tracker.rs`:
```rust
//! Per-node perception (spec §6.2). A drone predicts its tracks, associates its own detections,
//! confirms and drops tracks and reports the tracks it observes. Everything iterates in
//! track-identity order, so the result never depends on the order in which nodes are processed.

use crate::track::assign::assign;
use crate::track::kf::{self, Estimate};
use serde::{Deserialize, Serialize};
use skein_model::msg::{Dest, NodeId, Payload, TrackId, TrackReport};
use skein_model::params::TrackingParams;
use skein_model::sensor::{Detection, observable};
use skein_model::view::{LocalView, Outgoing};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum TrackStatus {
    Tentative,
    Confirmed,
}

/// Where a `Perception` runs: drones track their own detections; the ground station only fuses.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Role {
    Drone,
    Station,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Track {
    pub id: TrackId,
    pub status: TrackStatus,
    /// The estimate at the node's current tick.
    pub est: Estimate,
    /// The latest tick of a measurement that contributed, own or reported.
    pub meas_tick: u64,
    /// The latest tick one of this node's own detections updated the track.
    pub own_tick: Option<u64>,
    /// Normalized innovation squared of the latest own update (spec §6.2).
    pub nis: f64,
    /// Tentative tracks: detections among sensing opportunities, newest in bit 0.
    hits: u8,
    /// Tentative tracks: sensing opportunities since birth, saturating.
    opportunities: u8,
}

impl Track {
    /// A confirmed track that this node did not observe itself, e.g. one adopted from a report.
    pub fn confirmed(id: TrackId, est: Estimate, meas_tick: u64) -> Self {
        Self {
            id,
            status: TrackStatus::Confirmed,
            est,
            meas_tick,
            own_tick: None,
            nis: 0.0,
            hits: 0,
            opportunities: 0,
        }
    }

    pub fn is_confirmed(&self) -> bool {
        self.status == TrackStatus::Confirmed
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Perception {
    role: Role,
    /// Tracks in identity order.
    tracks: Vec<Track>,
    next_seq: u32,
    /// The tick the tracks are predicted to.
    tick: u64,
    /// The tick of this drone's previous report round (0 before the first).
    last_report_tick: u64,
}

/// The ground station's perception.
impl Default for Perception {
    fn default() -> Self {
        Self::new(Role::Station)
    }
}

impl Perception {
    pub fn new(role: Role) -> Self {
        Self {
            role,
            tracks: Vec::new(),
            next_seq: 0,
            tick: 0,
            last_report_tick: 0,
        }
    }

    pub fn role(&self) -> Role {
        self.role
    }

    /// Tracks in identity order.
    pub fn tracks(&self) -> &[Track] {
        &self.tracks
    }

    pub fn track(&self, id: TrackId) -> Option<&Track> {
        self.tracks
            .binary_search_by(|t| t.id.cmp(&id))
            .ok()
            .map(|i| &self.tracks[i])
    }

    /// One tick for a drone: predict, associate own detections, confirm or delete tentative
    /// tracks, start new ones and drop stale tracks.
    pub fn step_drone(&mut self, view: &LocalView<'_>) {
        let p = view.tracking;
        self.advance(view.tick, view.dt, p);
        let (updated, used) = self.ingest_detections(view.observations, view.tick, p);
        self.lifecycle(view, &updated);
        self.births(view.observations, &used, view.id, view.tick, p);
        self.drop_stale(view.tick, TrackingParams::ticks(p.drone_drop_s, view.dt));
    }

    /// On this drone's 2 Hz phase, report every confirmed track that `wanted` accepts and that one
    /// of this drone's own detections updated since its previous report round (spec §6.3).
    pub fn reports(
        &mut self,
        view: &LocalView<'_>,
        wanted: impl Fn(&Track) -> bool,
        out: &mut Vec<Outgoing>,
    ) {
        let period = view.tracking.report_period_ticks(view.dt);
        if !(view.tick + u64::from(view.id)).is_multiple_of(period) {
            return;
        }
        for t in &self.tracks {
            let fresh = t.own_tick.is_some_and(|k| k > self.last_report_tick);
            if t.is_confirmed() && fresh && wanted(t) {
                out.push(Outgoing {
                    to: Dest::Broadcast,
                    payload: Payload::TrackReport(TrackReport {
                        id: t.id,
                        state: t.est.x,
                        cov: t.est.p,
                        meas_tick: t.meas_tick,
                        source: view.id,
                    }),
                });
            }
        }
        self.last_report_tick = view.tick;
    }

    /// Predict every track to `tick`.
    fn advance(&mut self, tick: u64, dt: f64, p: &TrackingParams) {
        let span = tick.saturating_sub(self.tick) as f64 * dt;
        if span > 0.0 {
            for t in &mut self.tracks {
                t.est = kf::predict(&t.est, p.process_noise, span);
            }
        }
        self.tick = tick;
    }

    /// Associate this tick's detections with tracks (gated global nearest neighbour) and update
    /// the matched tracks. Returns which tracks were updated and which detections were used.
    fn ingest_detections(
        &mut self,
        dets: &[Detection],
        tick: u64,
        p: &TrackingParams,
    ) -> (Vec<bool>, Vec<bool>) {
        let mut updated = vec![false; self.tracks.len()];
        let mut used = vec![false; dets.len()];
        // Confirmed tracks choose first, so a new track's wide gate cannot take a detection that
        // an established track explains.
        for confirmed in [true, false] {
            let rows: Vec<usize> = (0..self.tracks.len())
                .filter(|&t| self.tracks[t].is_confirmed() == confirmed)
                .collect();
            let cols: Vec<usize> = (0..dets.len()).filter(|&d| !used[d]).collect();
            let tracks = &self.tracks;
            let pairs = assign(rows.len(), cols.len(), |a, b| {
                let det = &dets[cols[b]];
                kf::innovation(&tracks[rows[a]].est, det.pos, &det.cov)
                    .map(|inn| inn.d2)
                    .filter(|&d2| d2 <= p.gate)
            });
            for (a, pick) in pairs.iter().enumerate() {
                let Some(b) = *pick else { continue };
                let (t, d) = (rows[a], cols[b]);
                if let Some((est, nis)) = kf::update(&self.tracks[t].est, dets[d].pos, &dets[d].cov)
                {
                    let track = &mut self.tracks[t];
                    track.est = est;
                    track.nis = nis;
                    track.meas_tick = tick;
                    track.own_tick = Some(tick);
                    updated[t] = true;
                    used[d] = true;
                }
            }
        }
        (updated, used)
    }

    /// Confirm or delete tentative tracks. A sensing opportunity is a tick on which this drone
    /// detected the track, or on which the track's predicted position is inside this drone's
    /// field of regard with terrain line of sight on the public map.
    fn lifecycle(&mut self, view: &LocalView<'_>, updated: &[bool]) {
        let p = view.tracking;
        let window = (1u16 << p.confirm_window) - 1;
        let mut keep = vec![true; self.tracks.len()];
        for (k, t) in self.tracks.iter_mut().enumerate() {
            if t.is_confirmed() {
                continue;
            }
            let hit = updated[k];
            if !hit
                && observable(view.sensor, view.map.terrain, view.nav.pos, t.est.pos()).is_none()
            {
                continue;
            }
            t.hits = (t.hits << 1) | u8::from(hit);
            t.opportunities = t.opportunities.saturating_add(1);
            if (u16::from(t.hits) & window).count_ones() >= u32::from(p.confirm_hits) {
                t.status = TrackStatus::Confirmed;
            } else if t.opportunities >= p.confirm_window {
                keep[k] = false;
            }
        }
        let mut flags = keep.into_iter();
        self.tracks.retain(|_| flags.next().unwrap_or(true));
    }

    /// Start a tentative track for every detection no track took: its first sensing opportunity
    /// and its first hit.
    fn births(
        &mut self,
        dets: &[Detection],
        used: &[bool],
        node: NodeId,
        tick: u64,
        p: &TrackingParams,
    ) {
        for (det, _) in dets.iter().zip(used).filter(|(_, u)| !**u) {
            let id = TrackId {
                origin: node,
                seq: self.next_seq,
            };
            self.next_seq += 1;
            self.tracks.push(Track {
                id,
                status: TrackStatus::Tentative,
                est: kf::initiate(det.pos, &det.cov, p.initial_speed_sd),
                meas_tick: tick,
                own_tick: Some(tick),
                nis: 0.0,
                hits: 1,
                opportunities: 1,
            });
        }
        self.tracks.sort_by(|a, b| a.id.cmp(&b.id));
    }

    fn drop_stale(&mut self, tick: u64, after: u64) {
        self.tracks
            .retain(|t| tick.saturating_sub(t.meas_tick) <= after);
    }
}
```

In `crates/skein-autonomy/src/track/mod.rs`, add `pub mod tracker;` after `pub mod kf;` and, below the module list:
```rust

pub use tracker::{Perception, Role, Track, TrackStatus};
```

In `crates/skein-autonomy/src/lib.rs`, add after `pub use station::{FleetEntry, StationBrain};`:
```rust
pub use track::{Perception, Role, Track, TrackStatus};
```

- [ ] **Step 4: Give the patrol brain a perception**

In `crates/skein-autonomy/src/patrol.rs`:
- after the first line of the module comment, add the line `//! Since M1a the drone also tracks what its sensor sees and reports its tracks at 2 Hz.`;
- add `use crate::track::{Perception, Role};` after `use crate::DroneAutonomy;`;
- add the field `perception: Perception,` after `record: DecisionRecord,` in `PatrolBrain`, and `perception: Perception::new(Role::Drone),` after `record: DecisionRecord::default(),` in `PatrolBrain::new`;
- add after `pub fn waypoint(…)`:
```rust
    /// This drone's tracks and fusion state.
    pub fn perception(&self) -> &Perception {
        &self.perception
    }
```
- in `decide`, replace the final `out.record = self.record.clone();` with:
```rust
        self.perception.step_drone(view);
        // Without custody allocation (M1b) every drone reports every track it observes.
        self.perception.reports(view, |_| true, &mut out.outbox);
        out.record = self.record.clone();
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cargo test -p skein-autonomy`
Expected: PASS, including 8 `tracking` tests. `an_established_track_keeps_a_detection_that_a_new_tracks_wide_gate_also_covers` fails if association is single-stage (checked while writing this plan).

Run: `cargo test --workspace`
Expected: PASS. The engine still passes empty observations, so no track forms in a simulation yet, but `PatrolBrain` now carries a `Perception`, so every digest changes.

- [ ] **Step 6: Lint, check parity, commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
python tools/check_boundary.py
bash tools/parity/parity.sh
git add crates/skein-autonomy/src/track/tracker.rs crates/skein-autonomy/src/track/mod.rs crates/skein-autonomy/src/lib.rs crates/skein-autonomy/src/patrol.rs crates/skein-autonomy/tests/common/mod.rs crates/skein-autonomy/tests/tracking.rs
git commit -m "feat(autonomy): track own detections and report confirmed tracks at 2 Hz"
```

---

### Task 7: Track-to-track fusion at drones and the ground station

**Files:**
- Modify: `crates/skein-autonomy/src/track/tracker.rs` (replace), `crates/skein-autonomy/src/station.rs`
- Create: `crates/skein-autonomy/tests/fusion.rs`, `crates/skein-autonomy/tests/crossing.rs`

**Interfaces:**
- Consumes: Task 6's `Perception`, `Track::confirmed`; `fusion::covariance_intersection`; `linalg::{mahalanobis2, add, vec_sub}`; `view::StationView`.
- Produces: `Perception::step_station(&StationView)`; `step_drone` now also fuses received reports and merges duplicates; `StationBrain::picture() -> &[Track]`: the operator picture, in identity order.

Report fusion, at a drone or the station, each tick:
1. Every received `TrackReport` is predicted from its message's `sent_tick` to the receiver's tick. Reports are sorted by (source, identity) and de-duplicated on that pair (a relayed copy in M2 must not start a second track), then processed one source at a time in ascending source order.
2. **Identity first**: a report whose identity the node already holds fuses into that track with Covariance Intersection, whatever the kinematic distance; this follows a reporter through maneuvers.
3. The source's remaining reports are assigned to the node's remaining tracks by gated global nearest neighbour on position (`S = P_track + P_report`, gate `tracking.gate`); a matched pair fuses, and the track takes the lower identity (spec §6.3).
4. A report left over starts a confirmed track under the reporter's identity.

After all updates, pairs of tracks whose full states agree within `merge_gate` (4-dof chi-square at 95 %, `S = Pa + Pb`) merge with Covariance Intersection; the lower identity survives. A cheap bound, `|Δp|² / trace(S_pos)`, rejects most pairs before any factorization. The ground station runs the same code on reports alone and drops tracks after `station_drop_s` (30 s) without a contributing measurement.

- [ ] **Step 1: Write the failing tests**

Create `crates/skein-autonomy/tests/fusion.rs`:
```rust
//! Track-to-track fusion at drones and the ground station (spec §6.3).

mod common;

use common::{det, drone_view, id, report, station_view, world};
use skein_autonomy::{Perception, Role, StationBrain, TrackStatus};
use skein_model::geom::Vec2;
use skein_model::msg::Payload;
use skein_model::view::StationIntents;

const P: Vec2 = Vec2::new(1000.0, 1000.0);
const EAST: Vec2 = Vec2::new(10.0, 0.0);

#[test]
fn the_station_adopts_a_reported_track_and_predicts_it_to_its_tick() {
    let w = world();
    let mut s = Perception::default();
    let inbox = [report(4, 10, id(4, 0), P, EAST)];
    s.step_station(&station_view(&w, 11, &inbox));
    let t = &s.tracks()[0];
    assert_eq!(
        (t.id, t.status, t.meas_tick, t.own_tick),
        (id(4, 0), TrackStatus::Confirmed, 10, None)
    );
    assert!(
        (t.est.x[0] - 1001.0).abs() < 1e-9,
        "predicted one tick at 10 m/s"
    );
}

#[test]
fn reports_about_one_vehicle_converge_on_the_lower_identity() {
    let w = world();
    let mut s = Perception::default();
    let inbox = [
        report(7, 10, id(7, 0), P, EAST),
        report(4, 10, id(4, 2), P + Vec2::new(2.0, 0.0), EAST),
    ];
    s.step_station(&station_view(&w, 11, &inbox));
    assert_eq!(s.tracks().len(), 1);
    assert_eq!(s.tracks()[0].id, id(4, 2));
}

#[test]
fn a_reporter_is_followed_by_identity_through_a_maneuver() {
    let w = world();
    let mut s = Perception::default();
    s.step_station(&station_view(&w, 11, &[report(4, 10, id(4, 0), P, EAST)]));
    // Two seconds later the vehicle has turned back: 130 m from the prediction, far outside the
    // gate. The same identity still fuses instead of starting a second track.
    let back = [report(4, 30, id(4, 0), Vec2::new(900.0, 1000.0), -EAST)];
    s.step_station(&station_view(&w, 31, &back));
    assert_eq!(s.tracks().len(), 1);
    let t = &s.tracks()[0];
    assert_eq!((t.id, t.meas_tick), (id(4, 0), 30));
    assert!((t.est.pos() - Vec2::new(899.0, 1000.0)).norm() < 20.0);
}

#[test]
fn station_tracks_drop_after_thirty_seconds_without_a_measurement() {
    let w = world();
    let mut s = Perception::default();
    s.step_station(&station_view(&w, 11, &[report(4, 10, id(4, 0), P, EAST)]));
    for k in 12..=310 {
        s.step_station(&station_view(&w, k, &[]));
    }
    assert_eq!(s.tracks().len(), 1, "300 ticks since the measurement");
    s.step_station(&station_view(&w, 311, &[]));
    assert!(s.tracks().is_empty());
}

#[test]
fn duplicates_from_one_source_merge_into_the_lower_identity() {
    let w = world();
    let mut s = Perception::default();
    let inbox = [
        report(4, 10, id(4, 0), P, EAST),
        report(4, 10, id(4, 1), P + Vec2::new(1.0, 0.0), EAST),
    ];
    s.step_station(&station_view(&w, 11, &inbox));
    assert_eq!(s.tracks().len(), 1);
    assert_eq!(s.tracks()[0].id, id(4, 0));
}

#[test]
fn a_drone_fuses_a_report_into_its_own_track_and_reports_the_shared_identity() {
    let w = world();
    let here = Vec2::new(1500.0, 1500.0);
    let at = |k: u64| Vec2::new(1600.0 + k as f64, 1500.0);
    let mut p = Perception::new(Role::Drone);
    for k in 1..=2 {
        p.step_drone(&drone_view(&w, k, 5, here, &[], &[det(k, at(k))]));
    }
    assert_eq!(p.tracks()[0].id, id(5, 0));
    let inbox = [report(3, 2, id(3, 4), at(2), EAST)];
    p.step_drone(&drone_view(&w, 3, 5, here, &inbox, &[det(3, at(3))]));
    assert_eq!(p.tracks().len(), 1);
    let t = &p.tracks()[0];
    assert_eq!((t.id, t.own_tick), (id(3, 4), Some(3)));
    // Drone 5 reports on ticks where (tick + 5) is a multiple of 5.
    let seen = [det(5, at(5))];
    let v = drone_view(&w, 5, 5, here, &[], &seen);
    p.step_drone(&v);
    let mut out = Vec::new();
    p.reports(&v, |_| true, &mut out);
    assert!(
        matches!(&out[0].payload, Payload::TrackReport(r) if r.id == id(3, 4) && r.source == 5)
    );
}

#[test]
fn the_station_brain_builds_the_operator_picture() {
    let w = world();
    let mut station = StationBrain::default();
    let mut out = StationIntents::default();
    station.decide(
        &station_view(&w, 11, &[report(4, 10, id(4, 0), P, EAST)]),
        &mut out,
    );
    assert_eq!(station.picture().len(), 1);
    assert_eq!(station.picture()[0].id, id(4, 0));
}
```

Create `crates/skein-autonomy/tests/crossing.rs` (it counts identity changes where two vehicles meet and prints them for the release note; it gates only on each vehicle keeping a track):
```rust
//! Crossing vehicles: global nearest neighbour can swap identities where tracks meet (spec §6.10
//! names JPDA or multiple-hypothesis tracking as the upgrade). These tests count swaps and print
//! them for the release note (`cargo test -p skein-autonomy --test crossing -- --nocapture`);
//! they gate only on the tracker keeping one track per vehicle.

mod common;

use common::{DT, drone_view, world};
use skein_autonomy::{Perception, Role, Track};
use skein_model::geom::Vec2;
use skein_model::msg::TrackId;
use skein_model::rng::{Stream, draw, normal, unit};
use skein_model::sensor::{Detection, sort_detections};

const CENTER: Vec2 = Vec2::new(1500.0, 1500.0);
const SIGMA: f64 = 6.0;

/// The track nearest `p`, if any lies within 30 m.
fn nearest(tracks: &[Track], p: Vec2) -> Option<TrackId> {
    tracks
        .iter()
        .map(|t| (t.id, (t.est.pos() - p).norm()))
        .filter(|(_, d)| *d < 30.0)
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(id, _)| id)
}

/// Two vehicles pass the drone's position at the same moment (tick 150). Returns how many of
/// the two vehicles are held by a different track identity after the crossing than before.
fn swaps(seed: u64, a: fn(f64) -> Vec2, b: fn(f64) -> Vec2) -> usize {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    let mut before = [None, None];
    for k in 1..=300u64 {
        let t = k as f64 * DT - 15.0;
        let mut dets = Vec::new();
        for (v, pos) in [a(t), b(t)].into_iter().enumerate() {
            let key = seed * 16 + v as u64;
            if unit(draw(key, Stream::Autonomy, 0, k, 0)) < 0.9 {
                let noise = |i| {
                    SIGMA
                        * normal(
                            draw(key, Stream::Autonomy, 1, k, i),
                            draw(key, Stream::Autonomy, 1, k, i + 1),
                        )
                };
                dets.push(Detection {
                    tick: k,
                    pos: pos + Vec2::new(noise(0), noise(2)),
                    cov: [[SIGMA * SIGMA, 0.0], [0.0, SIGMA * SIGMA]],
                });
            }
        }
        sort_detections(&mut dets);
        p.step_drone(&drone_view(&w, k, 1, CENTER, &[], &dets));
        if k == 100 {
            before = [nearest(p.tracks(), a(t)), nearest(p.tracks(), b(t))];
        }
    }
    let t = 300.0 * DT - 15.0;
    let after = [nearest(p.tracks(), a(t)), nearest(p.tracks(), b(t))];
    assert!(
        before.iter().chain(&after).all(Option::is_some),
        "a vehicle lost its track"
    );
    (0..2).filter(|&v| before[v] != after[v]).count()
}

#[test]
fn right_angle_crossing() {
    let east = |t: f64| CENTER + Vec2::new(15.0 * t, 0.0);
    let north = |t: f64| CENTER + Vec2::new(0.0, 15.0 * t);
    let total: usize = (0..20).map(|s| swaps(s, east, north)).sum();
    println!("right-angle crossing: {total} identity changes over 20 seeds × 2 vehicles");
}

#[test]
fn head_on_pass_on_one_road() {
    let east = |t: f64| CENTER + Vec2::new(15.0 * t, 0.0);
    let west = |t: f64| CENTER + Vec2::new(-15.0 * t, 4.0);
    let total: usize = (0..20).map(|s| swaps(s, east, west)).sum();
    println!("head-on pass: {total} identity changes over 20 seeds × 2 vehicles");
}
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-autonomy --test fusion --test crossing`
Expected: FAIL to compile (`step_station`, `StationBrain::picture` not found).

- [ ] **Step 3: Implement report fusion, merging and the station role**

Replace `crates/skein-autonomy/src/track/tracker.rs` with the version below. Relative to Task 6 it adds: the imports of `covariance_intersection`, `linalg`, `Message` and `StationView`; the `Received` struct; `ingest_reports` and `merge_duplicates` calls in `step_drone`; `step_station`; `ingest_reports`, `ingest_source` and `merge_duplicates`; and the helpers `position_distance2`, `same_object`, `fuse_into`, `merge_into`. Nothing else changes.
```rust
//! Per-node perception (spec §6.2–6.3). A drone predicts its tracks, fuses the track reports it
//! received, associates its own detections, confirms and drops tracks, merges duplicates and
//! reports the tracks it observes. The ground station runs the same code on reports alone; its
//! tracks are the operator picture. Everything iterates in track-identity or source order, so the
//! result never depends on the order in which nodes are processed.

use crate::track::assign::assign;
use crate::track::fusion::covariance_intersection;
use crate::track::kf::{self, Estimate};
use serde::{Deserialize, Serialize};
use skein_model::linalg;
use skein_model::msg::{Dest, Message, NodeId, Payload, TrackId, TrackReport};
use skein_model::params::TrackingParams;
use skein_model::sensor::{Detection, observable};
use skein_model::view::{LocalView, Outgoing, StationView};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum TrackStatus {
    Tentative,
    Confirmed,
}

/// Where a `Perception` runs: drones track their own detections; the ground station only fuses.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Role {
    Drone,
    Station,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Track {
    pub id: TrackId,
    pub status: TrackStatus,
    /// The estimate at the node's current tick.
    pub est: Estimate,
    /// The latest tick of a measurement that contributed, own or reported.
    pub meas_tick: u64,
    /// The latest tick one of this node's own detections updated the track.
    pub own_tick: Option<u64>,
    /// Normalized innovation squared of the latest own update (spec §6.2).
    pub nis: f64,
    /// Tentative tracks: detections among sensing opportunities, newest in bit 0.
    hits: u8,
    /// Tentative tracks: sensing opportunities since birth, saturating.
    opportunities: u8,
}

impl Track {
    /// A confirmed track that this node did not observe itself, e.g. one adopted from a report.
    pub fn confirmed(id: TrackId, est: Estimate, meas_tick: u64) -> Self {
        Self {
            id,
            status: TrackStatus::Confirmed,
            est,
            meas_tick,
            own_tick: None,
            nis: 0.0,
            hits: 0,
            opportunities: 0,
        }
    }

    pub fn is_confirmed(&self) -> bool {
        self.status == TrackStatus::Confirmed
    }
}

/// A report received this tick, predicted to the receiver's tick.
struct Received {
    source: NodeId,
    id: TrackId,
    est: Estimate,
    meas_tick: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Perception {
    role: Role,
    /// Tracks in identity order.
    tracks: Vec<Track>,
    next_seq: u32,
    /// The tick the tracks are predicted to.
    tick: u64,
    /// The tick of this drone's previous report round (0 before the first).
    last_report_tick: u64,
}

/// The ground station's perception.
impl Default for Perception {
    fn default() -> Self {
        Self::new(Role::Station)
    }
}

impl Perception {
    pub fn new(role: Role) -> Self {
        Self {
            role,
            tracks: Vec::new(),
            next_seq: 0,
            tick: 0,
            last_report_tick: 0,
        }
    }

    pub fn role(&self) -> Role {
        self.role
    }

    /// Tracks in identity order.
    pub fn tracks(&self) -> &[Track] {
        &self.tracks
    }

    pub fn track(&self, id: TrackId) -> Option<&Track> {
        self.tracks
            .binary_search_by(|t| t.id.cmp(&id))
            .ok()
            .map(|i| &self.tracks[i])
    }

    /// One tick for a drone: predict, fuse received reports, associate own detections, confirm
    /// or delete tentative tracks, start new ones, drop stale tracks and merge duplicates.
    pub fn step_drone(&mut self, view: &LocalView<'_>) {
        let p = view.tracking;
        self.advance(view.tick, view.dt, p);
        self.ingest_reports(view.inbox, view.tick, view.dt, p);
        let (updated, used) = self.ingest_detections(view.observations, view.tick, p);
        self.lifecycle(view, &updated);
        self.births(view.observations, &used, view.id, view.tick, p);
        self.drop_stale(view.tick, TrackingParams::ticks(p.drone_drop_s, view.dt));
        self.merge_duplicates(p);
    }

    /// One tick for the ground station: predict, fuse received reports, drop stale tracks and
    /// merge duplicates.
    pub fn step_station(&mut self, view: &StationView<'_>) {
        let p = view.tracking;
        self.advance(view.tick, view.dt, p);
        self.ingest_reports(view.inbox, view.tick, view.dt, p);
        self.drop_stale(view.tick, TrackingParams::ticks(p.station_drop_s, view.dt));
        self.merge_duplicates(p);
    }

    /// On this drone's 2 Hz phase, report every confirmed track that `wanted` accepts and that one
    /// of this drone's own detections updated since its previous report round (spec §6.3).
    pub fn reports(
        &mut self,
        view: &LocalView<'_>,
        wanted: impl Fn(&Track) -> bool,
        out: &mut Vec<Outgoing>,
    ) {
        let period = view.tracking.report_period_ticks(view.dt);
        if !(view.tick + u64::from(view.id)).is_multiple_of(period) {
            return;
        }
        for t in &self.tracks {
            let fresh = t.own_tick.is_some_and(|k| k > self.last_report_tick);
            if t.is_confirmed() && fresh && wanted(t) {
                out.push(Outgoing {
                    to: Dest::Broadcast,
                    payload: Payload::TrackReport(TrackReport {
                        id: t.id,
                        state: t.est.x,
                        cov: t.est.p,
                        meas_tick: t.meas_tick,
                        source: view.id,
                    }),
                });
            }
        }
        self.last_report_tick = view.tick;
    }

    /// Predict every track to `tick`.
    fn advance(&mut self, tick: u64, dt: f64, p: &TrackingParams) {
        let span = tick.saturating_sub(self.tick) as f64 * dt;
        if span > 0.0 {
            for t in &mut self.tracks {
                t.est = kf::predict(&t.est, p.process_noise, span);
            }
        }
        self.tick = tick;
    }

    /// Fuse every received track report, one source at a time in ascending source order.
    fn ingest_reports(&mut self, inbox: &[Message], tick: u64, dt: f64, p: &TrackingParams) {
        let mut reports: Vec<Received> = inbox
            .iter()
            .filter_map(|msg| match &msg.payload {
                Payload::TrackReport(r) => Some(Received {
                    source: r.source,
                    id: r.id,
                    est: kf::predict(
                        &Estimate {
                            x: r.state,
                            p: r.cov,
                        },
                        p.process_noise,
                        tick.saturating_sub(msg.sent_tick) as f64 * dt,
                    ),
                    meas_tick: r.meas_tick,
                }),
                _ => None,
            })
            .collect();
        reports.sort_by(|a, b| a.source.cmp(&b.source).then(a.id.cmp(&b.id)));
        // A relayed duplicate (M2) must not create a second track with the same identity.
        reports.dedup_by(|a, b| a.source == b.source && a.id == b.id);
        let mut start = 0;
        while start < reports.len() {
            let source = reports[start].source;
            let len = reports[start..].partition_point(|r| r.source == source);
            self.ingest_source(&reports[start..start + len], p);
            start += len;
        }
    }

    /// Reports from one source: identity matches first, then gated global nearest neighbour on
    /// position; each report left over starts a confirmed track under the reporter's identity.
    fn ingest_source(&mut self, reports: &[Received], p: &TrackingParams) {
        let mut taken = vec![false; self.tracks.len()];
        let mut pending = Vec::new();
        for (i, r) in reports.iter().enumerate() {
            match self.tracks.binary_search_by(|t| t.id.cmp(&r.id)) {
                Ok(k) if !taken[k] => {
                    taken[k] = true;
                    fuse_into(&mut self.tracks[k], r);
                }
                _ => pending.push(i),
            }
        }
        let free: Vec<usize> = (0..self.tracks.len()).filter(|&k| !taken[k]).collect();
        let tracks = &self.tracks;
        let pairs = assign(pending.len(), free.len(), |a, b| {
            position_distance2(&tracks[free[b]].est, &reports[pending[a]].est)
                .filter(|&d2| d2 <= p.gate)
        });
        for (a, pick) in pairs.iter().enumerate() {
            let r = &reports[pending[a]];
            match pick {
                Some(b) => fuse_into(&mut self.tracks[free[*b]], r),
                None => self.tracks.push(Track::confirmed(r.id, r.est, r.meas_tick)),
            }
        }
        self.tracks.sort_by(|a, b| a.id.cmp(&b.id));
    }

    /// Associate this tick's detections with tracks (gated global nearest neighbour) and update
    /// the matched tracks. Returns which tracks were updated and which detections were used.
    fn ingest_detections(
        &mut self,
        dets: &[Detection],
        tick: u64,
        p: &TrackingParams,
    ) -> (Vec<bool>, Vec<bool>) {
        let mut updated = vec![false; self.tracks.len()];
        let mut used = vec![false; dets.len()];
        // Confirmed tracks choose first, so a new track's wide gate cannot take a detection that
        // an established track explains.
        for confirmed in [true, false] {
            let rows: Vec<usize> = (0..self.tracks.len())
                .filter(|&t| self.tracks[t].is_confirmed() == confirmed)
                .collect();
            let cols: Vec<usize> = (0..dets.len()).filter(|&d| !used[d]).collect();
            let tracks = &self.tracks;
            let pairs = assign(rows.len(), cols.len(), |a, b| {
                let det = &dets[cols[b]];
                kf::innovation(&tracks[rows[a]].est, det.pos, &det.cov)
                    .map(|inn| inn.d2)
                    .filter(|&d2| d2 <= p.gate)
            });
            for (a, pick) in pairs.iter().enumerate() {
                let Some(b) = *pick else { continue };
                let (t, d) = (rows[a], cols[b]);
                if let Some((est, nis)) = kf::update(&self.tracks[t].est, dets[d].pos, &dets[d].cov)
                {
                    let track = &mut self.tracks[t];
                    track.est = est;
                    track.nis = nis;
                    track.meas_tick = tick;
                    track.own_tick = Some(tick);
                    updated[t] = true;
                    used[d] = true;
                }
            }
        }
        (updated, used)
    }

    /// Confirm or delete tentative tracks. A sensing opportunity is a tick on which this drone
    /// detected the track, or on which the track's predicted position is inside this drone's
    /// field of regard with terrain line of sight on the public map.
    fn lifecycle(&mut self, view: &LocalView<'_>, updated: &[bool]) {
        let p = view.tracking;
        let window = (1u16 << p.confirm_window) - 1;
        let mut keep = vec![true; self.tracks.len()];
        for (k, t) in self.tracks.iter_mut().enumerate() {
            if t.is_confirmed() {
                continue;
            }
            let hit = updated[k];
            if !hit
                && observable(view.sensor, view.map.terrain, view.nav.pos, t.est.pos()).is_none()
            {
                continue;
            }
            t.hits = (t.hits << 1) | u8::from(hit);
            t.opportunities = t.opportunities.saturating_add(1);
            if (u16::from(t.hits) & window).count_ones() >= u32::from(p.confirm_hits) {
                t.status = TrackStatus::Confirmed;
            } else if t.opportunities >= p.confirm_window {
                keep[k] = false;
            }
        }
        let mut flags = keep.into_iter();
        self.tracks.retain(|_| flags.next().unwrap_or(true));
    }

    /// Start a tentative track for every detection no track took: its first sensing opportunity
    /// and its first hit.
    fn births(
        &mut self,
        dets: &[Detection],
        used: &[bool],
        node: NodeId,
        tick: u64,
        p: &TrackingParams,
    ) {
        for (det, _) in dets.iter().zip(used).filter(|(_, u)| !**u) {
            let id = TrackId {
                origin: node,
                seq: self.next_seq,
            };
            self.next_seq += 1;
            self.tracks.push(Track {
                id,
                status: TrackStatus::Tentative,
                est: kf::initiate(det.pos, &det.cov, p.initial_speed_sd),
                meas_tick: tick,
                own_tick: Some(tick),
                nis: 0.0,
                hits: 1,
                opportunities: 1,
            });
        }
        self.tracks.sort_by(|a, b| a.id.cmp(&b.id));
    }

    fn drop_stale(&mut self, tick: u64, after: u64) {
        self.tracks
            .retain(|t| tick.saturating_sub(t.meas_tick) <= after);
    }

    /// Merge pairs of tracks whose full states agree within `merge_gate` (4-dof chi-square). The
    /// lower identity survives (spec §6.3).
    fn merge_duplicates(&mut self, p: &TrackingParams) {
        'scan: loop {
            for i in 0..self.tracks.len() {
                for j in (i + 1)..self.tracks.len() {
                    if same_object(&self.tracks[i].est, &self.tracks[j].est, p.merge_gate) {
                        let gone = self.tracks.remove(j);
                        merge_into(&mut self.tracks[i], &gone);
                        continue 'scan;
                    }
                }
            }
            break;
        }
    }
}

/// Squared Mahalanobis distance between two position estimates, `S = Pa + Pb`.
fn position_distance2(a: &Estimate, b: &Estimate) -> Option<f64> {
    let d = [b.x[0] - a.x[0], b.x[1] - a.x[1]];
    linalg::mahalanobis2(&d, &linalg::add(&a.pos_cov(), &b.pos_cov()))
}

/// Whether two estimates' full states agree within `gate`, with `S = Pa + Pb`. The full distance
/// is at least `|Δp|² / trace(S_pos)`, which rejects most pairs without a factorization.
fn same_object(a: &Estimate, b: &Estimate, gate: f64) -> bool {
    let (de, dn) = (b.x[0] - a.x[0], b.x[1] - a.x[1]);
    let pos_trace = a.p[0][0] + a.p[1][1] + b.p[0][0] + b.p[1][1];
    if de * de + dn * dn > gate * pos_trace {
        return false;
    }
    let d = linalg::vec_sub(&b.x, &a.x);
    linalg::mahalanobis2(&d, &linalg::add(&a.p, &b.p)).is_some_and(|d2| d2 < gate)
}

fn fuse_into(track: &mut Track, r: &Received) {
    if let Some(f) = covariance_intersection(&track.est, &r.est) {
        track.est = f.est;
    }
    track.meas_tick = track.meas_tick.max(r.meas_tick);
    track.id = track.id.min(r.id);
    track.status = TrackStatus::Confirmed;
}

fn merge_into(keep: &mut Track, gone: &Track) {
    if let Some(f) = covariance_intersection(&keep.est, &gone.est) {
        keep.est = f.est;
    }
    keep.meas_tick = keep.meas_tick.max(gone.meas_tick);
    keep.own_tick = keep.own_tick.max(gone.own_tick);
    if gone.is_confirmed() {
        keep.status = TrackStatus::Confirmed;
    }
    keep.hits |= gone.hits;
    keep.opportunities = keep.opportunities.max(gone.opportunities);
}
```

In `crates/skein-autonomy/src/station.rs`:
- replace the module comment with:
```rust
//! The ground station: builds the operator's picture of its own fleet from heartbeats, fuses the
//! drones' track reports into the operator picture (M1a) and relays operator intent to the fleet.
```
- add `use crate::track::{Perception, Track};` above `use serde::{Deserialize, Serialize};`;
- add the field `picture: Perception,` after `patrol_seq: u64,` (the derived `Default` gives the station's perception);
- add after `pub fn fleet(…)`:
```rust
    /// The operator picture: the station's fused tracks, in identity order (spec §6.3).
    pub fn picture(&self) -> &[Track] {
        self.picture.tracks()
    }
```
- in `decide`, add `self.picture.step_station(view);` immediately before `for input in view.operator_inputs {`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-autonomy`
Expected: PASS, including 7 `fusion` tests and 2 `crossing` tests.

Run: `cargo test -p skein-autonomy --test crossing -- --nocapture`
Expected output includes `right-angle crossing: 6 identity changes over 20 seeds × 2 vehicles` and `head-on pass: 0 identity changes over 20 seeds × 2 vehicles` (the prototype's values; keep whatever this prints for the release note).

- [ ] **Step 5: Lint, check parity, commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/parity/parity.sh
git add crates/skein-autonomy/src/track/tracker.rs crates/skein-autonomy/src/station.rs crates/skein-autonomy/tests/fusion.rs crates/skein-autonomy/tests/crossing.rs
git commit -m "feat(autonomy): fuse track reports at drones and build the operator picture"
```

---

### Task 8: Sensing in the tick loop and message accounting

**Files:**
- Create: `crates/skein-engine/src/sensing.rs`
- Modify: `crates/skein-engine/src/lib.rs`, `crates/skein-engine/src/sim.rs`

**Interfaces:**
- Consumes: `sensor::{observable, sort_detections, Detection}`, `SensorParams::{pd, sigma}`, `rng::{draw, unit, normal, Stream::{SensorDetect, SensorNoise}}`, `vehicles::pose`, `StationBrain::picture`, `PatrolBrain::perception`.
- Produces:
  - `sensing::{SensingInput { seed, tick, params: &SensorParams, terrain: &Terrain, vehicles: &[Vec2] }, pair_key(drone, vehicle) -> u64, sense(&SensingInput, sensors: impl Iterator<Item = (NodeId, Vec3)>, out: &mut [Vec<Detection>], detected: &mut [bool])}`.
  - `Metrics` gains `bytes_sent: u64`, `sent_by_node: Vec<u64>`, `bytes_by_node: Vec<u64>` (index = node id; 0 is the ground station). A message's size is its postcard encoding (`postcard::experimental::serialized_size`), about 53 bytes for a heartbeat and 175 for a track report.
  - `Sim::operator_picture() -> &[Track]` and `Sim::observations() -> &[Vec<Detection>]` (each drone's detections from the latest tick, by drone index).

Sensing is tick step 3 (spec §5.1, §6.1). For each drone, in drone order, and each vehicle, in vehicle order: skip the pair unless `observable` (horizontal range, then slant range and a 10° depression angle, then a terrain ray to a point 2 m above the vehicle; only the roughly 59 pairs per tick inside the field of regard pay for the ray); detect with probability `pd(r)` using the draw `(seed, SensorDetect, pair_key, tick, 0)`; add per-axis noise `σ(r)` from `(seed, SensorNoise, pair_key, tick, 0..4)`. `pair_key = (drone << 32) | vehicle`, so a pair's draws never shift when drones or vehicles are added. Each drone's list is sorted by position, so neither content nor order names a vehicle. The engine keeps which vehicles were detected (for the evaluator, Task 9); the drone never sees it. The lists are recomputed every tick and consumed in step 5 of the same tick, so they are not simulation state and are not digested.

- [ ] **Step 1: Write the failing tests**

Create `crates/skein-engine/src/sensing.rs` with only its tests:
```rust
#[cfg(test)]
mod tests {
    use super::*;

    fn flat() -> Terrain {
        Terrain::from_heights("flat", 301, 301, 10.0, vec![100.0; 301 * 301]).unwrap()
    }

    #[test]
    fn detection_rate_and_noise_follow_the_sensor_model() {
        let terrain = flat();
        let params = SensorParams::default();
        // Straight down, 500 m slant range to the target point 2 m above the ground.
        let sensor = Vec3::new(1500.0, 1500.0, 602.0);
        let vehicle = [Vec2::new(1500.0, 1500.0)];
        let (mut hits, mut sum, mut sum_sq) = (0u32, 0.0, 0.0);
        let n = 20_000;
        let mut out = vec![Vec::new()];
        let mut detected = vec![false];
        for tick in 0..n {
            let input = SensingInput {
                seed: 3,
                tick,
                params: &params,
                terrain: &terrain,
                vehicles: &vehicle,
            };
            sense(&input, [(1, sensor)].into_iter(), &mut out, &mut detected);
            assert_eq!(detected[0], !out[0].is_empty());
            if let Some(d) = out[0].first() {
                hits += 1;
                let e = d.pos.e - 1500.0;
                sum += e;
                sum_sq += e * e;
                assert_eq!(d.cov, [[64.0, 0.0], [0.0, 64.0]]);
            }
        }
        let rate = f64::from(hits) / n as f64;
        assert!((rate - params.pd(500.0)).abs() < 0.01, "rate {rate}");
        let mean = sum / f64::from(hits);
        let sd = (sum_sq / f64::from(hits) - mean * mean).sqrt();
        assert!(
            mean.abs() < 0.2 && (sd - 8.0).abs() < 0.25,
            "mean {mean}, sd {sd}"
        );
    }

    #[test]
    fn a_pairs_draws_do_not_depend_on_other_drones() {
        let terrain = flat();
        let params = SensorParams::default();
        let vehicles = [Vec2::new(1400.0, 1500.0), Vec2::new(1600.0, 1520.0)];
        let a = Vec3::new(1500.0, 1500.0, 352.0);
        let b = Vec3::new(1450.0, 1450.0, 352.0);
        for tick in 0..50 {
            let input = SensingInput {
                seed: 9,
                tick,
                params: &params,
                terrain: &terrain,
                vehicles: &vehicles,
            };
            let mut both = vec![Vec::new(), Vec::new()];
            let mut alone = vec![Vec::new()];
            let mut detected = vec![false; 2];
            sense(
                &input,
                [(1, a), (2, b)].into_iter(),
                &mut both,
                &mut detected,
            );
            sense(&input, [(2, b)].into_iter(), &mut alone, &mut detected);
            assert_eq!(both[1], alone[0]);
        }
    }

    #[test]
    fn each_drones_detections_are_sorted_by_position() {
        let terrain = flat();
        let params = SensorParams {
            pd_max: 1.0,
            ..SensorParams::default()
        };
        let vehicles: Vec<Vec2> = (0..8)
            .map(|i| {
                Vec2::new(
                    1700.0 - 50.0 * f64::from(i),
                    1500.0 + 7.0 * f64::from(i % 3),
                )
            })
            .collect();
        let input = SensingInput {
            seed: 1,
            tick: 1,
            params: &params,
            terrain: &terrain,
            vehicles: &vehicles,
        };
        let mut out = vec![Vec::new()];
        let mut detected = vec![false; 8];
        sense(
            &input,
            [(4, Vec3::new(1500.0, 1500.0, 352.0))].into_iter(),
            &mut out,
            &mut detected,
        );
        assert_eq!(out[0].len(), detected.iter().filter(|d| **d).count());
        assert!(out[0].len() >= 6, "{} of 8 detected", out[0].len());
        assert!(out[0].windows(2).all(|w| w[0].pos.e <= w[1].pos.e));
    }
}
```
and add `pub mod sensing;` after `pub mod scenario;` in `crates/skein-engine/src/lib.rs`.

Add to the test module in `crates/skein-engine/src/sim.rs`, before `a_long_run_stays_finite_and_needs_no_guard`:
```rust
    #[test]
    fn drones_detect_vehicles_and_the_station_builds_an_operator_picture() {
        let mut s = sim(1);
        for _ in 0..600 {
            s.step();
        }
        let b = s.bundle();
        let truth: Vec<Vec2> = s
            .vehicles()
            .iter()
            .map(|v| vehicles::pose(v, &b.roads, &b.terrain).0.horiz())
            .collect();
        let fresh: Vec<_> = s
            .operator_picture()
            .iter()
            .filter(|t| s.tick() - t.meas_tick <= 10)
            .collect();
        assert!(!fresh.is_empty(), "no fresh operator track after 60 s");
        for t in fresh {
            let miss = truth
                .iter()
                .map(|p| (*p - t.est.pos()).norm())
                .fold(f64::INFINITY, f64::min);
            assert!(miss < 60.0, "track {:?} is {miss} m from every vehicle", t.id);
        }
    }

    #[test]
    fn identities_stay_unique_and_covariances_healthy_through_a_long_run() {
        let mut s = sim(5);
        for _ in 0..3000 {
            s.step();
            let mut pictures: Vec<&[Track]> = s
                .drones()
                .iter()
                .map(|d| match &d.brain {
                    DroneBrain::Patrol(b) => b.perception().tracks(),
                })
                .collect();
            pictures.push(s.operator_picture());
            for tracks in pictures {
                // Strictly ascending identities: sorted and never duplicated.
                assert!(tracks.windows(2).all(|w| w[0].id < w[1].id));
                for t in tracks {
                    assert!(t.est.x.iter().all(|v| v.is_finite()));
                    assert!(
                        skein_model::linalg::cholesky(&t.est.p).is_some(),
                        "covariance of {:?} is not positive definite at tick {}",
                        t.id,
                        s.tick()
                    );
                }
            }
        }
    }

    #[test]
    fn observations_are_this_ticks_and_sorted() {
        let mut s = sim(2);
        let mut seen = 0;
        for _ in 0..200 {
            s.step();
            for list in s.observations() {
                seen += list.len();
                assert!(list.iter().all(|d| d.tick == s.tick()));
                assert!(list.windows(2).all(|w| w[0].pos.e <= w[1].pos.e));
            }
        }
        assert!(seen > 0);
    }

    #[test]
    fn every_message_is_counted_with_its_encoded_size() {
        let mut s = sim(1);
        for _ in 0..300 {
            s.step();
        }
        let m = s.metrics();
        assert_eq!(m.sent_by_node.len(), 9);
        assert_eq!(m.sent_by_node.iter().sum::<u64>(), m.messages_sent);
        assert_eq!(m.bytes_by_node.iter().sum::<u64>(), m.bytes_sent);
        assert_eq!(m.sent_by_node[0], 0, "the station sends nothing without operator input");
        let mean = m.bytes_sent as f64 / m.messages_sent as f64;
        // Heartbeats encode to about 53 bytes and track reports to about 175.
        assert!((40.0..200.0).contains(&mean), "mean message size {mean}");
    }
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-engine`
Expected: FAIL to compile (`sense`, `SensingInput`, `operator_picture`, `observations`, `sent_by_node` not found).

- [ ] **Step 3: Implement sensing**

In `crates/skein-engine/src/sensing.rs`, insert above the tests:
```rust
//! Sensing, tick step 3 (spec §6.1): which drones detect which vehicles this tick, with
//! range-dependent detection probability and position noise. Only the engine sees truth; each
//! drone receives detections without identity, sorted by position.

use skein_model::geom::{Vec2, Vec3};
use skein_model::msg::NodeId;
use skein_model::params::SensorParams;
use skein_model::rng::{self, Stream};
use skein_model::sensor::{Detection, observable, sort_detections};
use skein_model::terrain::Terrain;

/// What the sensors look at this tick.
pub struct SensingInput<'a> {
    pub seed: u64,
    pub tick: u64,
    pub params: &'a SensorParams,
    pub terrain: &'a Terrain,
    /// Ground position of every vehicle, by vehicle index.
    pub vehicles: &'a [Vec2],
}

/// The randomness key of one (drone, vehicle) pair: its draws never shift when other drones or
/// vehicles are added.
pub fn pair_key(drone: NodeId, vehicle: u32) -> u64 {
    (u64::from(drone) << 32) | u64::from(vehicle)
}

/// Fill `out[i]` with the detections of the `i`-th sensor and set `detected[v]` when any sensor
/// detected vehicle `v`. Only pairs inside the field of regard pay for a terrain ray test.
pub fn sense(
    input: &SensingInput<'_>,
    sensors: impl Iterator<Item = (NodeId, Vec3)>,
    out: &mut [Vec<Detection>],
    detected: &mut [bool],
) {
    let p = input.params;
    detected.fill(false);
    for ((drone, pos), list) in sensors.zip(out.iter_mut()) {
        list.clear();
        for (v, &ground) in input.vehicles.iter().enumerate() {
            let Some(range) = observable(p, input.terrain, pos, ground) else {
                continue;
            };
            let key = pair_key(drone, v as u32);
            let draw = |stream, index| rng::draw(input.seed, stream, key, input.tick, index);
            if rng::unit(draw(Stream::SensorDetect, 0)) >= p.pd(range) {
                continue;
            }
            let sigma = p.sigma(range);
            let noise = |i| {
                sigma
                    * rng::normal(
                        draw(Stream::SensorNoise, i),
                        draw(Stream::SensorNoise, i + 1),
                    )
            };
            list.push(Detection {
                tick: input.tick,
                pos: ground + Vec2::new(noise(0), noise(2)),
                cov: [[sigma * sigma, 0.0], [0.0, sigma * sigma]],
            });
            detected[v] = true;
        }
        sort_detections(list);
    }
}
```

- [ ] **Step 4: Wire sensing and message accounting into the simulation**

In `crates/skein-engine/src/sim.rs`:

Imports: add `use crate::sensing::{self, SensingInput};` after `use crate::scenario::ScenarioBundle;`; replace `use skein_autonomy::{DroneAutonomy, FleetEntry, PatrolBrain, StationBrain};` with `use skein_autonomy::{DroneAutonomy, FleetEntry, PatrolBrain, StationBrain, Track};`; add `use skein_model::sensor::Detection;` after `use skein_model::rng::{self, AgentKey, Stream};`.

Replace the `Metrics` struct with:
```rust
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Metrics {
    pub clearance_interventions: u64,
    pub messages_sent: u64,
    pub messages_delivered: u64,
    pub inputs_applied: u64,
    /// Encoded (postcard) size of every message sent.
    pub bytes_sent: u64,
    /// Messages and bytes sent by each node; index = node id (0 is the ground station).
    pub sent_by_node: Vec<u64>,
    pub bytes_by_node: Vec<u64>,
}

impl Metrics {
    fn record_send(&mut self, msg: &Message) {
        let bytes = postcard::experimental::serialized_size(msg).unwrap_or(0) as u64;
        self.messages_sent += 1;
        self.bytes_sent += bytes;
        if let Some(n) = self.sent_by_node.get_mut(msg.from as usize) {
            *n += 1;
        }
        if let Some(b) = self.bytes_by_node.get_mut(msg.from as usize) {
            *b += bytes;
        }
    }
}
```

In `pub struct Sim`, add after `due_inputs: Vec<OperatorInput>,`:
```rust
    /// Step 3 output, consumed in step 5 of the same tick: each drone's detections.
    observations: Vec<Vec<Detection>>,
    /// Which vehicles some drone detected this tick (for the evaluator).
    detected: Vec<bool>,
    vehicle_ground: Vec<Vec2>,
```

In `Sim::new`, add `let vehicle_count = sc.vehicles.count as usize;` after `let n = drones.len();`, replace `metrics: Metrics::default(),` with
```rust
                metrics: Metrics {
                    sent_by_node: vec![0; n + 1],
                    bytes_by_node: vec![0; n + 1],
                    ..Metrics::default()
                },
```
and add after `due_inputs: Vec::new(),`:
```rust
            observations: vec![Vec::new(); n],
            detected: vec![false; vehicle_count],
            vehicle_ground: Vec::with_capacity(vehicle_count),
```

Add after `pub fn station_fleet(…)`:
```rust
    /// The operator picture: the ground station's tracks, in identity order.
    pub fn operator_picture(&self) -> &[Track] {
        self.state.station.picture()
    }
    /// Each drone's detections from the latest tick, by drone index.
    pub fn observations(&self) -> &[Vec<Detection>] {
        &self.observations
    }
```

In `step`, replace `        // 3. Sensing arrives in M1.` with:
```rust
        // 3. Sensing: each drone's detections of the vehicles it can see.
        self.vehicle_ground.clear();
        self.vehicle_ground.extend(
            st.vehicles
                .iter()
                .map(|v| vehicles::pose(v, roads, terrain).0.horiz()),
        );
        sensing::sense(
            &SensingInput {
                seed,
                tick: t,
                params: sensor,
                terrain,
                vehicles: &self.vehicle_ground,
            },
            st.drones.iter().map(|d| (d.id, d.kin.pos)),
            &mut self.observations,
            &mut self.detected,
        );
```
and in the `LocalView` literal replace `observations: &[],` with `observations: &self.observations[i],`.

In step 6, replace
```rust
            for o in out.outbox.drain(..) {
                st.channel.send(Message {
                    from: d.id,
                    to: o.to,
                    sent_tick: t,
                    payload: o.payload,
                });
                st.metrics.messages_sent += 1;
            }
```
with
```rust
            for o in out.outbox.drain(..) {
                let msg = Message {
                    from: d.id,
                    to: o.to,
                    sent_tick: t,
                    payload: o.payload,
                };
                st.metrics.record_send(&msg);
                st.channel.send(msg);
            }
```
and in step 7 replace
```rust
        for o in self.station_intents.outbox.drain(..) {
            st.channel.send(Message {
                from: GROUND_STATION,
                to: o.to,
                sent_tick: t,
                payload: o.payload,
            });
            st.metrics.messages_sent += 1;
        }
```
with
```rust
        for o in self.station_intents.outbox.drain(..) {
            let msg = Message {
                from: GROUND_STATION,
                to: o.to,
                sent_tick: t,
                payload: o.payload,
            };
            st.metrics.record_send(&msg);
            st.channel.send(msg);
        }
```

In `load_snapshot`, after the loop that clears `self.inboxes`, add:
```rust
        for list in &mut self.observations {
            list.clear();
        }
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cargo test -p skein-engine`
Expected: PASS, including 3 `sensing` tests and the 4 new `sim` tests. The existing `decisions_do_not_depend_on_iteration_order`, restore and branch tests now run with live tracking and fusion and still pass.

- [ ] **Step 6: Check the cost of a tick**

Run:
```bash
cargo build --release -p skein-cli
./target/release/skein bench --scenario scenarios/valley-watch-m0.json --ticks 2000
```
Expected: `mean_tick_us` of a few hundred microseconds (the prototype: 208 µs over the first 2,000 ticks, 283 µs over the full 12,000; M0 was 3.9 µs). More than 1,000 µs means something is off (for example terrain rays for every pair, or a missed dominance shortcut in Covariance Intersection); find it before continuing.

- [ ] **Step 7: Lint, check parity, commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
bash tools/parity/parity.sh
git add crates/skein-engine/src/sensing.rs crates/skein-engine/src/lib.rs crates/skein-engine/src/sim.rs
git commit -m "feat(engine): sense vehicles each tick and account message load per node"
```

---

### Task 9: The evaluator

**Files:**
- Create: `crates/skein-engine/src/evaluator.rs`
- Modify: `crates/skein-engine/src/lib.rs`, `crates/skein-engine/src/sim.rs`, `crates/skein-engine/src/vehicles.rs`

**Interfaces:**
- Consumes: `Track`, `track::assign::assign`, `linalg::mahalanobis2`, `stats::mean_bounds_95`, the engine's per-tick vehicle positions and `detected` flags.
- Produces:
  - `vehicles::velocity(&VehicleState, &RoadGraph) -> Vec2` (zero while dwelling).
  - `evaluator::{CUSTODY_GATE = 9.0, NEES_PERIOD_TICKS = 50, STEADY_TICKS = 100, STEADY_DV = 0.05, CROWDED_M = 100.0, AGE_EDGES_S, ERROR_EDGES_M, VehicleTruth { pos, vel }, VehicleRecord, NeesAccumulator, Histogram, Evaluator::{new(vehicles), vehicles(), update(tick, dt, &[VehicleTruth], picture: &[Track], detected: &[bool]), summary(dt) -> Evaluation}}`.
  - `Evaluation { ticks, custody_fraction, breaks, id_changes, swaps, crowded_swaps, nees_steady: NeesSummary, nees_maneuvering: NeesSummary, position_error_m: HistogramSummary, track_age_s: HistogramSummary, vehicles: Vec<VehicleSummary> }` (serde `Serialize`), with `NeesSummary { samples, mean, bounds, mean_position, bounds_position }`, `HistogramSummary { samples, mean, max, edges, counts }`, `VehicleSummary { vehicle, custody_fraction, first_detection_s, first_held_s, breaks, id_changes, swaps, crowded_fraction, crowded_swaps }`.
  - `Sim::evaluation() -> Evaluation`.

Definitions (spec §6.8), evaluated after step 7 of every tick:
- **Held (custody):** each tick, vehicles and operator tracks are paired by the optimal assignment on the position Mahalanobis distance, allowing only pairs whose track contains the true position inside its 3σ gate (`d² ≤ 9`). Custody fraction is the fraction of ticks a vehicle is held; the summary's figure is the mean over vehicles.
- **Time to first detection / first held:** the first tick any drone detected the vehicle, and the first tick it was held (M1a has no mission areas, so both count from scenario start).
- **Breaks:** held on one tick, not on the next. **Identity changes:** held by a different identity than the one that last held it. **Swaps:** identity changes to an identity that last held a different vehicle. **Crowded:** another vehicle within 100 m; swaps made while crowded are counted separately, because global nearest neighbour is expected to swap there (spec §6.10).
- **NEES:** every 5 s (samples that far apart are treated as independent), for each held pair, the 4-dof NEES over `[e, n, ve, vn]` and the 2-dof NEES over position, filed as *steady* when the vehicle's velocity has changed by at most 0.05 m/s per tick for the last 10 s (a straight segment at constant speed) and *maneuvering* otherwise, each reported with two-sided 95 % chi-square bounds for its sample count.
- **Operator-picture error and age:** the position error of every held track and the age (since the last contributing measurement) of every operator track, each as mean, maximum and a fixed-bin histogram.
- Message load comes from `Metrics` (Task 8) and is summarized per node per second by the CLI (Task 11).

**Where the evaluator lives, and why it is digested.** The evaluator is part of `SimState`, so snapshots, seek and the parity check cover it: a seek restores metric totals exactly, and native and WASM compute identical metrics, which the committed summaries (Task 11) rely on. M0's `Metrics` counters set the precedent. Nothing in steps 1–7 reads it; `the_evaluator_never_feeds_back_into_the_simulation` wipes one run's evaluator every tick and proves the rest of the state identical to an untouched run's. The digest thereby covers more than what affects future ticks, never less.

- [ ] **Step 1: Write the failing tests**

Create `crates/skein-engine/src/evaluator.rs` with only its tests:
```rust
#[cfg(test)]
mod tests {
    use super::*;
    use skein_autonomy::track::kf::Estimate;

    const DT: f64 = 0.1;

    fn id(origin: u32, seq: u32) -> TrackId {
        TrackId { origin, seq }
    }

    /// An operator track at `pos` with 5 m position and 1 m/s velocity standard deviations.
    fn track(id: TrackId, pos: Vec2, vel: Vec2, meas_tick: u64) -> Track {
        Track::confirmed(
            id,
            Estimate {
                x: [pos.e, pos.n, vel.e, vel.n],
                p: linalg::diag([25.0, 25.0, 1.0, 1.0]),
            },
            meas_tick,
        )
    }

    fn truth(e: f64, ve: f64) -> VehicleTruth {
        VehicleTruth {
            pos: Vec2::new(e, 0.0),
            vel: Vec2::new(ve, 0.0),
        }
    }

    #[test]
    fn custody_needs_the_truth_inside_three_sigma_and_losing_it_is_a_break() {
        let mut ev = Evaluator::new(1);
        let v = [truth(100.0, 10.0)];
        // 10 m off with σ = 5 m: distance 2, held.
        ev.update(
            1,
            DT,
            &v,
            &[track(id(1, 0), Vec2::new(110.0, 0.0), Vec2::ZERO, 1)],
            &[true],
        );
        // 20 m off: distance 4, outside the gate.
        ev.update(
            2,
            DT,
            &v,
            &[track(id(1, 0), Vec2::new(120.0, 0.0), Vec2::ZERO, 2)],
            &[false],
        );
        let r = &ev.vehicles()[0];
        assert_eq!((r.held_ticks, r.breaks), (1, 1));
        assert_eq!(
            (r.first_detection_tick, r.first_held_tick),
            (Some(1), Some(1))
        );
        let s = ev.summary(DT);
        assert_eq!(s.custody_fraction, 0.5);
        assert_eq!(s.vehicles[0].first_held_s, Some(0.1));
    }

    #[test]
    fn identity_changes_and_swaps_are_counted() {
        let mut ev = Evaluator::new(2);
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let (a, b) = (Vec2::new(0.0, 0.0), Vec2::new(1000.0, 0.0));
        ev.update(
            1,
            DT,
            &v,
            &[
                track(id(1, 0), a, Vec2::ZERO, 1),
                track(id(2, 0), b, Vec2::ZERO, 1),
            ],
            &[true, true],
        );
        // The identities trade places: both vehicles change identity, and each new identity
        // last held the other vehicle.
        ev.update(
            2,
            DT,
            &v,
            &[
                track(id(1, 0), b, Vec2::ZERO, 2),
                track(id(2, 0), a, Vec2::ZERO, 2),
            ],
            &[true, true],
        );
        // Vehicle 0 is re-acquired by a brand-new identity: a change but not a swap.
        ev.update(
            3,
            DT,
            &v,
            &[
                track(id(1, 0), b, Vec2::ZERO, 3),
                track(id(3, 0), a, Vec2::ZERO, 3),
            ],
            &[true, true],
        );
        let s = ev.summary(DT);
        assert_eq!((s.vehicles[0].id_changes, s.vehicles[0].swaps), (2, 1));
        assert_eq!((s.vehicles[1].id_changes, s.vehicles[1].swaps), (1, 1));
        assert_eq!(s.breaks, 0);
        // The vehicles are 1 km apart: these swaps are not attributed to crowding.
        assert_eq!((s.crowded_swaps, s.vehicles[0].crowded_fraction), (0, 0.0));
    }

    #[test]
    fn vehicles_close_together_count_as_crowded() {
        let mut ev = Evaluator::new(3);
        let v = [truth(0.0, 0.0), truth(60.0, 0.0), truth(5000.0, 0.0)];
        ev.update(1, DT, &v, &[], &[false; 3]);
        let s = ev.summary(DT);
        let crowded: Vec<f64> = s.vehicles.iter().map(|v| v.crowded_fraction).collect();
        assert_eq!(crowded, vec![1.0, 1.0, 0.0]);
    }

    #[test]
    fn nees_is_sampled_every_five_seconds_and_split_by_steadiness() {
        let mut ev = Evaluator::new(1);
        for tick in 1..=250u64 {
            let e = tick as f64;
            // One metre of position error east: NEES = 1/25 = 0.04 in either form.
            let t = track(
                id(1, 0),
                Vec2::new(e + 1.0, 0.0),
                Vec2::new(10.0, 0.0),
                tick,
            );
            ev.update(tick, DT, &[truth(e, 10.0)], &[t], &[true]);
        }
        let s = ev.summary(DT);
        // Samples at ticks 50 … 250; the vehicle has been steady since tick 1, so ticks 150,
        // 200 and 250 are at least 100 ticks into the steady stretch.
        assert_eq!((s.nees_maneuvering.samples, s.nees_steady.samples), (2, 3));
        assert!((s.nees_steady.mean.unwrap() - 0.04).abs() < 1e-12);
        assert!((s.nees_steady.mean_position.unwrap() - 0.04).abs() < 1e-12);
        let (lo, hi) = s.nees_steady.bounds.unwrap();
        assert!(lo < 4.0 && 4.0 < hi);
    }

    #[test]
    fn ages_and_errors_fill_their_histograms() {
        let mut ev = Evaluator::new(1);
        let picture = [
            track(id(1, 0), Vec2::new(103.0, 0.0), Vec2::ZERO, 95),
            track(id(2, 0), Vec2::new(5000.0, 0.0), Vec2::ZERO, 0),
        ];
        ev.update(100, DT, &[truth(100.0, 0.0)], &picture, &[false]);
        let s = ev.summary(DT);
        // Ages 0.5 s and 10 s: bins [0, 1) and [10, 20).
        assert_eq!(s.track_age_s.counts, vec![1, 0, 0, 0, 1, 0, 0]);
        assert_eq!(s.position_error_m.counts, vec![1, 0, 0, 0, 0, 0, 0]);
        assert!((s.position_error_m.mean.unwrap() - 3.0).abs() < 1e-9);
        assert_eq!(s.vehicles[0].first_detection_s, None);
    }
}
```
and add `pub mod evaluator;` after `pub mod channel;` in `crates/skein-engine/src/lib.rs`.

In `crates/skein-engine/src/vehicles.rs`, in the test module replace `use skein_model::geom::Vec2;` with `use skein_model::geom::wrap_angle;` and add before `vehicles_sometimes_dwell`:
```rust
    #[test]
    fn velocity_has_the_speed_and_heading_of_the_pose() {
        let b = test_ridges_bundle();
        let mut v = spawn(&b.roads, 3, 1);
        for _ in 0..3000 {
            step(&mut v, &b.roads, 3, 1, DT);
            let vel = velocity(&v, &b.roads);
            assert!((vel.norm() - v.speed).abs() < 1e-9);
            if v.speed > 0.0 {
                let (_, heading) = pose(&v, &b.roads, &b.terrain);
                assert!(wrap_angle(vel.heading() - heading).abs() < 1e-9);
            }
        }
    }
```
(`dead_ends_turn_around` keeps using `Vec2`, which now comes from `use super::*` once the module imports it in Step 3.)

In `crates/skein-engine/src/sim.rs`, add to the test module before `observations_are_this_ticks_and_sorted`:
```rust
    #[test]
    fn the_evaluator_never_feeds_back_into_the_simulation() {
        let mut a = sim(4);
        let mut b = sim(4);
        for _ in 0..600 {
            a.step();
            b.step();
            // Wipe b's evaluator every tick: nothing else may change.
            b.state.evaluator = Evaluator::new(b.vehicles().len());
        }
        assert!(a.evaluation().custody_fraction > 0.0);
        let mut wiped = a.state.clone();
        wiped.evaluator = b.state.evaluator.clone();
        assert_eq!(wiped, b.state);
    }
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-engine`
Expected: FAIL to compile (`Evaluator`, `velocity`, `evaluation` not found).

- [ ] **Step 3: Implement the evaluator and vehicle velocity**

In `crates/skein-engine/src/evaluator.rs`, insert above the tests:
```rust
//! The evaluator (spec §6.8): measures the operator picture against truth after every tick. It
//! lives in the engine, which alone sees truth, and nothing in the simulation reads it back.

use serde::{Deserialize, Serialize};
use skein_autonomy::Track;
use skein_autonomy::track::assign::assign;
use skein_model::geom::Vec2;
use skein_model::linalg;
use skein_model::msg::TrackId;
use skein_model::stats::mean_bounds_95;
use std::collections::BTreeMap;

/// A vehicle is held when a track contains its true position within Mahalanobis distance 3
/// ("inside its 3σ gate") and the vehicle–track assignment pairs them.
pub const CUSTODY_GATE: f64 = 9.0;
/// NEES is sampled this far apart (5 s), long enough for the samples to be treated as
/// independent when the chi-square bounds are computed.
pub const NEES_PERIOD_TICKS: u64 = 50;
/// A vehicle is steady (straight road, constant speed) once its velocity has changed by at most
/// `STEADY_DV` per tick for `STEADY_TICKS` ticks (10 s).
pub const STEADY_TICKS: u64 = 100;
pub const STEADY_DV: f64 = 0.05;
/// A vehicle is crowded while another vehicle is within this distance, m: where global nearest
/// neighbour is expected to swap identities (spec §6.10).
pub const CROWDED_M: f64 = 100.0;
/// Upper edges of the age (s) and position-error (m) histogram bins; a last bin holds the rest.
pub const AGE_EDGES_S: [f64; 6] = [1.0, 2.0, 5.0, 10.0, 20.0, 30.0];
pub const ERROR_EDGES_M: [f64; 6] = [5.0, 10.0, 20.0, 50.0, 100.0, 200.0];

/// One vehicle's true ground position and velocity.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VehicleTruth {
    pub pos: Vec2,
    pub vel: Vec2,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct VehicleRecord {
    pub first_detection_tick: Option<u64>,
    pub first_held_tick: Option<u64>,
    pub held_ticks: u64,
    /// Custody losses: held on one tick, not on the next.
    pub breaks: u64,
    /// Times the vehicle came to be held by a different identity than the one that held it last.
    pub id_changes: u64,
    /// Identity changes to an identity that last held a different vehicle.
    pub swaps: u64,
    /// Ticks with another vehicle within `CROWDED_M`, and the swaps that happened on them.
    pub crowded_ticks: u64,
    pub crowded_swaps: u64,
    holder: Option<TrackId>,
    last_holder: Option<TrackId>,
    prev_vel: Option<Vec2>,
    steady_since: u64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct NeesAccumulator {
    pub samples: u64,
    /// Sum of the 4-dof NEES over `[e, n, ve, vn]`.
    pub sum: f64,
    /// Sum of the 2-dof NEES over position alone.
    pub sum_position: f64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Histogram {
    pub samples: u64,
    pub sum: f64,
    pub max: f64,
    pub counts: [u64; 7],
}

impl Histogram {
    fn add(&mut self, edges: &[f64; 6], value: f64) {
        self.samples += 1;
        self.sum += value;
        if value > self.max {
            self.max = value;
        }
        let bin = edges.iter().position(|e| value < *e).unwrap_or(edges.len());
        self.counts[bin] += 1;
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Evaluator {
    ticks: u64,
    vehicles: Vec<VehicleRecord>,
    /// The vehicle each identity in the operator picture last held.
    last_vehicle: BTreeMap<TrackId, u32>,
    nees_steady: NeesAccumulator,
    nees_maneuver: NeesAccumulator,
    error: Histogram,
    age: Histogram,
}

impl Evaluator {
    pub fn new(vehicles: usize) -> Self {
        Self {
            vehicles: vec![VehicleRecord::default(); vehicles],
            ..Self::default()
        }
    }

    pub fn vehicles(&self) -> &[VehicleRecord] {
        &self.vehicles
    }

    /// Account one tick. `picture` is the operator picture in identity order, as the ground
    /// station keeps it; `detected[v]` tells whether some drone detected vehicle `v` this tick.
    pub fn update(
        &mut self,
        tick: u64,
        dt: f64,
        truth: &[VehicleTruth],
        picture: &[Track],
        detected: &[bool],
    ) {
        self.ticks += 1;
        let pairs = assign(truth.len(), picture.len(), |v, t| {
            let d = [
                truth[v].pos.e - picture[t].est.x[0],
                truth[v].pos.n - picture[t].est.x[1],
            ];
            linalg::mahalanobis2(&d, &picture[t].est.pos_cov()).filter(|&d2| d2 <= CUSTODY_GATE)
        });
        for (v, rec) in self.vehicles.iter_mut().enumerate() {
            let now = truth[v];
            let crowded = truth
                .iter()
                .enumerate()
                .any(|(u, other)| u != v && (other.pos - now.pos).norm() < CROWDED_M);
            if crowded {
                rec.crowded_ticks += 1;
            }
            if rec
                .prev_vel
                .is_none_or(|p| (now.vel - p).norm() > STEADY_DV)
            {
                rec.steady_since = tick;
            }
            rec.prev_vel = Some(now.vel);
            if detected[v] && rec.first_detection_tick.is_none() {
                rec.first_detection_tick = Some(tick);
            }
            let Some(t) = pairs[v].map(|k| &picture[k]) else {
                if rec.holder.take().is_some() {
                    rec.breaks += 1;
                }
                continue;
            };
            rec.held_ticks += 1;
            rec.first_held_tick.get_or_insert(tick);
            if rec.last_holder.is_some_and(|last| last != t.id) {
                rec.id_changes += 1;
                if self.last_vehicle.get(&t.id).is_some_and(|&u| u != v as u32) {
                    rec.swaps += 1;
                    if crowded {
                        rec.crowded_swaps += 1;
                    }
                }
            }
            rec.holder = Some(t.id);
            rec.last_holder = Some(t.id);
            self.last_vehicle.insert(t.id, v as u32);
            self.error
                .add(&ERROR_EDGES_M, (t.est.pos() - now.pos).norm());
            if tick.is_multiple_of(NEES_PERIOD_TICKS) {
                let e = [
                    t.est.x[0] - now.pos.e,
                    t.est.x[1] - now.pos.n,
                    t.est.x[2] - now.vel.e,
                    t.est.x[3] - now.vel.n,
                ];
                if let (Some(full), Some(pos)) = (
                    linalg::mahalanobis2(&e, &t.est.p),
                    linalg::mahalanobis2(&[e[0], e[1]], &t.est.pos_cov()),
                ) {
                    let acc = if tick - rec.steady_since >= STEADY_TICKS {
                        &mut self.nees_steady
                    } else {
                        &mut self.nees_maneuver
                    };
                    acc.samples += 1;
                    acc.sum += full;
                    acc.sum_position += pos;
                }
            }
        }
        for t in picture {
            self.age
                .add(&AGE_EDGES_S, tick.saturating_sub(t.meas_tick) as f64 * dt);
        }
        self.last_vehicle
            .retain(|id, _| picture.binary_search_by(|t| t.id.cmp(id)).is_ok());
    }

    /// The results as reported by `skein run` (spec §6.8).
    pub fn summary(&self, dt: f64) -> Evaluation {
        let ticks = self.ticks.max(1) as f64;
        let vehicles: Vec<VehicleSummary> = self
            .vehicles
            .iter()
            .enumerate()
            .map(|(v, r)| VehicleSummary {
                vehicle: v as u32,
                custody_fraction: r.held_ticks as f64 / ticks,
                first_detection_s: r.first_detection_tick.map(|k| k as f64 * dt),
                first_held_s: r.first_held_tick.map(|k| k as f64 * dt),
                breaks: r.breaks,
                id_changes: r.id_changes,
                swaps: r.swaps,
                crowded_fraction: r.crowded_ticks as f64 / ticks,
                crowded_swaps: r.crowded_swaps,
            })
            .collect();
        let n = vehicles.len().max(1) as f64;
        Evaluation {
            ticks: self.ticks,
            custody_fraction: vehicles.iter().map(|v| v.custody_fraction).sum::<f64>() / n,
            breaks: vehicles.iter().map(|v| v.breaks).sum(),
            id_changes: vehicles.iter().map(|v| v.id_changes).sum(),
            swaps: vehicles.iter().map(|v| v.swaps).sum(),
            crowded_swaps: vehicles.iter().map(|v| v.crowded_swaps).sum(),
            nees_steady: NeesSummary::of(&self.nees_steady),
            nees_maneuvering: NeesSummary::of(&self.nees_maneuver),
            position_error_m: HistogramSummary::of(&self.error, &ERROR_EDGES_M),
            track_age_s: HistogramSummary::of(&self.age, &AGE_EDGES_S),
            vehicles,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct VehicleSummary {
    pub vehicle: u32,
    pub custody_fraction: f64,
    pub first_detection_s: Option<f64>,
    pub first_held_s: Option<f64>,
    pub breaks: u64,
    pub id_changes: u64,
    pub swaps: u64,
    /// Fraction of ticks with another vehicle within `CROWDED_M`, and the swaps made then.
    pub crowded_fraction: f64,
    pub crowded_swaps: u64,
}

/// Mean NEES with two-sided 95 % chi-square bounds for the number of samples.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct NeesSummary {
    pub samples: u64,
    /// 4-dof NEES over `[e, n, ve, vn]`; consistent when inside `bounds`.
    pub mean: Option<f64>,
    pub bounds: Option<(f64, f64)>,
    /// 2-dof NEES over position alone.
    pub mean_position: Option<f64>,
    pub bounds_position: Option<(f64, f64)>,
}

impl NeesSummary {
    fn of(a: &NeesAccumulator) -> Self {
        let n = a.samples;
        let mean = |sum: f64| (n > 0).then(|| sum / n as f64);
        let bounds = |dof: f64| (n > 0).then(|| mean_bounds_95(dof, n));
        Self {
            samples: n,
            mean: mean(a.sum),
            bounds: bounds(4.0),
            mean_position: mean(a.sum_position),
            bounds_position: bounds(2.0),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HistogramSummary {
    pub samples: u64,
    pub mean: Option<f64>,
    pub max: f64,
    /// Upper bin edges; `counts` has one more entry for values at or above the last edge.
    pub edges: Vec<f64>,
    pub counts: Vec<u64>,
}

impl HistogramSummary {
    fn of(h: &Histogram, edges: &[f64; 6]) -> Self {
        Self {
            samples: h.samples,
            mean: (h.samples > 0).then(|| h.sum / h.samples as f64),
            max: h.max,
            edges: edges.to_vec(),
            counts: h.counts.to_vec(),
        }
    }
}

/// What `skein run` reports about tracking quality.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Evaluation {
    pub ticks: u64,
    /// Mean over vehicles of the fraction of ticks each vehicle was held.
    pub custody_fraction: f64,
    pub breaks: u64,
    pub id_changes: u64,
    pub swaps: u64,
    /// Swaps made while another vehicle was within `CROWDED_M` of the swapped vehicle.
    pub crowded_swaps: u64,
    /// NEES while the vehicle was steady (straight, constant speed) and while it maneuvered.
    pub nees_steady: NeesSummary,
    pub nees_maneuvering: NeesSummary,
    /// Position error of held vehicles' tracks, m.
    pub position_error_m: HistogramSummary,
    /// Age of every operator track since its last contributing measurement, s.
    pub track_age_s: HistogramSummary,
    pub vehicles: Vec<VehicleSummary>,
}
```

In `crates/skein-engine/src/vehicles.rs`, replace `use skein_model::geom::Vec3;` with `use skein_model::geom::{Vec2, Vec3};` and add above `pub fn pose`:
```rust
/// Ground velocity, m/s: zero while dwelling.
pub fn velocity(v: &VehicleState, roads: &RoadGraph) -> Vec2 {
    let (_, tangent) = roads.edge(v.edge).point_at(v.s);
    let dir = if v.forward { tangent } else { -tangent };
    dir * v.speed
}
```

- [ ] **Step 4: Run the evaluator in step 8**

In `crates/skein-engine/src/sim.rs`:
- add `use crate::evaluator::{Evaluation, Evaluator, VehicleTruth};` after `use crate::channel::{ChannelModel, IdealChannel};`;
- add to `SimState`, after `pub(crate) metrics: Metrics,`:
```rust
    /// Presentation of truth, never read by steps 1–7. It lives in the state so snapshots, seek
    /// and the parity check cover it: restored metrics equal a direct run's.
    pub(crate) evaluator: Evaluator,
```
- add `vehicle_truth: Vec<VehicleTruth>,` to `Sim` after `vehicle_ground: Vec<Vec2>,`;
- in `Sim::new`, add `evaluator: Evaluator::new(vehicle_count),` after the `metrics: Metrics { … },` field of `SimState`, and `vehicle_truth: Vec::with_capacity(vehicle_count),` after `vehicle_ground: Vec::with_capacity(vehicle_count),`;
- add after `pub fn operator_picture(…)`:
```rust
    /// Tracking quality so far, measured against truth (spec §6.8).
    pub fn evaluation(&self) -> Evaluation {
        self.state.evaluator.summary(DT)
    }
```
- in `step`, replace `        // 8. Inboxes are consumed.` with:
```rust
        // 8. The evaluator compares the operator picture with truth. Nothing reads it back.
        self.vehicle_truth.clear();
        self.vehicle_truth.extend(
            st.vehicles
                .iter()
                .zip(&self.vehicle_ground)
                .map(|(v, &pos)| VehicleTruth {
                    pos,
                    vel: vehicles::velocity(v, roads),
                }),
        );
        st.evaluator.update(
            t,
            DT,
            &self.vehicle_truth,
            st.station.picture(),
            &self.detected,
        );

        // Inboxes are consumed.
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cargo test -p skein-engine`
Expected: PASS, including 6 `evaluator` tests, `velocity_has_the_speed_and_heading_of_the_pose` and `the_evaluator_never_feeds_back_into_the_simulation`.

- [ ] **Step 6: Lint, check parity, commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/parity/parity.sh
git add crates/skein-engine/src/evaluator.rs crates/skein-engine/src/lib.rs crates/skein-engine/src/sim.rs crates/skein-engine/src/vehicles.rs
git commit -m "feat(engine): add the evaluator for custody, identity, NEES, error and age"
```

---

### Task 10: Straight-road test world, the NEES check and fusion behaviour

**Files:**
- Modify: `crates/skein-engine/src/testworld.rs` (replace)
- Modify: `crates/skein-cli/src/lib.rs` (`write_test_world` writes both worlds), `crates/skein-cli/tests/cli.rs`
- Create: `crates/skein-engine/tests/straight_road.rs`
- Create (generated): `scenarios/straight-road.json`, `scenarios/tiles/straight-road/tile.json`, `scenarios/tiles/straight-road/roads.json`, `scenarios/tiles/straight-road/height.u16`

**Interfaces:**
- Consumes: `Sim::{evaluation, operator_picture, metrics, duration_ticks}`, `stats::mean_bounds_95`.
- Produces: `testworld::{STRAIGHT_ROAD_NAME = "straight-road", straight_road_files() -> TestWorldFiles, straight_road_bundle() -> ScenarioBundle}`; `skein_cli::write_test_world` now writes 8 files (both worlds).

The straight-road world is a flat 4 × 1 km strip (401 × 101 samples at 10 m, all at 500 m) with one 3.6 km primary road from (200, 500) to (3800, 500), one vehicle and three drones patrolling the strip. Waypoints keep 200 m from the tile edge, so the drones stay within 300 m of the road; flat terrain means line of sight never fails, so what remains is range, depression angle, detection probability and noise. The vehicle reverses at each dead end and sometimes dwells there, which gives both long steady stretches and hard maneuvers.

The NEES check is honest about what a road-vehicle-tuned constant-velocity filter can promise (see the preamble): it gates the upper 95 % bound of the time-averaged NEES on steady segments over 10 seeds (overconfidence is the operator-facing failure) and prints the lower side and the maneuvering NEES for the release note.

- [ ] **Step 1: Write the failing tests**

Create `crates/skein-engine/tests/straight_road.rs`:
```rust
//! Behaviour on the straight-road test world: one vehicle on a 3.6 km straight road, three
//! drones patrolling the strip, the ground station fusing their reports.

use skein_engine::sim::Sim;
use skein_engine::testworld::straight_road_bundle;
use skein_model::stats::mean_bounds_95;
use std::sync::Arc;

fn run(seed: u64) -> Sim {
    let mut sim = Sim::new(Arc::new(straight_road_bundle()), seed);
    for _ in 0..sim.duration_ticks() {
        sim.step();
    }
    sim
}

/// Spec §13: "NEES within chi-square bounds on straight road segments; failures at turns recorded
/// as the IMM upgrade case." A constant-velocity filter whose process noise allows for road-vehicle
/// maneuvers is conservative on a segment where the vehicle holds its speed exactly, so the test
/// gates the side that matters to an operator, overconfidence, and prints both sides; the release
/// note records them (`cargo test -p skein-engine --test straight_road -- --nocapture`).
#[test]
fn operator_tracks_are_not_overconfident_on_straight_steady_road() {
    let (mut n, mut sum, mut sum_pos) = (0u64, 0.0, 0.0);
    let (mut m, mut msum) = (0u64, 0.0);
    for seed in 1..=10 {
        let e = run(seed).evaluation();
        let s = &e.nees_steady;
        n += s.samples;
        sum += s.mean.unwrap_or(0.0) * s.samples as f64;
        sum_pos += s.mean_position.unwrap_or(0.0) * s.samples as f64;
        let t = &e.nees_maneuvering;
        m += t.samples;
        msum += t.mean.unwrap_or(0.0) * t.samples as f64;
    }
    let (lo, hi) = mean_bounds_95(4.0, n);
    let (plo, phi) = mean_bounds_95(2.0, n);
    let (mean, mean_pos) = (sum / n as f64, sum_pos / n as f64);
    println!("steady NEES over {n} samples: {mean:.3} (95 % bounds {lo:.3}–{hi:.3})");
    println!("steady position NEES: {mean_pos:.3} (95 % bounds {plo:.3}–{phi:.3})");
    println!("maneuvering NEES over {m} samples: {:.3}", msum / m as f64);
    assert!(n >= 500, "only {n} steady samples");
    assert!(mean <= hi, "overconfident on straight road: {mean} > {hi}");
    assert!(
        mean_pos <= phi,
        "overconfident in position: {mean_pos} > {phi}"
    );
}

#[test]
fn the_vehicle_is_held_under_one_identity_nearly_all_the_time() {
    let sim = run(1);
    let e = sim.evaluation();
    println!(
        "custody {:.3}, breaks {}, identity changes {}",
        e.custody_fraction, e.breaks, e.id_changes
    );
    assert!(e.custody_fraction >= 0.95, "custody {}", e.custody_fraction);
    assert!(e.id_changes <= 2, "{} identity changes", e.id_changes);
    assert_eq!(e.swaps, 0);
    assert!(e.vehicles[0].first_held_s.is_some_and(|s| s < 5.0));
}

#[test]
fn every_drone_reports_and_the_station_fuses_one_picture() {
    let mut sim = Sim::new(Arc::new(straight_road_bundle()), 1);
    let mut most = 0;
    for _ in 0..sim.duration_ticks() {
        sim.step();
        most = most.max(sim.operator_picture().len());
    }
    let m = sim.metrics();
    // 600 heartbeats each over 600 s; the rest are track reports.
    for d in 1..=3 {
        assert!(
            m.sent_by_node[d] > 700,
            "drone {d} sent {}",
            m.sent_by_node[d]
        );
    }
    assert_eq!(most, 1, "one vehicle, one operator track");
}
```

In `crates/skein-cli/tests/cli.rs`, replace the `skein_engine::testworld` import with:
```rust
use skein_engine::testworld::{
    TestWorldFiles, straight_road_bundle, straight_road_files, test_ridges_bundle,
    test_ridges_files,
};
```
replace the tests `committed_test_world_matches_the_generator` and `loads_the_committed_scenario_like_the_generator` with:
```rust
#[test]
fn committed_test_worlds_match_the_generator() {
    let worlds: [(&str, TestWorldFiles); 2] = [
        ("test-ridges", test_ridges_files()),
        ("straight-road", straight_road_files()),
    ];
    let dir = repo().join("scenarios");
    let read = |p: &str| std::fs::read_to_string(dir.join(p)).unwrap();
    for (name, f) in worlds {
        assert_eq!(read(&format!("{name}.json")), format!("{}\n", f.scenario_json));
        assert_eq!(
            read(&format!("tiles/{name}/tile.json")),
            format!("{}\n", f.terrain_header_json)
        );
        assert_eq!(
            read(&format!("tiles/{name}/roads.json")),
            format!("{}\n", f.roads_json)
        );
        assert_eq!(
            std::fs::read(dir.join(format!("tiles/{name}/height.u16"))).unwrap(),
            f.heights
        );
    }
}

#[test]
fn loads_the_committed_scenarios_like_the_generator() {
    let scenarios = repo().join("scenarios");
    assert_eq!(
        load_bundle(&scenarios.join("test-ridges.json")).unwrap(),
        test_ridges_bundle()
    );
    assert_eq!(
        load_bundle(&scenarios.join("straight-road.json")).unwrap(),
        straight_road_bundle()
    );
}
```
and in `writes_the_test_world_files` replace `assert_eq!(written.len(), 4);` with `assert_eq!(written.len(), 8);` and add after the existing `load_bundle` assertion:
```rust
    assert!(load_bundle(&tmp.join("straight-road.json")).is_ok());
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-engine --test straight_road` and `cargo test -p skein-cli`
Expected: FAIL to compile (`straight_road_bundle`, `straight_road_files`, `TestWorldFiles` import).

- [ ] **Step 3: Add the straight-road world**

Replace `crates/skein-engine/src/testworld.rs` with:
```rust
//! Small deterministic worlds for tests, benchmarks and the parity check. `skein gen-test-tile`
//! writes these exact files to `scenarios/`.
//!
//! - `test-ridges`: 128 × 128 samples at 20 m (2.54 km square): north–south ridges with a gentle
//!   east–west swell, a perimeter road loop and two diagonal trails that meet in the middle.
//! - `straight-road`: a flat 4 × 1 km strip with one straight 3.6 km road along its middle, one
//!   vehicle and three drones patrolling the strip: the setting for the NEES consistency check
//!   (spec §13) and fusion behaviour tests. The vehicle turns back at each dead end.

use crate::scenario::{FleetSpec, SCENARIO_FORMAT, Scenario, ScenarioBundle, VehicleSpec};
use core::f64::consts::TAU;
use skein_model::geom::Vec2;
use skein_model::msg::PatrolArea;
use skein_model::params::{DroneParams, SensorParams, TrackingParams};
use skein_model::roads::{RoadClass, RoadGraph};
use skein_model::terrain::{TERRAIN_FORMAT, TerrainHeader, encode_heights};

pub const TEST_WORLD_NAME: &str = "test-ridges";
const COLS: u32 = 128;
const ROWS: u32 = 128;
const CELL: f64 = 20.0;
const OFFSET: f64 = 600.0;
const SCALE: f64 = 0.1;

pub struct TestWorldFiles {
    pub scenario_json: String,
    pub terrain_header_json: String,
    pub heights: Vec<u8>,
    pub roads_json: String,
}

fn height(e: f64, n: f64) -> f64 {
    800.0 + 50.0 * libm::sin(TAU * e / 1270.0) + 30.0 * libm::sin(TAU * n / 1905.0)
}

/// Straight polyline with a vertex at least every 100 m.
fn line(a: Vec2, b: Vec2) -> Vec<Vec2> {
    let steps = ((b - a).norm() / 100.0).ceil().max(1.0) as u32;
    (0..=steps)
        .map(|i| a + (b - a) * (f64::from(i) / f64::from(steps)))
        .collect()
}

fn test_roads() -> RoadGraph {
    let (lo, hi, mid) = (300.0, 2240.0, 1270.0);
    let nodes = vec![
        Vec2::new(lo, lo),
        Vec2::new(hi, lo),
        Vec2::new(hi, hi),
        Vec2::new(lo, hi),
        Vec2::new(mid, mid),
    ];
    let edges = vec![
        (0, 1, RoadClass::Primary, line(nodes[0], nodes[1])),
        (1, 2, RoadClass::Secondary, line(nodes[1], nodes[2])),
        (2, 3, RoadClass::Local, line(nodes[2], nodes[3])),
        (3, 0, RoadClass::Local, line(nodes[3], nodes[0])),
        (0, 4, RoadClass::Trail, line(nodes[0], nodes[4])),
        (4, 2, RoadClass::Trail, line(nodes[4], nodes[2])),
    ];
    RoadGraph::from_parts(nodes, edges).expect("test roads are valid")
}

pub fn test_ridges_files() -> TestWorldFiles {
    let mut heights_m = Vec::with_capacity((COLS * ROWS) as usize);
    for r in 0..ROWS {
        for c in 0..COLS {
            heights_m.push(height(f64::from(c) * CELL, f64::from(r) * CELL));
        }
    }
    let header = TerrainHeader {
        format: TERRAIN_FORMAT.to_owned(),
        name: TEST_WORLD_NAME.to_owned(),
        cols: COLS,
        rows: ROWS,
        cell_m: CELL,
        height_scale_m: SCALE,
        height_offset_m: OFFSET,
        heights: "height.u16".to_owned(),
        provenance: Some(serde_json::json!({ "generator": "skein_engine::testworld" })),
    };
    let center = Vec2::new(1270.0, 1270.0);
    let scenario = Scenario {
        format: SCENARIO_FORMAT.to_owned(),
        name: "Test Ridges".to_owned(),
        terrain: "tiles/test-ridges/tile.json".to_owned(),
        roads: "tiles/test-ridges/roads.json".to_owned(),
        duration_s: 600.0,
        ground_station: center,
        fleet: FleetSpec {
            count: 8,
            launch_center: center,
            launch_radius: 200.0,
        },
        vehicles: VehicleSpec { count: 4 },
        patrol: PatrolArea {
            center,
            radius: 1000.0,
        },
        drone: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
    };
    TestWorldFiles {
        scenario_json: serde_json::to_string_pretty(&scenario).expect("scenario serializes"),
        terrain_header_json: serde_json::to_string_pretty(&header).expect("header serializes"),
        heights: encode_heights(&heights_m, OFFSET, SCALE),
        roads_json: test_roads().to_json(),
    }
}

fn bundle(f: &TestWorldFiles) -> ScenarioBundle {
    ScenarioBundle::from_parts(
        &f.scenario_json,
        &f.terrain_header_json,
        &f.heights,
        &f.roads_json,
    )
    .expect("test world is valid")
}

/// The test world exactly as the engine sees it when loaded from its files.
pub fn test_ridges_bundle() -> ScenarioBundle {
    bundle(&test_ridges_files())
}

pub const STRAIGHT_ROAD_NAME: &str = "straight-road";
const STRIP_COLS: u32 = 401;
const STRIP_ROWS: u32 = 101;
const STRIP_CELL: f64 = 10.0;
const STRIP_GROUND_M: f64 = 500.0;

pub fn straight_road_files() -> TestWorldFiles {
    let header = TerrainHeader {
        format: TERRAIN_FORMAT.to_owned(),
        name: STRAIGHT_ROAD_NAME.to_owned(),
        cols: STRIP_COLS,
        rows: STRIP_ROWS,
        cell_m: STRIP_CELL,
        height_scale_m: SCALE,
        height_offset_m: STRIP_GROUND_M,
        heights: "height.u16".to_owned(),
        provenance: Some(serde_json::json!({ "generator": "skein_engine::testworld" })),
    };
    let heights_m = vec![STRIP_GROUND_M; (STRIP_COLS * STRIP_ROWS) as usize];
    let (west, east) = (Vec2::new(200.0, 500.0), Vec2::new(3800.0, 500.0));
    let roads = RoadGraph::from_parts(
        vec![west, east],
        vec![(0, 1, RoadClass::Primary, line(west, east))],
    )
    .expect("the straight road is valid");
    let center = Vec2::new(2000.0, 500.0);
    let scenario = Scenario {
        format: SCENARIO_FORMAT.to_owned(),
        name: "Straight Road".to_owned(),
        terrain: "tiles/straight-road/tile.json".to_owned(),
        roads: "tiles/straight-road/roads.json".to_owned(),
        duration_s: 600.0,
        ground_station: center,
        fleet: FleetSpec {
            count: 3,
            launch_center: center,
            launch_radius: 100.0,
        },
        vehicles: VehicleSpec { count: 1 },
        // Waypoints keep 200 m from the tile edge, so the drones stay within 300 m of the road.
        patrol: PatrolArea {
            center,
            radius: 1800.0,
        },
        drone: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
    };
    TestWorldFiles {
        scenario_json: serde_json::to_string_pretty(&scenario).expect("scenario serializes"),
        terrain_header_json: serde_json::to_string_pretty(&header).expect("header serializes"),
        heights: encode_heights(&heights_m, STRIP_GROUND_M, SCALE),
        roads_json: roads.to_json(),
    }
}

pub fn straight_road_bundle() -> ScenarioBundle {
    bundle(&straight_road_files())
}
```

In `crates/skein-cli/src/lib.rs`, replace `use skein_engine::testworld::test_ridges_files;` with `use skein_engine::testworld::{TestWorldFiles, straight_road_files, test_ridges_files};` and replace the whole `write_test_world` function with:
```rust
/// Write the synthetic test worlds into `scenarios_dir` (normally the repository's `scenarios/`).
pub fn write_test_world(scenarios_dir: &Path) -> Result<Vec<PathBuf>, CliError> {
    let mut written = write_world(scenarios_dir, "test-ridges", &test_ridges_files())?;
    written.extend(write_world(
        scenarios_dir,
        "straight-road",
        &straight_road_files(),
    )?);
    Ok(written)
}

fn write_world(
    scenarios_dir: &Path,
    name: &str,
    f: &TestWorldFiles,
) -> Result<Vec<PathBuf>, CliError> {
    let tile = scenarios_dir.join("tiles").join(name);
    let files = [
        (
            scenarios_dir.join(format!("{name}.json")),
            format!("{}\n", f.scenario_json),
        ),
        (
            tile.join("tile.json"),
            format!("{}\n", f.terrain_header_json),
        ),
        (tile.join("roads.json"), format!("{}\n", f.roads_json)),
    ];
    let mut written = Vec::new();
    for (path, text) in files {
        write_text(&path, &text)?;
        written.push(path);
    }
    let heights = tile.join("height.u16");
    std::fs::write(&heights, &f.heights)
        .map_err(|e| CliError(format!("{}: {e}", heights.display())))?;
    written.push(heights);
    Ok(written)
}
```

- [ ] **Step 4: Generate and commit the world's files**

Run:
```bash
cargo run -q -p skein-cli -- gen-test-tile --out scenarios
git status --short scenarios
```
Expected: eight `wrote …` lines; `git status` lists `?? scenarios/straight-road.json` and `?? scenarios/tiles/straight-road/`, and no change to the test-ridges files. `height.u16` is 81,002 bytes (401 × 101 × 2).

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cargo test -p skein-engine --test straight_road -- --nocapture`
Expected: PASS, 3 tests. The prototype printed:
```text
steady NEES over 1085 samples: 1.896 (95 % bounds 3.833–4.170)
steady position NEES: 1.396 (95 % bounds 1.883–2.121)
maneuvering NEES over 68 samples: 6.441
custody 0.997, breaks 4, identity changes 0
```
Keep the printed lines for the release note. Steady NEES far below the lower bound is the documented conservatism of a maneuver-tolerant constant-velocity filter on constant-velocity truth; maneuvering NEES above 4 is the overconfidence at reversals and stops that spec §6.10 names as the IMM trigger.

Run: `cargo test --workspace`
Expected: PASS.

To look at the world in the browser: `cd web && npm run wasm && npm run dev`, then open `http://localhost:5190/?scenario=/straight-road.json&seed=1` (tracks become visible in Task 13).

- [ ] **Step 6: Lint, commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/skein-engine/src/testworld.rs crates/skein-engine/tests/straight_road.rs crates/skein-cli/src/lib.rs crates/skein-cli/tests/cli.rs scenarios/straight-road.json scenarios/tiles/straight-road/tile.json scenarios/tiles/straight-road/roads.json scenarios/tiles/straight-road/height.u16
git commit -m "test(engine): add the straight-road world with NEES and fusion behaviour checks"
```

---

### Task 11: Metrics in the run summary, committed per-scenario summaries and full-length parity

**Files:**
- Modify: `crates/skein-cli/src/lib.rs`, `crates/skein-cli/tests/cli.rs`
- Create: `tools/metrics/summaries.sh`, `tools/metrics/cases.txt`, `docs/metrics/test-ridges.json`, `docs/metrics/straight-road.json`, `docs/metrics/valley-watch-m0.json` (generated)
- Create: `scenarios/inputs/straight-road-parity.json`
- Modify: `tools/parity/cases.txt`, `.github/workflows/ci.yml`, `CLAUDE.md`

**Interfaces:**
- Consumes: `Sim::evaluation`, `Metrics::{sent_by_node, bytes_by_node}`, `skein_engine::DT`.
- Produces: `skein_cli::{NodeLoad { messages_per_s, bytes_per_s }, MessageLoad { station, drone_mean, drone_max, busiest_drone }, message_load(&Metrics, seconds) -> MessageLoad}`; `RunSummary` gains `load: MessageLoad` and `evaluation: Evaluation`. The `skein run` JSON is the committed per-scenario summary (spec §8.1).

- [ ] **Step 1: Write the failing test**

Add to `crates/skein-cli/tests/cli.rs`, before `los_bench_counts_pairs_in_range`:
```rust
#[test]
fn run_summary_reports_tracking_quality_and_message_load() {
    let summary = run(Arc::new(test_ridges_bundle()), 1, 600, &[]).unwrap();
    let e = &summary.evaluation;
    assert_eq!(e.ticks, 600);
    assert_eq!(e.vehicles.len(), 4);
    assert!(e.custody_fraction > 0.0 && e.custody_fraction <= 1.0);
    // Heartbeats alone are 1 message per drone per second; track reports come on top.
    let load = &summary.load;
    assert!(load.drone_mean.messages_per_s > 1.0, "{load:?}");
    assert!(load.drone_max.bytes_per_s >= load.drone_mean.bytes_per_s);
    assert_eq!(load.station.messages_per_s, 0.0);
    let json = serde_json::to_value(&summary).unwrap();
    assert!(json["evaluation"]["nees_steady"]["samples"].is_u64());
}
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cargo test -p skein-cli --test cli run_summary`
Expected: FAIL to compile (no field `evaluation` or `load` on `RunSummary`).

- [ ] **Step 3: Extend the run summary**

In `crates/skein-cli/src/lib.rs`, add `use skein_engine::DT;` and `use skein_engine::evaluator::Evaluation;` after `use serde::Serialize;`, and replace the `RunSummary` struct with:
```rust
/// Messages and encoded bytes one node sends per second.
#[derive(Debug, PartialEq, Serialize)]
pub struct NodeLoad {
    pub messages_per_s: f64,
    pub bytes_per_s: f64,
}

/// Message load (spec §6.8): the ground station, the mean drone and the busiest drone.
#[derive(Debug, PartialEq, Serialize)]
pub struct MessageLoad {
    pub station: NodeLoad,
    pub drone_mean: NodeLoad,
    pub drone_max: NodeLoad,
    pub busiest_drone: Option<u32>,
}

pub fn message_load(m: &Metrics, seconds: f64) -> MessageLoad {
    let rate = |msgs: f64, bytes: f64| NodeLoad {
        messages_per_s: msgs / seconds.max(f64::MIN_POSITIVE),
        bytes_per_s: bytes / seconds.max(f64::MIN_POSITIVE),
    };
    let node = |i: usize| {
        (
            m.sent_by_node.get(i).copied().unwrap_or(0),
            m.bytes_by_node.get(i).copied().unwrap_or(0),
        )
    };
    let drones = m.sent_by_node.len().saturating_sub(1);
    let (mut msgs, mut bytes) = (0u64, 0u64);
    let mut busiest: Option<(usize, u64)> = None;
    for i in 1..=drones {
        let (n, b) = node(i);
        msgs += n;
        bytes += b;
        if busiest.is_none_or(|(_, most)| b > most) {
            busiest = Some((i, b));
        }
    }
    let count = drones.max(1) as f64;
    let (station_msgs, station_bytes) = node(0);
    let (max_msgs, max_bytes) = busiest.map_or((0, 0), |(i, _)| node(i));
    MessageLoad {
        station: rate(station_msgs as f64, station_bytes as f64),
        drone_mean: rate(msgs as f64 / count, bytes as f64 / count),
        drone_max: rate(max_msgs as f64, max_bytes as f64),
        busiest_drone: busiest.map(|(i, _)| i as u32),
    }
}

/// `skein run` output; committed per scenario under `docs/metrics/` (spec §8.1).
#[derive(Debug, Serialize)]
pub struct RunSummary {
    pub scenario: String,
    pub seed: u64,
    pub ticks: u64,
    pub final_digest: String,
    pub drones: usize,
    pub vehicles: usize,
    pub metrics: Metrics,
    pub load: MessageLoad,
    pub evaluation: Evaluation,
}
```
and in `run`, add two fields after `metrics: sim.metrics().clone(),`:
```rust
        load: message_load(sim.metrics(), ticks as f64 * DT),
        evaluation: sim.evaluation(),
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cargo test -p skein-cli`
Expected: PASS, including `run_summary_reports_tracking_quality_and_message_load`.

- [ ] **Step 5: Add committed summaries and their check**

Create `tools/metrics/cases.txt`:
```text
# name scenario seed — each runs its full duration without operator inputs
test-ridges scenarios/test-ridges.json 1
straight-road scenarios/straight-road.json 1
valley-watch-m0 scenarios/valley-watch-m0.json 1
```

Create `tools/metrics/summaries.sh`:
```bash
#!/usr/bin/env bash
# Per-scenario metrics summaries (spec §8.1), committed under docs/metrics/ so a pull request
# shows how a change moves custody, identity, NEES, error, age and message load.
#   bash tools/metrics/summaries.sh           rewrite docs/metrics/*.json
#   bash tools/metrics/summaries.sh --check   fail if a committed summary is out of date
set -euo pipefail
cd "$(dirname "$0")/../.."
cargo build --release -p skein-cli
out=docs/metrics
if [ "${1:-}" = "--check" ]; then out=target/metrics; fi
mkdir -p "$out"
stale=0
cases=0
while read -r name scenario seed || [ -n "${name:-}" ]; do
  case "${name:-#}" in \#*) continue ;; esac
  ./target/release/skein run --scenario "$scenario" --seed "$seed" --out "$out/$name.json"
  cases=$((cases + 1))
  if [ "$out" != docs/metrics ] && ! cmp -s "$out/$name.json" "docs/metrics/$name.json"; then
    echo "docs/metrics/$name.json is out of date: run bash tools/metrics/summaries.sh and commit it" >&2
    diff "docs/metrics/$name.json" "$out/$name.json" | head -n 40 >&2 || true
    stale=1
  fi
done < tools/metrics/cases.txt
if [ "$cases" -eq 0 ]; then
  echo "metrics FAILED: tools/metrics/cases.txt lists no cases" >&2
  exit 1
fi
exit "$stale"
```

Run:
```bash
bash tools/metrics/summaries.sh
bash tools/metrics/summaries.sh --check; echo "check exit $?"
```
Expected: three files under `docs/metrics/` and `check exit 0`. The prototype's summaries read (seed 1): test-ridges custody 0.987, 57 breaks, 17 identity changes, 7 swaps (6 crowded); straight-road custody 0.997, 4 breaks, 0 identity changes; valley-watch-m0 custody 0.821, 289 breaks, 175 identity changes, 138 swaps (134 crowded), steady NEES 1.957 over 619 samples and maneuvering NEES 2.621 over 1,751, mean position error 6.31 m, mean track age 0.42 s, 2.95 messages (384 bytes) per drone per second. Deterministic code reproduces these exactly; if yours differ, find the behaviour difference before committing.

The summaries are native runs; they are identical on Windows and Linux because the simulation is deterministic across platforms (the parity check proves native equals WASM) and serde_json prints floats in shortest round-trip form.

- [ ] **Step 6: Run parity over every committed scenario at full length**

Create `scenarios/inputs/straight-road-parity.json`:
```json
[
  { "tick": 1000, "input": { "SetPatrolArea": { "center": { "e": 1000.0, "n": 500.0 }, "radius": 800.0 } } },
  { "tick": 3000, "input": { "SetPatrolArea": { "center": { "e": 2000.0, "n": 500.0 }, "radius": 1800.0 } } }
]
```

Replace `tools/parity/cases.txt` with:
```text
# name scenario seed ticks inputs (every committed scenario, over its full duration)
test-ridges scenarios/test-ridges.json 7 6000 scenarios/inputs/test-ridges-parity.json
straight-road scenarios/straight-road.json 3 6000 scenarios/inputs/straight-road-parity.json
valley-watch-m0 scenarios/valley-watch-m0.json 1 12000 scenarios/inputs/valley-watch-m0-parity.json
```

Run: `bash tools/parity/parity.sh`
Expected: three `parity ok` lines (Test Ridges 6000 ticks, Straight Road 6000, Valley Watch 12000); about 40 s.

- [ ] **Step 7: Check the summaries in CI and document the command**

In `.github/workflows/ci.yml`, add a step at the end of the `parity` job:
```yaml
      - name: Committed metrics summaries are current
        run: bash tools/metrics/summaries.sh --check
```

In `CLAUDE.md`, add to the Commands list after the parity line:
```markdown
- `bash tools/metrics/summaries.sh` — regenerate the committed per-scenario metrics (CI runs `--check`)
```

- [ ] **Step 8: Lint, commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
git add crates/skein-cli/src/lib.rs crates/skein-cli/tests/cli.rs tools/metrics/summaries.sh tools/metrics/cases.txt docs/metrics/test-ridges.json docs/metrics/straight-road.json docs/metrics/valley-watch-m0.json scenarios/inputs/straight-road-parity.json tools/parity/cases.txt .github/workflows/ci.yml CLAUDE.md
git commit -m "feat(cli): report evaluator metrics and commit per-scenario summaries"
```

---

### Task 12: The operator picture in frames, with a checked layout

**Files:**
- Modify: `crates/skein-engine/src/frame.rs`, `crates/skein-wasm/src/lib.rs`
- Modify: `web/src/transport/frame.ts` (replace), `web/src/transport/frame.test.ts` (replace), `web/src/transport/types.ts`, `web/src/worker/sim.worker.ts`

**Interfaces:**
- Consumes: `Sim::operator_picture`, `Terrain::height_at`.
- Produces:
  - Rust: `frame::TRACK_STRIDE = 11` with fields `origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s` (identity, position, terrain height under the track, velocity, 2 × 2 position covariance, age since the last contributing measurement), tracks in identity order; `Sim::write_operator_tracks(&mut Vec<f32>)`.
  - WASM: `WasmSim.operatorTracks(): Float32Array`; static `WasmSim.frameStrides(): string` returning `{"drone":6,"vehicle":4,"fleet":5,"track":11}`.
  - TS (`web/src/transport/frame.ts`): `TRACK_STRIDE`, `TRACK` (field offsets), `STRIDES`, `strideMismatches(engine) -> string[]`, `Frame.tracks: Float32Array`, `interpolateTracksInto(out, a, b, t) -> number` (tracks written).
  - `SessionInfo.frameStrides: Record<string, number>`; the worker throws "the engine and the web app disagree on the frame layout (…)" at start when `strideMismatches` is not empty, which the app shows as its error state.

Track identities are stable across frames, so the web app matches tracks between two frames by identity in one pass (both frames list tracks in ascending `(origin, seq)`), and a track that appears, disappears or changes identity by merging snaps instead of sliding from a neighbour's position. `origin` and `seq` are exact in `f32` below 2^24. The covariance travels whole so the ellipse is computed in the web app, for display only.

- [ ] **Step 1: Write the failing tests**

Add to the test module of `crates/skein-engine/src/frame.rs`:
```rust
    #[test]
    fn operator_tracks_follow_the_picture_in_identity_order() {
        let mut s = Sim::new(Arc::new(test_ridges_bundle()), 1);
        for _ in 0..300 {
            s.step();
        }
        let mut t = Vec::new();
        s.write_operator_tracks(&mut t);
        let picture = s.operator_picture();
        assert!(!picture.is_empty());
        assert_eq!(t.len(), picture.len() * TRACK_STRIDE);
        let first = &picture[0];
        assert_eq!((t[0], t[1]), (first.id.origin as f32, first.id.seq as f32));
        assert_eq!((t[2], t[3]), (first.est.x[0] as f32, first.est.x[1] as f32));
        assert_eq!(t[8], first.est.p[0][1] as f32);
        assert!(t[7] > 0.0 && t[9] > 0.0);
        assert_eq!(t[10], ((s.tick() - first.meas_tick) as f64 * DT) as f32);
        // Identities ascend, so the web app can match tracks between frames in one pass.
        let ids: Vec<(f32, f32)> = t.chunks(TRACK_STRIDE).map(|c| (c[0], c[1])).collect();
        assert!(ids.windows(2).all(|w| w[0] < w[1]));
    }
```

Append to `crates/skein-wasm/src/lib.rs`:
```rust
#[cfg(test)]
mod tests {
    use super::WasmSim;

    #[test]
    fn frame_strides_are_json_the_web_app_can_check() {
        let v: serde_json::Value = serde_json::from_str(&WasmSim::frame_strides()).unwrap();
        assert_eq!(
            v,
            serde_json::json!({ "drone": 6, "vehicle": 4, "fleet": 5, "track": 11 })
        );
    }
}
```

Replace `web/src/transport/frame.test.ts` with:
```ts
import { describe, expect, test } from 'vitest';
import {
  DRONE_STRIDE,
  HEADING_OFFSET,
  TRACK_STRIDE,
  alphaAt,
  interpolateInto,
  interpolateTracksInto,
  lerpAngle,
  strideMismatches,
} from './frame';

describe('lerpAngle', () => {
  test('takes the short way across ±π', () => {
    expect(Math.abs(lerpAngle(3.0, -3.0, 0.5))).toBeCloseTo(Math.PI, 2);
    expect(lerpAngle(0.2, 0.4, 0.5)).toBeCloseTo(0.3, 10);
  });
});

describe('interpolateInto', () => {
  test('interpolates positions linearly and headings on the short arc', () => {
    const a = new Float32Array([0, 0, 100, 3.0, 10, 1]);
    const b = new Float32Array([10, 20, 120, -3.0, 10, 1]);
    const out = new Float32Array(DRONE_STRIDE);
    interpolateInto(out, a, b, DRONE_STRIDE, HEADING_OFFSET, 0.5);
    expect(Array.from(out.slice(0, 3))).toEqual([5, 10, 110]);
    expect(Math.abs(out[3])).toBeCloseTo(Math.PI, 2);
  });

  test('falls back to the newer frame when entity counts differ', () => {
    const out = new Float32Array(DRONE_STRIDE);
    const b = new Float32Array([1, 2, 3, 4, 5, 6]);
    interpolateInto(out, new Float32Array(0), b, DRONE_STRIDE, HEADING_OFFSET, 0.5);
    expect(Array.from(out)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

/** One operator track: identity (origin, seq), east position and age; other fields fixed. */
function track(origin: number, seq: number, e: number, age: number): number[] {
  return [origin, seq, e, 100, 500, 10, 0, 25, 0, 25, age];
}

describe('interpolateTracksInto', () => {
  test('matches tracks by identity, not by index', () => {
    // Track 2:0 appears in b, so the other tracks shift index between the frames.
    const a = new Float32Array([...track(1, 0, 0, 0), ...track(3, 5, 1000, 2)]);
    const b = new Float32Array([...track(1, 0, 10, 0), ...track(2, 0, 500, 0), ...track(3, 5, 1020, 4)]);
    const out = new Float32Array(8 * TRACK_STRIDE);
    const n = interpolateTracksInto(out, a, b, 0.5);
    expect(n).toBe(3);
    const at = (i: number, k: number) => out[i * TRACK_STRIDE + k];
    expect([at(0, 0), at(0, 1), at(0, 2)]).toEqual([1, 0, 5]);
    expect([at(1, 0), at(1, 1), at(1, 2)]).toEqual([2, 0, 500]); // new: copied from b
    expect([at(2, 0), at(2, 1), at(2, 2), at(2, 10)]).toEqual([3, 5, 1010, 3]);
  });

  test('writes no more tracks than the output holds', () => {
    const b = new Float32Array([...track(1, 0, 0, 0), ...track(1, 1, 0, 0)]);
    expect(interpolateTracksInto(new Float32Array(TRACK_STRIDE), new Float32Array(0), b, 0.5)).toBe(1);
  });
});

describe('strideMismatches', () => {
  test('is empty when the engine agrees and names each disagreement', () => {
    expect(strideMismatches({ drone: 6, vehicle: 4, fleet: 5, track: 11 })).toEqual([]);
    expect(strideMismatches({ drone: 6, vehicle: 4, fleet: 5, track: 12, extra: 2 })).toEqual([
      'extra: engine 2, web none',
      'track: engine 12, web 11',
    ]);
  });
});

describe('alphaAt', () => {
  test('moves from 0 to 1 over one frame interval and clamps', () => {
    expect(alphaAt(100, 50, 100)).toBe(0);
    expect(alphaAt(125, 50, 100)).toBe(0.5);
    expect(alphaAt(500, 50, 100)).toBe(1);
    expect(alphaAt(100, 100, 100)).toBe(1);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-engine frame` and `cargo test -p skein-wasm` and `cd web && npx vitest run src/transport/frame.test.ts`
Expected: FAIL (`write_operator_tracks`, `TRACK_STRIDE`, `frame_strides`, `interpolateTracksInto`, `strideMismatches` not found).

- [ ] **Step 3: Write the Rust layer**

In `crates/skein-engine/src/frame.rs`, add after `FLEET_STRIDE`:
```rust
/// `origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s` — the operator picture: the ground
/// station's tracks in identity order, with the position covariance (m²) and the age since the
/// last contributing measurement (s). `u` is the terrain height under the track.
pub const TRACK_STRIDE: usize = 11;
```
and add to `impl Sim`, before `write_fleet_picture`:
```rust
    pub fn write_operator_tracks(&self, out: &mut Vec<f32>) {
        out.clear();
        let now = self.tick();
        let terrain = &self.bundle().terrain;
        for t in self.operator_picture() {
            let p = t.est.pos();
            let age_s = now.saturating_sub(t.meas_tick) as f64 * DT;
            out.extend_from_slice(&[
                t.id.origin as f32,
                t.id.seq as f32,
                p.e as f32,
                p.n as f32,
                terrain.height_at(p) as f32,
                t.est.x[2] as f32,
                t.est.x[3] as f32,
                t.est.p[0][0] as f32,
                t.est.p[0][1] as f32,
                t.est.p[1][1] as f32,
                age_s as f32,
            ]);
        }
    }
```

In `crates/skein-wasm/src/lib.rs`, add `use skein_engine::frame::{DRONE_STRIDE, FLEET_STRIDE, TRACK_STRIDE, VEHICLE_STRIDE};` above `use skein_engine::scenario::ScenarioBundle;`, add after `engine_version`:
```rust
    /// Floats per entity in each frame layer, for the web app to check against its own constants.
    #[wasm_bindgen(js_name = frameStrides)]
    pub fn frame_strides() -> String {
        format!(
            r#"{{"drone":{DRONE_STRIDE},"vehicle":{VEHICLE_STRIDE},"fleet":{FLEET_STRIDE},"track":{TRACK_STRIDE}}}"#
        )
    }
```
and before `fleet_picture`:
```rust
    #[wasm_bindgen(js_name = operatorTracks)]
    pub fn operator_tracks(&mut self) -> js_sys::Float32Array {
        self.sim.write_operator_tracks(&mut self.scratch);
        js_sys::Float32Array::from(self.scratch.as_slice())
    }
```

- [ ] **Step 4: Write the web layer**

Replace `web/src/transport/frame.ts` with:
```ts
/** Floats per entity. Must match `skein_engine::frame`; the worker checks at start. */
export const DRONE_STRIDE = 6; // e, n, u, heading, speed, activity
export const VEHICLE_STRIDE = 4; // e, n, u, heading
export const FLEET_STRIDE = 5; // id, e, n, u, age_s
export const TRACK_STRIDE = 11; // origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s
export const HEADING_OFFSET = 3;

/** Field offsets within one operator track. */
export const TRACK = { origin: 0, seq: 1, e: 2, n: 3, u: 4, ve: 5, vn: 6, cee: 7, cen: 8, cnn: 9, age: 10 } as const;

export const STRIDES: Readonly<Record<string, number>> = {
  drone: DRONE_STRIDE,
  vehicle: VEHICLE_STRIDE,
  fleet: FLEET_STRIDE,
  track: TRACK_STRIDE,
};

/** Layers whose stride differs between the engine (`WasmSim.frameStrides()`) and this file. */
export function strideMismatches(engine: Record<string, number>): string[] {
  const names = new Set([...Object.keys(engine), ...Object.keys(STRIDES)]);
  return [...names]
    .sort()
    .filter((k) => engine[k] !== STRIDES[k])
    .map((k) => `${k}: engine ${engine[k] ?? 'none'}, web ${STRIDES[k] ?? 'none'}`);
}

export interface FrameStats {
  /** Mean WASM time per stepped tick in this frame, ms. */
  stepMs: number;
  /** Ticks stepped since the previous frame; 0 marks a discontinuity (start or seek). */
  ticksStepped: number;
}

export interface Frame {
  tick: number;
  drones: Float32Array;
  vehicles: Float32Array;
  fleet: Float32Array;
  /** The operator picture, in track-identity order. */
  tracks: Float32Array;
  stats: FrameStats;
}

/** Interpolate angles (radians) along the shorter arc. */
export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  else if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

/** Write the interpolation a→b into `out`. When entity counts differ, copy `b`. */
export function interpolateInto(
  out: Float32Array,
  a: Float32Array,
  b: Float32Array,
  stride: number,
  angleOffset: number,
  t: number,
): void {
  if (a.length !== b.length) {
    out.set(b.subarray(0, out.length));
    return;
  }
  const n = Math.min(out.length, b.length);
  for (let i = 0; i < n; i++) {
    out[i] = i % stride === angleOffset ? lerpAngle(a[i], b[i], t) : a[i] + (b[i] - a[i]) * t;
  }
}

/**
 * Interpolate the operator picture a→b into `out`, matching tracks by identity: both frames list
 * tracks in ascending (origin, seq) order, so one pass pairs them. A track only in `b` is copied.
 * Returns the number of tracks written (those of `b`, up to the capacity of `out`).
 */
export function interpolateTracksInto(out: Float32Array, a: Float32Array, b: Float32Array, t: number): number {
  const s = TRACK_STRIDE;
  const n = Math.min(Math.floor(b.length / s), Math.floor(out.length / s));
  const na = Math.floor(a.length / s);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const ob = i * s;
    const origin = b[ob];
    const seq = b[ob + 1];
    while (j < na && (a[j * s] < origin || (a[j * s] === origin && a[j * s + 1] < seq))) j++;
    const oa = j * s;
    const match = j < na && a[oa] === origin && a[oa + 1] === seq;
    out[ob] = origin;
    out[ob + 1] = seq;
    for (let k = 2; k < s; k++) out[ob + k] = match ? a[oa + k] + (b[ob + k] - a[oa + k]) * t : b[ob + k];
  }
  return n;
}

/** Interpolation factor at `now`: 0 when the newest frame arrives, 1 one frame interval later. */
export function alphaAt(now: number, prevAt: number, currAt: number): number {
  const span = currAt - prevAt;
  if (span <= 0) return 1;
  return Math.min(1, Math.max(0, (now - currAt) / span));
}
```

In `web/src/transport/types.ts`, add to `SessionInfo` after `roads: RoadsFile;`:
```ts
  /** Floats per entity in each frame layer, as the engine reports them. */
  frameStrides: Record<string, number>;
```

In `web/src/worker/sim.worker.ts`:
- replace `import type { Frame } from '../transport/frame';` with `import { type Frame, strideMismatches } from '../transport/frame';`;
- in `postFrame`, add `tracks: s.operatorTracks(),` after `fleet: s.fleetPicture(),` and transfer its buffer too:
```ts
  const buffers = [frame.drones.buffer, frame.vehicles.buffer, frame.fleet.buffer, frame.tracks.buffer] as ArrayBuffer[];
```
- in `start`, right after `await init();`:
```ts
    const frameStrides = JSON.parse(WasmSim.frameStrides()) as Record<string, number>;
    const mismatches = strideMismatches(frameStrides);
    if (mismatches.length > 0) {
      throw new Error(`the engine and the web app disagree on the frame layout (${mismatches.join('; ')}); rebuild the WASM package`);
    }
```
- in the `session` literal, add `frameStrides,` after `roads: loaded.roads,`.

- [ ] **Step 5: Run the tests to verify they pass**

Run:
```bash
cargo test -p skein-engine frame && cargo test -p skein-wasm
cd web && npm run wasm && npm run typecheck && npm run lint && npm test
```
Expected: PASS; vitest runs 3 more tests in `frame.test.ts` (identity matching, capacity, stride check).

Run: `cd web && npm run build && npm run smoke`
Expected: the 7 existing smoke tests pass: frames now carry tracks and the worker's layout check passes.

- [ ] **Step 6: Lint, commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/skein-engine/src/frame.rs crates/skein-wasm/src/lib.rs web/src/transport/frame.ts web/src/transport/frame.test.ts web/src/transport/types.ts web/src/worker/sim.worker.ts
git commit -m "feat(web): stream the operator picture in frames with a checked layout"
```

---

### Task 13: Operator tracks in the scene

**Files:**
- Create: `web/src/scene/palette.ts`, `web/src/scene/palette.test.ts`, `web/src/scene/ellipse.ts`, `web/src/scene/ellipse.test.ts`, `web/src/scene/Tracks.tsx`
- Modify: `web/src/scene/Scene.tsx`, `web/src/scene/Vehicles.tsx`, `web/src/ui/Hud.tsx`, `web/e2e/smoke.spec.ts`

**Interfaces:**
- Consumes: `Frame.tracks`, `TRACK`, `TRACK_STRIDE`, `interpolateTracksInto`, `alphaAt`, `headingToYaw`, `enuToThree`.
- Produces: `palette::{COLORS { trackFresh, trackStale, background, truth }, FRESH_S = 5, STALE_S = 30, staleness(ageS) -> number, trackColorInto(out: THREE.Color, ageS) -> THREE.Color}`; `ellipse::{Ellipse { major, minor, angle }, ellipseInto(out, cee, cen, cnn, k = 2) -> Ellipse}`; `<Tracks />`; the HUD's `data-testid="tracks"` count.

Each operator track is drawn as (spec §7.2): its 2σ position ellipse on the ground (a translucent fill and an outline ring, both to scale), a fixed 22 m centre marker (a tight ellipse is smaller than a pixel at the default camera distance; M1c replaces the marker with screen-space symbols) and a velocity leader to where the track will be in 10 s. All four are instanced meshes with per-instance colour over preallocated buffers, so the frame loop allocates nothing; they draw over the terrain (`depthTest: false`) because they are information, not geometry. Colour follows the single staleness ramp: the unknown-affiliation yellow while fresh (under 5 s), turning amber and fading halfway toward the background by 30 s, when the ground station drops the track and it leaves the frame. Colours are defined once in `palette.ts`; truth vehicles, which M0 drew in the same yellow, become neutral grey so the operator picture carries the colour (the Truth lens arrives in M1c).

The ellipse comes from the closed-form eigen-decomposition of the symmetric 2 × 2 position covariance: `λ = (cee + cnn)/2 ± √(((cee − cnn)/2)² + cen²)`, semi-axes `2√λ`, major-axis angle `½·atan2(2·cen, cee − cnn)` counter-clockwise from east, which is also the three.js rotation about +Y.

- [ ] **Step 1: Write the failing tests**

Create `web/src/scene/palette.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { COLORS, FRESH_S, STALE_S, staleness, trackColorInto } from './palette';

describe('staleness ramp', () => {
  test('is flat while fresh, linear to 30 s and then full', () => {
    expect(staleness(0)).toBe(0);
    expect(staleness(FRESH_S)).toBe(0);
    expect(staleness((FRESH_S + STALE_S) / 2)).toBeCloseTo(0.5, 12);
    expect(staleness(STALE_S)).toBe(1);
    expect(staleness(1000)).toBe(1);
  });

  test('fresh tracks are the unknown yellow; stale ones turn amber and dim', () => {
    const c = new THREE.Color();
    expect(trackColorInto(c, 4.9).equals(new THREE.Color(COLORS.trackFresh))).toBe(true);
    const old = trackColorInto(new THREE.Color(), STALE_S);
    const amber = new THREE.Color(COLORS.trackStale);
    // Halfway between amber and the background, channel by channel.
    const bg = new THREE.Color(COLORS.background);
    expect(old.r).toBeCloseTo((amber.r + bg.r) / 2, 6);
    expect(old.g).toBeCloseTo((amber.g + bg.g) / 2, 6);
    // Brightness falls monotonically along the ramp.
    const lum = (age: number) => {
      const x = trackColorInto(new THREE.Color(), age);
      return x.r + x.g + x.b;
    };
    expect(lum(10)).toBeLessThan(lum(5));
    expect(lum(29)).toBeLessThan(lum(10));
  });
});
```

Create `web/src/scene/ellipse.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { enuToThree } from './coords';
import { type Ellipse, ellipseInto } from './ellipse';

const blank = (): Ellipse => ({ major: 0, minor: 0, angle: 0 });

describe('ellipseInto', () => {
  test('axis-aligned covariances give 2σ semi-axes along east or north', () => {
    expect(ellipseInto(blank(), 16, 0, 4)).toEqual({ major: 8, minor: 4, angle: 0 });
    const north = ellipseInto(blank(), 4, 0, 16);
    expect([north.major, north.minor]).toEqual([8, 4]);
    expect(north.angle).toBeCloseTo(Math.PI / 2, 12);
  });

  test('a covariance stretched along the north-east diagonal', () => {
    // R(45°) diag(9, 1) Rᵀ = [[5, 4], [4, 5]].
    const e = ellipseInto(blank(), 5, 4, 5);
    expect(e.major).toBeCloseTo(6, 12);
    expect(e.minor).toBeCloseTo(2, 12);
    expect(e.angle).toBeCloseTo(Math.PI / 4, 12);
  });

  test('the major axis is an eigenvector with the larger eigenvalue', () => {
    const [cee, cen, cnn] = [30, -12, 7];
    const e = ellipseInto(blank(), cee, cen, cnn, 1);
    const [ve, vn] = [Math.cos(e.angle), Math.sin(e.angle)];
    const lambda = e.major * e.major;
    expect(cee * ve + cen * vn).toBeCloseTo(lambda * ve, 9);
    expect(cen * ve + cnn * vn).toBeCloseTo(lambda * vn, 9);
  });

  test('rotation.y = angle points a model’s +X along the major axis in the scene', () => {
    const e = ellipseInto(blank(), 5, 4, 5);
    const axis = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(0, e.angle, 0));
    const [x, , z] = enuToThree(Math.cos(e.angle), Math.sin(e.angle), 0);
    expect(axis.x).toBeCloseTo(x, 12);
    expect(axis.z).toBeCloseTo(z, 12);
  });

  test('rounding that makes the covariance slightly indefinite does not produce NaN', () => {
    const e = ellipseInto(blank(), 1e-9, 1e-9, 1e-9);
    expect(Number.isNaN(e.minor)).toBe(false);
  });
});
```

In `web/e2e/smoke.spec.ts`, replace the `curr` and `session` lines of `TestStore.getState()` with:
```ts
    curr: { tick: number; drones: Float32Array; vehicles: Float32Array; tracks: Float32Array } | null;
    session: {
      durationTicks: number;
      drones: number;
      vehicles: number;
      scenario: { name: string };
      frameStrides: Record<string, number>;
    } | null;
```
and add before `test('seeking lands exactly on the requested tick and past the end clamps', …)`:
```ts
test('Valley Watch shows operator tracks within ten simulated seconds', async ({ page }) => {
  // A headless run (skein run, seed 1) puts the first track in the operator picture at 0.3 s:
  // vehicle 5 starts inside the launching drones' field of regard. Ten seconds leaves a wide
  // margin and still fails if sensing, tracking, reporting or fusion breaks.
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) >= 100);
  const seen = await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    return { floats: s.curr!.tracks.length, strides: s.session!.frameStrides };
  });
  // TRACK_STRIDE (11): origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s.
  expect(seen.floats).toBeGreaterThan(0);
  expect(seen.floats % 11).toBe(0);
  expect(seen.strides).toEqual({ drone: 6, vehicle: 4, fleet: 5, track: 11 });
  await expect(page.getByTestId('tracks')).not.toHaveText('0 tracks');
  expect(errors).toEqual([]);
});
```

The 10 s bound comes from a measurement: the prototype's `docs/metrics/valley-watch-m0.json` has `first_held_s` 0.3 for vehicle 5, and the first operator track exists at tick 3. Confirm it on your build before relying on the bound:
```bash
cargo build --release -p skein-cli
./target/release/skein run --scenario scenarios/valley-watch-m0.json --seed 1 --ticks 200 | python -c "import json,sys; v=json.load(sys.stdin)['evaluation']['vehicles']; print(min(x['first_held_s'] for x in v if x['first_held_s'] is not None))"
```
Expected: `0.30000000000000004` (tick 3). If it exceeds 5 s, stop and investigate rather than raising the bound.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd web && npx vitest run src/scene`
Expected: FAIL (`./palette` and `./ellipse` cannot be resolved).

- [ ] **Step 3: Implement the palette, the ellipse and the track layer**

Create `web/src/scene/palette.ts`:
```ts
import * as THREE from 'three';

/** Colours carry meaning and are defined once (spec §9 rule 1). */
export const COLORS = {
  /** A fresh operator track: a ground vehicle of unknown affiliation. */
  trackFresh: '#e8c547',
  /** The same track at the end of the staleness ramp: needs attention. */
  trackStale: '#f0902a',
  /** The scene background, which stale tracks fade toward. */
  background: '#0b0f14',
  /** True vehicle positions: the evaluator's view, deliberately neutral. */
  truth: '#8a939e',
} as const;

/** The one staleness ramp (spec §7.2): fresh under 5 s, fully amber at 30 s, when the ground station drops the track. */
export const FRESH_S = 5;
export const STALE_S = 30;

/** 0 while fresh, rising linearly to 1 at `STALE_S`. */
export function staleness(ageS: number): number {
  return Math.min(1, Math.max(0, (ageS - FRESH_S) / (STALE_S - FRESH_S)));
}

const fresh = new THREE.Color(COLORS.trackFresh);
const stale = new THREE.Color(COLORS.trackStale);
const background = new THREE.Color(COLORS.background);

/** A track's colour at `ageS` into `out`: yellow turning amber and fading halfway to the background. */
export function trackColorInto(out: THREE.Color, ageS: number): THREE.Color {
  const s = staleness(ageS);
  return out.lerpColors(fresh, stale, s).lerp(background, 0.5 * s);
}
```

Create `web/src/scene/ellipse.ts`:
```ts
/**
 * Semi-axes (m) and orientation of an uncertainty ellipse on the ground. `angle` is the major
 * axis's direction in radians, counter-clockwise from east toward north, which is also the
 * three.js rotation about +Y that turns a model's local +X onto that direction.
 */
export interface Ellipse {
  major: number;
  minor: number;
  angle: number;
}

/**
 * The `k`σ ellipse of the position covariance `[[cee, cen], [cen, cnn]]`, from the closed-form
 * eigen-decomposition of a symmetric 2 × 2 matrix. Writes into `out` so the frame loop never
 * allocates. Display only: the engine never sees the result.
 */
export function ellipseInto(out: Ellipse, cee: number, cen: number, cnn: number, k = 2): Ellipse {
  const mean = (cee + cnn) / 2;
  const radius = Math.hypot((cee - cnn) / 2, cen);
  out.major = k * Math.sqrt(Math.max(mean + radius, 0));
  out.minor = k * Math.sqrt(Math.max(mean - radius, 0));
  out.angle = 0.5 * Math.atan2(2 * cen, cee - cnn);
  return out;
}
```

Create `web/src/scene/Tracks.tsx`:
```tsx
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import { TRACK, TRACK_STRIDE, alphaAt, interpolateTracksInto } from '../transport/frame';
import { headingToYaw } from './coords';
import { type Ellipse, ellipseInto } from './ellipse';
import { trackColorInto } from './palette';

/** Most operator tracks drawn: one per vehicle plus short-lived duplicates. */
export const MAX_TRACKS = 256;
/** Track overlays float this far above the terrain under the track, m. */
const LIFT_M = 6;
/** The velocity leader reaches where the track will be this many seconds ahead. */
const LEADER_S = 10;
const LEADER_WIDTH_M = 6;
/** Fixed-size centre marker, m: a tight ellipse is smaller than a pixel at the default camera distance. */
const MARKER_M = 22;
/** Smallest drawn scale, m, so a degenerate axis never collapses a matrix. */
const MIN_SCALE_M = 0.1;

function overlay(opacity: number): THREE.MeshBasicMaterial {
  // Track symbols are information, not geometry: always drawn over the terrain.
  return new THREE.MeshBasicMaterial({ transparent: true, opacity, depthTest: false, depthWrite: false });
}

function finish(mesh: THREE.InstancedMesh, count: number): void {
  mesh.count = count;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/**
 * The operator picture (spec §7.2): each ground-station track as its 2σ position ellipse, a
 * centre marker and a velocity leader, coloured by the staleness ramp.
 */
export function Tracks() {
  const fill = useRef<THREE.InstancedMesh>(null);
  const ring = useRef<THREE.InstancedMesh>(null);
  const marker = useRef<THREE.InstancedMesh>(null);
  const leader = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => {
    const disc = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
    const band = new THREE.RingGeometry(0.88, 1, 48).rotateX(-Math.PI / 2);
    const dot = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
    // A unit bar from the origin along −Z, the direction models face.
    const bar = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, -0.5);
    return { disc, band, dot, bar };
  }, []);
  const material = useMemo(
    () => ({ fill: overlay(0.16), ring: overlay(0.9), marker: overlay(0.95), leader: overlay(0.85) }),
    [],
  );
  // Preallocated so the frame loop never allocates.
  const scratch = useMemo(
    () => ({
      buf: new Float32Array(MAX_TRACKS * TRACK_STRIDE),
      obj: new THREE.Object3D(),
      color: new THREE.Color(),
      ellipse: { major: 0, minor: 0, angle: 0 } as Ellipse,
    }),
    [],
  );

  useFrame(() => {
    const f = fill.current;
    const r = ring.current;
    const m = marker.current;
    const l = leader.current;
    const { prev, curr, prevAt, currAt } = useStore.getState();
    if (!f || !r || !m || !l || !prev || !curr) return;
    const { buf, obj, color, ellipse } = scratch;
    const n = interpolateTracksInto(buf, prev.tracks, curr.tracks, alphaAt(performance.now(), prevAt, currAt));
    for (let i = 0; i < n; i++) {
      const o = i * TRACK_STRIDE;
      trackColorInto(color, buf[o + TRACK.age]);
      ellipseInto(ellipse, buf[o + TRACK.cee], buf[o + TRACK.cen], buf[o + TRACK.cnn]);
      obj.position.set(buf[o + TRACK.e], buf[o + TRACK.u] + LIFT_M, -buf[o + TRACK.n]);

      obj.rotation.set(0, ellipse.angle, 0);
      obj.scale.set(Math.max(ellipse.major, MIN_SCALE_M), 1, Math.max(ellipse.minor, MIN_SCALE_M));
      obj.updateMatrix();
      f.setMatrixAt(i, obj.matrix);
      f.setColorAt(i, color);
      r.setMatrixAt(i, obj.matrix);
      r.setColorAt(i, color);

      obj.rotation.set(0, 0, 0);
      obj.scale.set(MARKER_M, 1, MARKER_M);
      obj.updateMatrix();
      m.setMatrixAt(i, obj.matrix);
      m.setColorAt(i, color);

      const ve = buf[o + TRACK.ve];
      const vn = buf[o + TRACK.vn];
      obj.rotation.set(0, headingToYaw(Math.atan2(ve, vn)), 0);
      obj.scale.set(LEADER_WIDTH_M, 1, Math.max(Math.hypot(ve, vn) * LEADER_S, MIN_SCALE_M));
      obj.updateMatrix();
      l.setMatrixAt(i, obj.matrix);
      l.setColorAt(i, color);
    }
    finish(f, n);
    finish(r, n);
    finish(m, n);
    finish(l, n);
  });

  return (
    <>
      <instancedMesh ref={fill} args={[geometry.disc, material.fill, MAX_TRACKS]} frustumCulled={false} renderOrder={10} />
      <instancedMesh ref={ring} args={[geometry.band, material.ring, MAX_TRACKS]} frustumCulled={false} renderOrder={11} />
      <instancedMesh ref={leader} args={[geometry.bar, material.leader, MAX_TRACKS]} frustumCulled={false} renderOrder={12} />
      <instancedMesh ref={marker} args={[geometry.dot, material.marker, MAX_TRACKS]} frustumCulled={false} renderOrder={13} />
    </>
  );
}
```

In `web/src/scene/Scene.tsx`, add `import { Tracks } from './Tracks';` after `import { Terrain } from './Terrain';` and `<Tracks />` after `<Vehicles session={session} />`.

In `web/src/scene/Vehicles.tsx`, add `import { COLORS } from './palette';` after the `coords` import and replace `<meshBasicMaterial color="#e8c547" />` with:
```tsx
      {/* Truth: the evaluator's view, neutral so the operator picture's tracks carry the colour. */}
      <meshBasicMaterial color={COLORS.truth} />
```

In `web/src/ui/Hud.tsx`, import `TRACK_STRIDE` beside `FLEET_STRIDE`, add after the `reporting` selector:
```tsx
  const tracks = useStore((s) => (s.curr ? s.curr.tracks.length / TRACK_STRIDE : 0));
```
and after `<span>{reporting} reporting</span>`:
```tsx
      <span data-testid="tracks">{tracks} tracks</span>
```

- [ ] **Step 4: Run the tests to verify they pass**

Run:
```bash
cd web && npm run typecheck && npm run lint && npm test && npm run build && npm run smoke
```
Expected: vitest PASS (9 files, 44 tests in the prototype); Playwright 8 passed, including `Valley Watch shows operator tracks within ten simulated seconds`.

- [ ] **Step 5: Look at it**

Run `cd web && npm run dev` and open `http://localhost:5190/`. Within seconds yellow track markers with velocity leaders appear on the roads near the centre, the HUD counts `N tracks`, and zooming in shows each marker's ellipse. Open `?scenario=/straight-road.json&seed=1` to watch one track follow the vehicle along the road, reverse at the ends and, when the drones lose it, turn amber and vanish after 30 s. Nothing in the picture should jitter at 1× (tracks interpolate between frames by identity).

- [ ] **Step 6: Commit**

```bash
git add web/src/scene/palette.ts web/src/scene/palette.test.ts web/src/scene/ellipse.ts web/src/scene/ellipse.test.ts web/src/scene/Tracks.tsx web/src/scene/Scene.tsx web/src/scene/Vehicles.tsx web/src/ui/Hud.tsx web/e2e/smoke.spec.ts
git commit -m "feat(web): draw operator tracks as 2σ ellipses with velocity leaders and staleness"
```

---

### Task 14: Measure, record the M1a release note and update the roadmap

**Files:**
- Modify: `web/e2e/perf.spec.ts` (replace)
- Create: `docs/releases/m1a.md`
- Modify: `docs/roadmap.md`

**Interfaces:**
- Consumes: the CLI (`run`, `bench`), the straight-road and crossing tests, `docs/metrics/*.json`, the web perf probe.

- [ ] **Step 1: Make the perf probe report each seek**

Far-forward seeks are expected to miss the budget (see the preamble), so the probe records every seek with where it started and how far playback had got, instead of only the worst. Replace `web/e2e/perf.spec.ts` with:
```ts
import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

interface PerfStore {
  getState(): {
    curr: { tick: number; stats: { stepMs: number; ticksStepped: number } } | null;
    session: { durationTicks: number } | null;
    setRate(r: number): void;
    play(): void;
    pause(): void;
    seek(t: number): Promise<void>;
  };
}

test('@perf M1a on Valley Watch', async ({ page }) => {
  const t0 = Date.now();
  await page.goto('/?scenario=/valley-watch-m0.json&seed=1');
  await page.waitForFunction(() => (window as unknown as { __skeinStore: PerfStore }).__skeinStore.getState().curr !== null);
  const timeToFirstFrameMs = Date.now() - t0;

  const result = await page.evaluate(async () => {
    const store = (window as unknown as { __skeinStore: PerfStore }).__skeinStore;
    const s = store.getState();
    s.setRate(160);
    s.play();
    const deltas: number[] = [];
    const stepMs: number[] = [];
    let last = performance.now();
    let lastTick = -1;
    const end = last + 10_000;
    await new Promise<void>((resolve) => {
      const frame = (now: number) => {
        deltas.push(now - last);
        last = now;
        const c = store.getState().curr;
        if (c && c.tick !== lastTick && c.stats.ticksStepped > 0) {
          stepMs.push(c.stats.stepMs);
          lastTick = c.tick;
        }
        if (now < end) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
    s.pause();
    const sorted = [...deltas].sort((a, b) => a - b);
    const p95FrameMs = sorted[Math.floor(sorted.length * 0.95)];
    const meanStepMs = stepMs.reduce((a, b) => a + b, 0) / Math.max(1, stepMs.length);
    const duration = s.session!.durationTicks;
    // How far playback got: seeks beyond it must simulate forward from the latest snapshot.
    const reachedTick = store.getState().curr!.tick;
    const seeks: { from: number; target: number; ms: number }[] = [];
    for (const target of [Math.floor(duration * 0.37), Math.floor(duration * 0.91), 55, duration]) {
      const from = store.getState().curr!.tick;
      const a = performance.now();
      await s.seek(target);
      seeks.push({ from, target, ms: performance.now() - a });
    }
    const maxSeekMs = Math.max(...seeks.map((x) => x.ms));
    return { p95FrameMs, meanStepMs, reachedTick, seeks, maxSeekMs, frames: deltas.length };
  });

  const out = { timeToFirstFrameMs, ...result, measuredAt: new Date().toISOString() };
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/perf-m1a.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out));
  expect(result.frames).toBeGreaterThan(0);
});
```

Run: `cd web && npm run typecheck && npm run lint`
Expected: no errors.

- [ ] **Step 2: Measure**

Run each and keep the outputs:
```bash
cargo build --release -p skein-cli
./target/release/skein bench --scenario scenarios/valley-watch-m0.json --ticks 12000
./target/release/skein bench --scenario scenarios/valley-watch-m0.json --ticks 1000 --drones 200
./target/release/skein bench --scenario scenarios/valley-watch-m0.json --ticks 500 --drones 500
cargo test -p skein-engine --test straight_road -- --nocapture
cargo test -p skein-autonomy --test crossing -- --nocapture
cat docs/metrics/valley-watch-m0.json docs/metrics/straight-road.json docs/metrics/test-ridges.json
cd web && npm run wasm && npm run build && gzip -c dist/assets/*.wasm | wc -c && cd ..
ls -l scenarios/tiles/valley-of-fire/height.u16
cd web && PERF=1 npx playwright test --grep @perf --headed && cat test-results/perf-m1a.json && cd ..
git rev-parse --short HEAD
```
The browser measurement must run headed on the owner's machine (headless Chromium renders in software and understates frame rate). For orientation, the prototype measured: native tick 283 µs over 12,000 ticks; 2,351 µs at 200 drones (1,000 ticks) and 8,169 µs at 500 drones (500 ticks); 141,500 bytes of gzipped WASM; and, headless, 0.50 ms per WASM tick and seeks of 1,402 ms (2,837 ticks forward), 4,393 ms (6,480 ticks forward), 96 ms (backward to tick 55) and 930 ms (1,100 ticks forward to the end).

- [ ] **Step 3: Write the release note from the measurements**

Create `docs/releases/m1a.md`. Every number comes from the Step 2 outputs and the committed summaries, copied exactly; do not round up or estimate. Mark every budget that is missed as missed, in the table and in Honest limits. Structure:
```markdown
# M1a Sense and Track — release note

Internal increment of M1 Custody. Engine source: <git rev-parse --short HEAD>. Measured on <machine> on <date>.

## What works
- Drones detect vehicles with an abstract electro-optical sensor (1.5 km slant range, 10° minimum
  depression, terrain line of sight, Pd(r) = 0.95 · (1 − (r/R)²), σ(r) = 3 m + 0.01 · r), track them with
  a constant-velocity Kalman filter and optimal assignment, and fuse one another's 2 Hz track reports with
  Covariance Intersection. The ground station fuses the same reports into the operator picture.
- The web app draws each operator track as its 2σ ellipse with a velocity leader, fading from yellow to
  amber by 30 s, when the ground station drops it. The HUD counts tracks.
- An engine-only evaluator measures custody, first detection, breaks, identity changes and swaps, NEES,
  position error, track age and message load. `skein run` reports them; `docs/metrics/` commits them per
  scenario and CI checks they are current.
- Native and WASM runs produce identical per-tick digests for all three scenarios at full length
  (`bash tools/parity/parity.sh`: test-ridges and straight-road 6,000 ticks, valley-watch-m0 12,000).

## Tracking quality (seed 1, `docs/metrics/`)
| Scenario | Custody | Breaks | Identity changes | Swaps (crowded) | Steady NEES (samples) | Maneuvering NEES (samples) | Mean error | Mean age | Messages / bytes per drone-second |
|---|---|---|---|---|---|---|---|---|---|
| valley-watch-m0 | … | … | … | … (…) | … (…) | … (…) | … m | … s | … / … |
| straight-road | … | … | … | … (…) | … (…) | … (…) | … m | … s | … / … |
| test-ridges | … | … | … | … (…) | … (…) | … (…) | … m | … s | … / … |

Valley Watch's custody fraction is M1's first recorded baseline (spec §13).

## Estimator consistency
- Filter alone, truth from its own model (`the_filter_is_consistent_when_the_truth_follows_its_model`):
  NEES and NIS inside their two-sided 95 % bounds.
- Straight road, 10 seeds (`cargo test -p skein-engine --test straight_road -- --nocapture`): paste the
  three printed NEES lines. Not overconfident on steady road; conservative below the lower bound there,
  because process noise sized for maneuvers covers accelerations a steady vehicle does not make; above 4
  while maneuvering: the IMM upgrade case (spec §6.10).

## Crossing vehicles (`cargo test -p skein-autonomy --test crossing -- --nocapture`)
Paste the two printed lines (identity changes over 20 seeds × 2 vehicles, right-angle crossing and
head-on pass).

## Budgets (spec §8.2)
| Budget | Target | Measured | Source |
|---|---|---|---|
| Engine tick, Valley Watch, WASM | ≤ 3 ms | … ms | perf-m1a.json `meanStepMs` |
| Engine tick, Valley Watch, native | — | … µs | skein bench --ticks 12000 |
| Render frame p95 | ≤ 16.7 ms | … ms | perf-m1a.json |
| Time to first frame | ≤ 3 s | … ms | perf-m1a.json |
| WASM size, gzipped | ≤ 1.5 MB | … bytes | gzip \| wc -c |
| Terrain tile | ≤ 5 MB | … bytes | ls -l |
| Seek within simulated time | ≤ 500 ms | … ms | perf-m1a.json `seeks` (backward) |
| Seek ahead of simulated time | ≤ 500 ms | … ms (…): missed | perf-m1a.json `seeks` (forward) |

## Scale probe (reported, not gated)
| Drones | Native mean tick | Source |
|---|---|---|
| 50 | … µs | skein bench --ticks 12000 |
| 200 | … µs | skein bench --ticks 1000 --drones 200 |
| 500 | … µs | skein bench --ticks 500 --drones 500 |

## Honest limits
- Every drone that sees a vehicle reports it (no custody until M1b), so fusion dominates the tick.
- Identity swaps concentrate where vehicles drive within 100 m of one another (Valley Watch: … of …
  swaps); M0 vehicles have no following model and can overlap on shared roads. JPDA or
  multiple-hypothesis tracking is the upgrade (spec §6.10).
- An instant reversal at a dead end occasionally breaks a track; the old track keeps its velocity and
  fades out over 30 s beside the new one.
- Valley Watch vehicle … never enters any drone's field of regard (custody 0).
- Seeking ahead of simulated time costs about … ms per 1,000 ticks and misses the 500 ms budget.
  Proposed fix (M1c): a background look-ahead simulation in the worker that fills snapshots ahead of
  playback.

## Rough edges
- A tight ellipse (2σ ≈ 10 m) is smaller than a pixel at the default camera distance; the fixed-size
  centre marker keeps each track visible until M1c's screen-space symbols.
```

- [ ] **Step 4: Update the roadmap**

In `docs/roadmap.md`, replace the status block
```markdown
Status: **M0 Foundations — complete** ·
[System design](specs/2026-09-24-skein-design.md) · [M0 plan](plans/2026-09-24-m0-foundations.md) ·
[M0 release note](releases/m0.md)
```
with
```markdown
Status: **M1 Custody — in progress: M1a Sense and track complete; M1b Search and custody next** ·
[System design](specs/2026-09-24-skein-design.md) · [M0 plan](plans/2026-09-24-m0-foundations.md) ·
[M0 release note](releases/m0.md) · [M1a plan](plans/2026-09-24-m1a-sense-and-track.md) ·
[M1a release note](releases/m1a.md)
```
In the M1 row, replace `Next — spec to write` with `In progress (M1a: sensing, tracking, fusion, operator picture)`, and add under "Open owner decisions":
```markdown
- Seek ahead of simulated time misses the 500 ms budget since M1a (see the M1a release note): fix in M1c
  with look-ahead snapshots, or earlier.
```

- [ ] **Step 5: Final checks and commit**

```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/parity/parity.sh
bash tools/metrics/summaries.sh --check
cd web && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke && cd ..
git add web/e2e/perf.spec.ts docs/releases/m1a.md docs/roadmap.md
git commit -m "docs(release): record M1a measurements, budgets and limits"
```
Expected: every command passes; three `parity ok` lines; the metrics check exits 0; 8 Playwright smoke tests pass.

---

## Self-review

Checked against the spec and the design brief after writing:

- **Spec coverage.** §6.1 sensing: Task 1 (parameters, geometry), Task 8 (tick step 3, Pd, noise, keyed draws, identity-free sorted lists). §6.2 tracking: Tasks 3 (CV filter, NIS), 4 (optimal assignment), 6 (gating, lifecycle over sensing opportunities, 15 s drop), 7 (30 s station drop). §6.3 fusion: Tasks 5 (CI with trace-minimizing weight), 7 (2 Hz reports with identity, state, covariance, measurement time and source; gated association; lower identity wins; the station's operator picture with age). §6.8 evaluator: Task 9 (all metrics that exist without allocation), Task 11 (message load per node, CLI summary). §4.2 boundary: sensing and evaluator in the engine; `check_boundary.py` in Tasks 1, 6, 7, 9, 14. §4.3 frames: Task 12. §5.1 tick order: Tasks 8, 9. §5.4 determinism: linalg and every estimator use only `+ − × ÷ sqrt`; streams appended; parity at full length for every scenario in Task 11. §5.5 overridable parameters: Task 1. §7.2 ellipses, leaders, staleness ramp: Task 13. §8.1 metrics summary committed: Task 11. §8.2 budgets: Task 14 (with the seek miss). §13 NEES on straight road: Tasks 3 and 10, with the departure explained in the preamble.
- **Placeholders.** The only `…` and `<…>` slots are in the release-note template of Task 14, each naming the command whose output fills it; no step says "TBD", "handle edge cases" or "similar to".
- **Type consistency.** Names used across tasks were compiled together in the prototype: `SensorParams`, `TrackingParams::{ticks, report_period_ticks}`, `Detection`, `observable`, `TrackId`, `TrackReport`, `Estimate`, `assign`, `covariance_intersection`, `Perception::{new, step_drone, step_station, reports, tracks, track}`, `Track::confirmed`, `StationBrain::picture`, `Sim::{operator_picture, observations, evaluation, write_operator_tracks}`, `Evaluation`, `MessageLoad`, `TRACK_STRIDE`/`TRACK`, `interpolateTracksInto`, `strideMismatches`, `ellipseInto`, `trackColorInto`.
- **Review Focus.** Each of the five lines names the tests that pin it; the two that no earlier draft covered (identity uniqueness with covariance health over a long run, and periods shorter than a tick) were added to Tasks 8 and 1.
