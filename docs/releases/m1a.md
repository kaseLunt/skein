# M1a Sense and Track — release note

Internal increment of M1 Custody. Engine source: `0bf8036`. Measured on Intel(R) Core(TM) Ultra 7 265KF
(20 cores), NVIDIA GeForce RTX 5070, 68,414,750,720 bytes RAM (~63.7 GiB) on 2026-09-24.

## What works
- Drones detect vehicles with an abstract electro-optical sensor (1.5 km slant range, 10° minimum
  depression, terrain line of sight, Pd(r) = 0.95 · (1 − (r/R)²), σ(r) = 3 m + 0.01 · r), track them with
  a constant-velocity Kalman filter and optimal assignment, and fuse one another's 2 Hz track reports with
  Covariance Intersection. The ground station fuses the same reports into the operator picture.
- A detection's reported covariance is computed from the measured geometry (the drone's own position and
  the measured point), never from the true range (found by the Codex cross-model review, spec §11).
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
| valley-watch-m0 | 0.8207 | 303 | 174 | 141 (137) | 2.0159 (619) | 2.6086 (1751) | 6.3132 m | 0.4249 s | 2.9476 / 384.0802 |
| straight-road | 0.9966 | 4 | 0 | 0 (0) | 1.7720 (108) | 3.7341 (12) | 5.7919 m | 0.7683 s | 2.4588 / 300.9233 |
| test-ridges | 0.9867 | 59 | 17 | 7 (6) | 2.0908 (428) | 4.1233 (47) | 4.9432 m | 0.2850 s | 4.9108 / 717.6252 |

Table values are truncated to four decimal places for readability; source figures (uncut) are in
`docs/metrics/valley-watch-m0.json`, `docs/metrics/straight-road.json`, `docs/metrics/test-ridges.json`.

Valley Watch's custody fraction is M1's first recorded baseline (spec §13).

Custody follows spec §6.8 literally: a track holds a vehicle when the vehicle's true position is inside
the track's own 3σ gate, and that gate grows with the track's covariance, so an old track with a wide
covariance can "hold" a vehicle hundreds of metres away (`crates/skein-engine/src/evaluator.rs`). Whether
to cap track age for custody is an owner / M1b decision to make before the M1 custody threshold is fixed.

## Estimator consistency
- Filter alone, truth from its own model (`the_filter_is_consistent_when_the_truth_follows_its_model`):
  NEES and NIS inside their two-sided 95 % bounds.
- Straight road, 10 seeds (`cargo test -p skein-engine --test straight_road -- --nocapture`):
  ```
  steady NEES over 1085 samples: 1.902 (95 % bounds 3.833–4.170)
  steady position NEES: 1.399 (95 % bounds 1.883–2.121)
  maneuvering NEES over 68 samples: 6.421
  ```
  Not overconfident on steady road; conservative below the lower bound there, because process noise sized
  for maneuvers covers accelerations a steady vehicle does not make; above 4 while maneuvering: the IMM
  upgrade case (spec §6.10). Spec §13's exit criterion is gated on the upper bound only (no overconfidence);
  the lower-bound reading above is reported for context, not gated.
- The evaluator samples NEES (here and in the table above) only while the vehicle is held, that is with its
  true position inside the 3σ gate of its associated operator track. That truncates the overconfident tail,
  so reported NEES is conditioned on custody and biased low; the truncated share is bounded by
  1 − custody fraction (`crates/skein-engine/src/evaluator.rs`).

## Crossing vehicles (`cargo test -p skein-autonomy --test crossing -- --nocapture`)
```
head-on pass: 0 identity changes over 20 seeds × 2 vehicles
right-angle crossing: 6 identity changes over 20 seeds × 2 vehicles
```

## Budgets (spec §8.2)
| Budget | Target | Measured | Source |
|---|---|---|---|
| Engine tick, Valley Watch, WASM | ≤ 3 ms | 0.47684178753319606 ms | perf-m1a.json `meanStepMs` |
| Engine tick, Valley Watch, native | — | 400.3774916666667 µs | skein bench --ticks 12000 |
| Render frame p95 | ≤ 16.7 ms | 8.600000000000364 ms | perf-m1a.json |
| Time to first frame | ≤ 3 s | 274 ms | perf-m1a.json |
| WASM size, gzipped | ≤ 1.5 MB | 141,468 bytes | gzip \| wc -c |
| Terrain tile | ≤ 5 MB | 2,097,152 bytes | ls -l |
| Seek within simulated time | ≤ 500 ms | 9.5 ms | perf-m1a.json `seeks` (backward) |
| Seek ahead of simulated time | ≤ 500 ms | 4,187.800000011921 ms (6,520 ticks): missed | perf-m1a.json `seeks` (forward) |

### Seek detail (ruling R6)
The worker keeps a map of snapshots taken every `SNAPSHOT_INTERVAL` (100) simulated ticks
(`web/src/worker/session.ts`), never dropped by a plain seek. Each seek picks the latest existing
snapshot at or before the target (`planSeek`) and re-simulates tick by tick up to the target
(`web/src/worker/sim.worker.ts`). The perf probe records only each seek's target tick and duration, not
snapshot state directly, so starting tick here is derived: the latest multiple of 100 at or below the
target, capped at the highest tick the running session had already simulated before that seek (0 for the
session start; thereafter the previous seek's own landing point, since new snapshots are taken while
stepping forward to it). Ticks re-simulated is target minus that starting tick.

| # | Target tick | Starting tick (snapshot) | Ticks re-simulated | Measured | Budget |
|---|---|---|---|---|---|
| 1 | 4,440 | 1,500 | 2,940 | 1,376.3999999761581 ms | ahead of simulated time: missed |
| 2 | 10,920 | 4,400 | 6,520 | 4,187.800000011921 ms | ahead of simulated time: missed |
| 3 | 55 | 0 | 55 | 9.5 ms | within simulated time: met |
| 4 | 12,000 | 10,900 | 1,100 | 853.3999999761581 ms | ahead of simulated time: missed |

(Session before seek 1 had played to tick 1,597, i.e. up through the tick-1,500 snapshot; seek 3 goes
backward and does not delete the tick-4,400–10,900 snapshots already taken, so seek 4's starting tick is
10,900, not a snapshot near tick 55.)

## Scale probe (reported, not gated)
| Drones | Native mean tick | Source |
|---|---|---|
| 50 | 400.3774916666667 µs | skein bench --ticks 12000 |
| 200 | 3337.5991 µs | skein bench --ticks 1000 --drones 200 |
| 500 | 11508.203800000001 µs | skein bench --ticks 500 --drones 500 |

## Honest limits
- Every drone that sees a vehicle reports it (no custody until M1b).
- Report fusion matches a report to a local track by identity first, without a distance gate, which
  departs from spec §6.3 ("associated to local tracks by gated Mahalanobis distance"). One identity can
  name different vehicles at different nodes, and a final-review probe (not committed) found cases where
  identity-first fusion blends the estimates of different vehicles this way. Resolving cross-node identity
  collisions, and whether to gate identity matches, is an M1b design item.
- Identity swaps concentrate where vehicles drive within 100 m of one another (Valley Watch: 137 of 141
  swaps); M0 vehicles have no following model and can overlap on shared roads. JPDA or
  multiple-hypothesis tracking is the upgrade (spec §6.10).
- An instant reversal at a dead end occasionally breaks a track; the old track keeps its velocity and
  fades out over 30 s beside the new one.
- A vehicle that first appears within about 16 m of a vehicle a drone already tracks (at σ = 5 m
  detections) is absorbed into that track and never gets its own: a track born from one detection takes
  the detection's position covariance (25 m² here) and an unknown velocity, which puts it inside the
  full-state merge gate of the established track the tick it is born. Tracks that already exist stay
  separate at that spacing. Measured with noiseless detections (declared σ = 5 m), vehicle A tracked alone
  for 5 s, then vehicle B appearing beside it at the same velocity
  (`crates/skein-autonomy/tests/tracking.rs::a_vehicle_first_seen_close_beside_a_tracked_one_is_absorbed_into_its_track`,
  `cargo test -p skein-autonomy --test tracking -- --nocapture`):
  ```
  vehicle B first seen 8 m beside tracked vehicle A: 1 track(s) at the end
  vehicle B first seen 12 m beside tracked vehicle A: 1 track(s) at the end
  vehicle B first seen 16 m beside tracked vehicle A: 1 track(s) at the end
  vehicle B first seen 17 m beside tracked vehicle A: 2 track(s) at the end
  vehicle B first seen 20 m beside tracked vehicle A: 2 track(s) at the end
  vehicle B first seen 20 m beside A, then held 12 m beside it: 2 track(s) at the end
  ```
  JPDA or multiple-hypothesis tracking is the upgrade (spec §6.10).
- Valley Watch vehicle 7 is never detected (custody 0, no first detection —
  `docs/metrics/valley-watch-m0.json`).
- Seeking ahead of simulated time costs 607.7 ms per 1,000 re-simulated ticks (6,417.599999964237 ms over
  10,560 ticks, the three ahead-of-simulated-time seeks above; 607.727… truncated) and misses the 500 ms
  budget. Proposed fix (M1c): a background look-ahead simulation in the worker that fills snapshots ahead
  of playback.

## Rough edges
- A tight ellipse (2σ ≈ 10 m) is smaller than a pixel at the default camera distance; the fixed-size
  centre marker keeps each track visible until M1c's screen-space symbols.

## Carried forward
- M1b: cross-node identity collisions and whether identity matches are gated; the custody definition,
  including a track-age cap, before the custody threshold is fixed; fusion cost scales with reporters ×
  receivers (custody should reduce it).
- M2: preserve the original `sent_tick` through relays or add a state tick to `TrackReport`, then
  de-duplicate to the freshest copy; drop reports whose source is the receiving node; bump
  `SNAPSHOT_FORMAT` whenever `SimState` changes.
- M1c: the frame stride check verifies stride but not field order; tracks beyond 256 are not drawn while
  the HUD counts them; parameter sanity ranges so absurd values fail with the field name.
- M4: the sensor position used for the reported covariance (`crates/skein-engine/src/sensing.rs`) must
  become the drone's navigation estimate of its own position, not its true position.
