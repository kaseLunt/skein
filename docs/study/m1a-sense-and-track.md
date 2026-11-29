# M1a Sense and Track — study note

2026-11-28: this note's figures are as read when it was written. One file it cites,
`docs/metrics/valley-watch-m0.json`, has been made again since, on later code, and the table at the
note's end, [Since this note](#since-this-note), lists what moved.

2026-11-28: the code links were anchored again. Each opens on its symbol as the tree stands after
the merge with `main` (`ac62861`), which moved code and unit tests into module files; the line
numbers are no longer those of the commit named below.

A study note explains one milestone's mechanisms well enough to explain and defend them: the
idea, the key equations, the tuning, the measured results, and where each piece
breaks. This one describes `main` at `6ce08d9` (M1a merged); code links point at that commit's
line numbers.

**How to use it.** Read a section, open its code links, run its test, then answer the questions in
§12 aloud before expanding the answers. If you can't explain a number in §10, reread the section
that produced it.

1. [The 60-second answer](#1-the-60-second-answer)
2. [One tick, end to end](#2-one-tick-end-to-end)
3. [Foundations M1a rests on](#3-foundations-m1a-rests-on)
4. [Sensor model](#4-sensor-model)
5. [The Kalman filter](#5-the-kalman-filter)
6. [Gating and association](#6-gating-and-association)
7. [Track lifecycle](#7-track-lifecycle)
8. [Decentralized fusion: Covariance Intersection](#8-decentralized-fusion-covariance-intersection)
9. [Measuring honestly: the evaluator](#9-measuring-honestly-the-evaluator)
10. [Numbers to know](#10-numbers-to-know)
11. [Where it breaks and what comes next](#11-where-it-breaks-and-what-comes-next)
12. [Questions to be able to answer](#12-questions-to-be-able-to-answer)
13. [Try it](#13-try-it)
14. [Further reading](#14-further-reading)

---

## 1. The 60-second answer

"Walk me through what you built in M1a":

> Fifty drones fly over real terrain. Each has an abstract camera: it detects the vehicles it has
> line of sight to, with detection probability and position noise that get worse with range, and
> it gets positions only, never identities. Each drone runs its own multi-target tracker: a
> constant-velocity Kalman filter per track, chi-square gating, and optimal (Hungarian) assignment
> of detections to tracks. Drones broadcast their tracks at 2 Hz, and every receiver fuses them
> with Covariance Intersection. In a mesh you can't know how correlated two estimates are, and an
> ordinary Kalman merge would count the same information twice. The ground station runs the same
> fusion code on reports alone; its tracks are the operator's picture. A separate evaluator, the
> only code that sees truth, scores that picture: custody, breaks, identity swaps and filter
> consistency (NEES) against chi-square bounds. Every run is deterministic, and the browser (WASM)
> and native builds produce bit-identical results, checked in CI.

---

## 2. One tick, end to end

The engine runs at 10 Hz (`DT = 0.1 s`, [`lib.rs`](../../crates/skein-engine/src/lib.rs#L38)).
Each tick ([`Sim::step`](../../crates/skein-engine/src/sim.rs#L878)):

```
1. operator inputs       scheduled inputs for this tick (M3 makes these rich)
2. truth advances        vehicles drive the road graph; drones fly last tick's commands
3. sensing (engine)      truth -> identity-free detections, per drone
4. delivery              messages sent last tick arrive
5. every drone decides   predict -> fuse reports -> associate detections -> confirm/delete
                         -> start new tracks -> drop stale -> merge duplicates
                         -> (on its 2 Hz phase) send reports
6. intents applied       all at once
7. ground station        the same fusion code on reports only -> the operator picture
8. evaluator (engine)    operator picture vs truth; nothing reads it back
```

Two properties to be able to state:

- **Order independence.** Every drone decides against the same frozen state (step 5), and the
  results apply together (step 6). Processing drones in a different order gives the same world.
- **The evaluator is write-only.** Autonomy can't read the evaluator, so the scoring can't leak
  into the behavior it scores.

---

## 3. Foundations M1a rests on

### 3.1 The information boundary

**Key idea:** decision code can't see truth, and the build system enforces it, not discipline.

- `skein-autonomy` depends only on `skein-model`; truth lives in `skein-engine`.
  [`tools/check_boundary.py`](../../tools/check_boundary.py) walks `cargo metadata` and fails CI if
  autonomy ever depends on the engine.
- A drone decides from a [`LocalView`](../../crates/skein-model/src/view.rs#L60): its own
  navigation state, its inbox, its own detections, the public map and the parameters. Nothing
  else is reachable.
- Detections carry no identity, and each drone's list is sorted by position
  ([`sort_detections`](../../crates/skein-model/src/sensor.rs#L36)), so not even the list order
  says which vehicle produced which detection.

**The subtle leak.** The first version reported each detection's
covariance as σ(true range)². σ(r) = 3 + 0.01·r is public and invertible, so a drone could recover
its exact true range to the vehicle from the covariance: truth crossing the boundary inside a
number that looked harmless. The Codex cross-model review caught it. The fix
([`reported_covariance`](../../crates/skein-engine/src/sensing.rs#L35)) computes the covariance
the way a real sensor would: from the drone's own position and the *measured* point. The test
`reported_covariance_matches_a_public_recomputation_and_differs_from_true_range_sigma` pins it.

The lesson: an information boundary covers every *derived* quantity, not just the obvious fields.

### 3.2 Determinism

**Key idea:** the same seed gives a bit-identical run, natively and in the browser.

Why it matters: replay, exact seek, regression metrics committed and checked in CI, and (M5)
Monte Carlo comparisons of policies on matched worlds.

How it's achieved:

- **Arithmetic.** Only `+ − × ÷ sqrt` on `f64`. IEEE 754 requires these to be correctly rounded,
  so every platform agrees to the bit. Transcendentals (sin, log, …) come from the pure-Rust `libm`
  crate, because platform math libraries differ in the last bit. `mul_add` is banned: a fused
  multiply-add rounds once instead of twice, so it changes results. [`clippy.toml`](../../clippy.toml)
  enforces all of this.
- **No hidden nondeterminism.** No `HashMap`/`HashSet` (Rust randomizes their iteration order per
  process); `BTreeMap` instead. No wall clock, threads or I/O in the simulation.
- **Counter-based randomness.** Every random number is a pure function
  [`draw(seed, stream, entity, tick, index)`](../../crates/skein-model/src/rng.rs#L40): a hash, not
  a sequence. Adding a draw anywhere never shifts any other draw. Sensing keys each
  (drone, vehicle) pair ([`pair_key`](../../crates/skein-engine/src/sensing.rs#L24)), so adding a
  drone doesn't change what the other drones see.
- **Checked.** CI runs every scenario to full length natively and in WASM and compares per-tick
  BLAKE3 state digests (`bash tools/parity/parity.sh`).

---

## 4. Sensor model

| | Default | Code |
|---|---|---|
| Maximum slant range R | 1,500 m | [`SensorParams`](../../crates/skein-model/src/params.rs#L104) |
| Field of regard | at least 10° below horizontal | [`observable`](../../crates/skein-model/src/sensor.rs#L22) |
| Line of sight | terrain ray test to a point 2 m above the ground | same |
| Detection probability | Pd(r) = 0.95 · (1 − (r/R)²) per tick | [`pd`](../../crates/skein-model/src/params.rs#L161) |
| Position noise, per axis | σ(r) = 3 m + 0.01 · r | [`sigma`](../../crates/skein-model/src/params.rs#L170) |
| False alarms | none in M1 | — |

Worth knowing: σ is 8 m at 500 m and 13 m at 1,000 m. Pd falls smoothly to zero at R, so near the
edge of range the tracker gets realistic intermittent detections rather than a hard cutoff.

---

## 5. The Kalman filter

**Key idea:** carry a best guess and how wrong it might be; push both forward in time; when a
measurement arrives, blend it in proportion to the two uncertainties.

State and motion model ([`kf.rs`](../../crates/skein-autonomy/src/track/kf.rs)):

$$
x = \begin{bmatrix} e & n & v_e & v_n \end{bmatrix}^T,
\qquad
F(\Delta t) = \begin{bmatrix} I_2 & \Delta t\, I_2 \\ 0 & I_2 \end{bmatrix}
$$

Process noise: continuous white-noise acceleration with spectral density q per axis, integrated
over Δt ([`process_noise`](../../crates/skein-autonomy/src/track/kf.rs#L56)). Per axis, over
(position, velocity):

$$
Q = q \begin{bmatrix} \Delta t^3/3 & \Delta t^2/2 \\ \Delta t^2/2 & \Delta t \end{bmatrix}
$$

**Predict** ([`predict`](../../crates/skein-autonomy/src/track/kf.rs#L69)):
x ← F x, P ← F P Fᵀ + Q.

**Update** with a position measurement z of covariance R, where H = [I₂ 0]
([`update`](../../crates/skein-autonomy/src/track/kf.rs#L96)):

$$
y = z - Hx, \qquad S = HPH^T + R, \qquad K = PH^T S^{-1}
$$

$$
x^+ = x + Ky, \qquad P^+ = (I - KH)\,P\,(I - KH)^T + K R K^T
$$

Points to be able to defend:

- **Why constant velocity.** It's the simplest model that forecasts a road vehicle. It gets turns,
  stops and U-turns wrong; the process noise absorbs that. IMM is the upgrade (§11).
- **Why continuous-time Q.** Prediction intervals vary (reports arrive with different ages), and
  the continuous model is right for any Δt. The test `two_short_predictions_equal_one_long_one`
  checks that two 0.1 s predictions equal one 0.2 s prediction.
- **Why the Joseph form.** The short form P⁺ = (I − KH)P is exact only for the optimal gain, and
  under rounding it drifts from symmetric positive definite. The Joseph form is a sum of two
  positive semi-definite terms, so it stays valid for any K. The cost is a few extra multiplies on
  a 4 × 4 matrix.
- **Initiation** ([`initiate`](../../crates/skein-autonomy/src/track/kf.rs#L35)). A new track
  starts at the detection with zero velocity and a velocity standard deviation of 15 m/s per axis:
  "I know where it is, not where it's going."
- **Tuning q = 10 m²/s³.** M0 vehicles change velocity instantly at road nodes: right-angle
  turns, stops, U-turns at dead ends. The test
  [`default_tuning_holds_vehicles_through_instant_maneuvers`](../../crates/skein-autonomy/src/track/kf.rs#L311)
  shows q = 10 holds 40 of 40 turns and stops and at least 36 of 40 U-turns at σ = 6 m, while
  q = 2 loses most U-turns. The price of a larger q: wider gates, more ambiguity when vehicles are
  close, and conservative NEES on straight roads (§9).
- **Consistency check.**
  [`the_filter_is_consistent_when_the_truth_follows_its_model`](../../crates/skein-autonomy/src/track/kf.rs#L218)
  simulates truth from the filter's own model over 100 runs and checks that NEES and NIS land
  inside their 95 % chi-square bounds, the textbook test (Bar-Shalom et al., §5.4). If this failed,
  the filter code itself would be wrong.

---

## 6. Gating and association

**Key idea:** first rule out impossible pairings statistically, then choose the best pairing
*jointly*, not each track's favorite.

**The gate.** For a correct pairing, the squared Mahalanobis distance d² = yᵀ S⁻¹ y (the NIS) is
chi-square distributed with 2 degrees of freedom. For 2 degrees of freedom the CDF has a closed
form, F(x) = 1 − e^(−x/2), so the 99.9 % gate is

$$
x = -2 \ln(0.001) = 13.8155
$$

(`TrackingParams::gate`, [`params.rs`](../../crates/skein-model/src/params.rs#L189)). Pairs above
it are forbidden.

**The assignment.** Global nearest neighbour (GNN): among allowed pairs, choose the matching with
the most pairs, then the least total d². That's the Hungarian (Kuhn–Munkres) algorithm
([`assign`](../../crates/skein-autonomy/src/track/assign.rs#L22)), O(n³) for n tracks and n
detections.

Why not greedy: two tracks A and B, two detections 1 and 2, with costs A1 = 1, A2 = 2, B1 = 2,
B2 = 9. Greedy gives A→1, then B→2: total 10. The optimum is A→2, B→1: total 4.
`picks_the_cheaper_global_assignment_over_the_greedy_one` is this case, and a property test checks
the solver against brute force on random matrices.

Implementation details worth knowing:

- **Forbidden pairs cost 10⁶** (a "big-M"). That's only safe if allowed costs are far smaller, so
  parameter validation caps both gates at 100. Non-finite and negative costs are also forbidden;
  an early NaN cost sent the solver into an infinite loop.
- **Two passes: confirmed tracks choose first**, then tentative ones
  ([`ingest_detections`](../../crates/skein-autonomy/src/track/tracker.rs#L387)). The reason: d²
  alone favors uncertain tracks, because a wide S makes everything look close. A newborn track,
  whose covariance is still wide, would steal detections an established track explains. The
  principled fix is the likelihood cost, d² + ln|S|; the two-pass rule is the cheap one.

Where it breaks (measured):

- **Crowding.** Valley Watch has 141 identity swaps, 137 of them while another vehicle was within
  100 m. GNN commits to one hypothesis per tick, and when two vehicles are closer than the noise
  it sometimes commits wrongly. JPDA (weight every feasible pairing) or MHT (defer the decision)
  is the upgrade.
- **Crossings.** A right-angle crossing gave 6 identity changes over 40 vehicle passes; a head-on
  pass gave none.
- **Absorption.** A vehicle first seen within about 16 m of one already tracked is merged into
  that track and never gets its own. The newborn's position covariance equals the detection's,
  and its velocity variance is 225 m²/s², so the full-state merge gate can barely tell the two
  apart (test `a_vehicle_first_seen_close_beside_a_tracked_one_is_absorbed_into_its_track`).

---

## 7. Track lifecycle

([`tracker.rs`](../../crates/skein-autonomy/src/track/tracker.rs))

- **Birth** ([`births`](../../crates/skein-autonomy/src/track/tracker.rs#L458)). Every detection no
  track took starts a tentative track with identity (drone id, local sequence number).
- **Confirmation** ([`lifecycle`](../../crates/skein-autonomy/src/track/tracker.rs#L430)). 2 hits
  within the first 3 *sensing opportunities*. An opportunity is a tick on which the drone
  detected the track, or could have: the predicted position was in its field of regard with line
  of sight on the public map. A vehicle hidden behind a ridge isn't penalized for being unseen. A
  track that can't reach 2 of 3 is deleted. M-of-N confirmation exists to suppress false tracks;
  M1 has no false alarms, but later milestones will.
- **Drop** ([`drop_stale`](../../crates/skein-autonomy/src/track/tracker.rs#L484)). No
  contributing measurement for 15 s at a drone, 30 s at the ground station. The operator gets the
  longer memory; the UI fades those tracks from yellow to amber.
- **Merging duplicates**
  ([`merge_duplicates`](../../crates/skein-autonomy/src/track/tracker.rs#L492)). Two tracks whose
  full 4-state estimates agree within the 95 % chi-square gate for 4 degrees of freedom (9.4877)
  merge by Covariance Intersection, and the lower identity survives. A cheap pre-check
  ([`same_object`](../../crates/skein-autonomy/src/track/tracker.rs#L530)) skips the matrix work:
  the full-state d² is at least the position-only d², which is at least |Δp|² / trace(S_pos). So if
  |Δp|² > gate · trace(S_pos), the pair can't pass.

---

## 8. Decentralized fusion: Covariance Intersection

**Key idea:** when you can't know how much two estimates share, fuse them in a way that's safe for
every possible amount of sharing.

**The problem.** Drone A reports a track. Drone B fuses it and later reports its own track, now
partly built from A's data. A receives it. Kalman-style fusion assumes independent errors,

$$
P^{-1} = A^{-1} + B^{-1},
$$

so A counts its own information a second time. Around a mesh the echoes compound: covariances
shrink with no new information ("rumor propagation"), gates get too tight, tracks get dropped or
swapped, and the operator is shown precision that doesn't exist.

**Covariance Intersection** (Julier and Uhlmann, 1997;
[`covariance_intersection`](../../crates/skein-autonomy/src/track/fusion.rs#L27)):

$$
P^{-1} = \omega A^{-1} + (1-\omega) B^{-1},
\qquad
x = P\left(\omega A^{-1} a + (1-\omega) B^{-1} b\right),
\qquad \omega \in [0, 1]
$$

ω minimizes trace P, found by golden-section search (24 iterations shrink the bracket to
0.618²⁴ ≈ 10⁻⁵, then both endpoints are checked). If one covariance is smaller than the other in
every direction (A − B positive definite), that estimate is returned unchanged.

**Worked example** (`crossing_ellipses_fuse_tighter_than_either`,
[`fusion.rs`](../../crates/skein-autonomy/src/track/fusion.rs#L128)). A knows east well and B
knows north well: position covariances A = diag(1, 100) and B = diag(100, 1). Covariance
Intersection picks ω = 0.5 and gives diag(1.98, 1.98). The independent formula would give
diag(0.99, 0.99): half the variance, and twice too confident if the errors were fully
correlated. Covariance Intersection's result is tighter than either input but never claims more
than it can guarantee.

**Why it's safe, in two steps.** Let the true errors have covariances A and B and an unknown
cross-covariance C, so the joint covariance Σ = [[A, C], [Cᵀ, B]] is positive semi-definite. The
gains are W_a = ω P A⁻¹ and W_b = (1 − ω) P B⁻¹; they sum to P P⁻¹ = I, so the fused estimate is
unbiased. Its true error covariance is W Σ Wᵀ with W = [W_a W_b].

1. Σ ≤ diag(A/ω, B/(1 − ω)) for every valid C. The difference is
   [[(1 − ω)A/ω, −C], [−Cᵀ, ωB/(1 − ω)]], which equals D Σ D with D = diag(α I, −I/α) and
   α² = (1 − ω)/ω: a congruence of a positive semi-definite matrix, so positive semi-definite.
2. So W Σ Wᵀ ≤ W diag(A/ω, B/(1 − ω)) Wᵀ = ω P A⁻¹ P + (1 − ω) P B⁻¹ P = P P⁻¹ P = P.

The fused covariance never under-reports the true error, whatever C is.
[`ci_is_consistent_for_any_cross_correlation`](../../crates/skein-autonomy/src/track/fusion.rs#L158)
checks exactly this numerically for correlations from −1 to 1.

**The cost.** When the estimates really are independent, Covariance Intersection throws information away (1.98 against
0.99 above). Channel filters track the shared information exactly, but only on tree-shaped
networks, and a mesh has loops. Less conservative variants exist (inverse covariance intersection,
for example). Skein keeps Covariance Intersection because the M2 mesh is arbitrary and can split apart.

**What gets sent** ([`reports`](../../crates/skein-autonomy/src/track/tracker.rs#L193)). Every
0.5 s, phased by drone id so the load spreads across ticks, a drone broadcasts only its confirmed
tracks that its *own* detections updated since its last round. A drone doesn't re-broadcast what
it only heard, which limits echoes; Covariance Intersection handles the correlation that remains.

**What happens on receipt**
([`ingest_reports`](../../crates/skein-autonomy/src/track/tracker.rs#L236)). Malformed reports
(non-finite values, a covariance that isn't positive definite) are dropped. Each report is
predicted forward to the receiver's tick. Then, per source: match by identity first, then by gated
GNN on position; a leftover report starts a confirmed track under the reporter's identity.
Identities converge by a fixed rule: when two tracks fuse or merge, the lower
(origin drone, sequence) identity wins. No negotiation messages are needed. Because min is
commutative, associative and idempotent, message order and duplicates don't change the outcome.

**The ground station** ([`step_station`](../../crates/skein-autonomy/src/track/tracker.rs#L180))
runs the same predict, fuse, drop and merge, with no detections of its own. Its tracks are the
operator picture. The web app draws each as its 2σ ellipse
([`ellipse.ts`](../../web/src/scene/ellipse.ts#L17), a closed-form 2 × 2 eigen-decomposition).

**Honest limit.** The identity-first match has no distance gate, though the spec asks for one. One
identity can name different vehicles at different nodes, and identity-first fusion can then blend
two vehicles into one estimate. Resolving cross-node identity collisions is M1b work.

---

## 9. Measuring honestly: the evaluator

**Key idea:** grade the operator picture against truth with code autonomy can't read, and report
the statistics that expose an overconfident filter.

([`evaluator.rs`](../../crates/skein-engine/src/evaluator.rs))

**Custody.** Each tick, vehicles are assigned to operator tracks with the same Hungarian solver.
A pair is allowed when the vehicle's true position is within Mahalanobis distance 3 of the track
(d² ≤ 9, [`CUSTODY_GATE`](../../crates/skein-engine/src/evaluator.rs#L56)). Custody fraction is
held vehicle-ticks over all vehicle-ticks. A *break* is held on one tick and not the next. An
*identity change* is being held by a different identity than last time; a *swap* is an identity
change to an identity that last held a different vehicle.

Know the weakness, because it's an M1b decision: the gate scales with the track's own covariance,
so an old coasting track with a huge ellipse can "hold" a vehicle hundreds of metres away. As
defined, custody rewards being vague. M1b will cap age or precision before the custody threshold
is fixed.

**NEES** (normalized estimation error squared):

$$
\text{NEES} = (\hat{x} - x)^T P^{-1} (\hat{x} - x)
$$

It needs truth, so only the evaluator computes it. If the filter's P is honest, NEES is chi-square
with 4 degrees of freedom, mean 4. The mean of N independent samples is χ²₄ₙ / N, and its bounds
come from the Wilson–Hilferty approximation
([`mean_bounds_95`](../../crates/skein-model/src/stats.rs#L16)). Samples are 5 s apart so they're
roughly independent.

- **Above the upper bound: overconfident.** P claims more precision than the errors show. This is
  the dangerous side: gates too tight, lost tracks, and an operator trusting a false ellipse. The
  straight-road test gates it.
- **Below the lower bound: conservative.** Honest but wasteful. Reported, not gated.

NIS applies the same idea to the innovation (2 degrees of freedom) and needs no truth, so drones
compute it online.

**Reading the results** (straight road, 10 seeds):

- Steady NEES is 1.902 against bounds of 3.833–4.170: conservative. q is sized for instant
  maneuvers, so on a steady road P is larger than the errors. That's an acceptable trade, because
  the dangerous side is the other one.
- Maneuvering NEES is 6.421: overconfident during turns. That's the case for IMM (interacting
  multiple models): a bank of motion models, such as constant velocity, coordinated turn and
  stopped, with a Markov switch between them.

**The caveat you must volunteer.** NEES is sampled only while the vehicle is held, meaning inside
the 3σ custody gate. That cuts off exactly the large-error samples, so the reported NEES is biased
low; the share cut off is at most 1 − custody fraction. Saying this before a reviewer finds it
is worth more than a better number.

Two 2-D facts that trip people up:

- A "3σ gate" in 2-D (d² ≤ 9) contains 1 − e^(−4.5) = 98.9 % of the probability, not the 99.7 %
  of 1-D.
- The drawn 2σ ellipse contains the vehicle 1 − e^(−2) = 86.5 % of the time for an honest filter,
  not 95 %.

---

## 10. Numbers to know

Valley Watch: Valley of Fire, NV, about 10 × 10 km; 50 drones, 12 vehicles; seed 1
([`docs/metrics/`](../metrics/), [release note](../releases/m1a.md)).

| What | Value |
|---|---|
| Tick | 10 Hz (0.1 s) |
| Sensor | R = 1,500 m; Pd = 0.95 · (1 − (r/R)²); σ = 3 m + 0.01 · r |
| Process noise q | 10 m²/s³ |
| Association gate | 13.8155 (chi-square, 2 degrees of freedom, 99.9 %) |
| Merge gate | 9.4877 (chi-square, 4 degrees of freedom, 95 %) |
| Custody gate | d² ≤ 9 (98.9 % in 2-D) |
| Confirmation | 2 of 3 sensing opportunities |
| Drop | 15 s at a drone, 30 s at the ground station |
| Reports | 2 Hz per drone, own-refreshed confirmed tracks only |
| Valley Watch custody fraction | 0.8207 |
| Valley Watch breaks / identity changes / swaps | 303 / 174 / 141 (137 crowded) |
| Valley Watch mean position error / mean track age | 6.31 m / 0.42 s |
| Valley Watch message load | 2.95 messages, 384 bytes per drone-second |
| Straight road steady NEES (10 seeds) | 1.902, bounds 3.833–4.170 |
| Straight road maneuvering NEES | 6.421 |
| Crossings (20 seeds × 2 vehicles) | head-on 0, right angle 6 identity changes |
| Engine tick, WASM, Valley Watch | 0.48 ms (budget 3 ms) |
| Native tick at 200 / 500 drones | 3.3 ms / 11.5 ms |

---

## 11. Where it breaks and what comes next

| Limit | Evidence | Fix | When |
|---|---|---|---|
| Identity swaps where vehicles are close | 137 of 141 swaps within 100 m | JPDA or MHT | spec §6.10 trigger |
| Overconfident while maneuvering | maneuvering NEES 6.4 | IMM | spec §6.10 trigger |
| Report fusion matches identity without a gate | final-review probe | gated identity matching, collision handling | M1b |
| Custody rewards a vague track | the definition itself | age or precision cap | M1b decision |
| Every drone that sees a vehicle reports it | load scales as reporters × receivers | custody allocation (CBBA) | M1b |
| No search, so some vehicles are never found | Valley Watch vehicle 7: custody 0 | coverage-map search | M1b |
| A newborn within ~16 m is absorbed | tracking test | JPDA or MHT | spec §6.10 trigger |
| Seeking ahead of simulated time is slow | 4.2 s for 6,520 ticks | look-ahead snapshots | M1c |

---

## 12. Questions to be able to answer

Answer aloud first, then expand.

<details><summary><b>1. Walk me through what happens between a drone seeing a vehicle and the operator seeing a track.</b></summary>

The engine tests range, depression angle and terrain line of sight, draws detection and noise, and
hands the drone a position with covariance and no identity. The drone predicts its tracks, fuses
any received reports, gates and assigns its detections (Hungarian), updates matched tracks
(Kalman), starts tentative tracks for leftovers, confirms 2-of-3, and on its 2 Hz phase broadcasts
confirmed tracks it refreshed itself. The ground station predicts each report forward, associates
it and fuses it with Covariance Intersection. The result is the operator picture, drawn as 2σ
ellipses. See §2.
</details>

<details><summary><b>2. Why a constant-velocity model for road vehicles? What does it get wrong?</b></summary>

It's the simplest model that forecasts motion, and roads are mostly straight. It gets turns, stops
and U-turns wrong; process noise q absorbs them, at the cost of wider gates and conservative
straight-road NEES. Maneuvering NEES of 6.4 shows the residual overconfidence. The upgrade is IMM:
constant velocity, coordinated turn and stopped models mixed by a Markov chain.
</details>

<details><summary><b>3. How did you choose the process noise, and what happens if it's too small or too large?</b></summary>

From the truth model's worst case: instant turns, stops and U-turns at the tightest noise
(σ = 6 m). A test shows q = 10 holds nearly all of them and q = 2 loses most U-turns. Too small:
the filter is overconfident, detections fall outside the gate, tracks break. Too large: gates
widen, neighbours become ambiguous (more swaps), and estimates get noisier and conservative.
</details>

<details><summary><b>4. Why the Joseph form?</b></summary>

(I − KH)P(I − KH)ᵀ + KRKᵀ is a sum of positive semi-definite terms, so it stays symmetric positive
semi-definite under rounding and for any gain. The short form (I − KH)P is exact only for the
optimal K and can lose definiteness numerically. The code also symmetrizes after every update.
</details>

<details><summary><b>5. Where does 13.8155 come from, and why 99.9 % rather than 95 %?</b></summary>

d² of a correct pairing is chi-square with 2 degrees of freedom, whose CDF is 1 − e^(−x/2);
solving for 0.999 gives −2 ln 0.001 = 13.8155. A 95 % gate would reject 1 in 20 correct
detections, which matters most during maneuvers, exactly when you need them. The cost of a wider
gate is more candidate pairs in clutter; M1 has no false alarms.
</details>

<details><summary><b>6. Why the Hungarian algorithm rather than greedy nearest neighbour? What's still wrong with it?</b></summary>

Greedy can pick a locally cheap pair that forces a very expensive one elsewhere (A1 = 1, A2 = 2,
B1 = 2, B2 = 9: greedy total 10, optimum 4). The Hungarian algorithm finds the jointly optimal
matching in O(n³). What's still wrong: GNN commits to one hypothesis per tick, so when vehicles are
closer than the noise it can commit wrongly. That's where 137 of 141 swaps happen. JPDA or MHT
fixes it.
</details>

<details><summary><b>7. What's wrong with using d² alone as the association cost?</b></summary>

It ignores how big S is. A vague track (large S) gets a small d² to almost anything, so it attracts
detections. The likelihood-based cost adds ln|S| to penalize vagueness. Skein's cheaper
mitigation: confirmed tracks choose first, so a newborn's wide gate can't steal a detection an
established track explains.
</details>

<details><summary><b>8. Two drones track the same vehicle. How do you fuse their estimates, and why not the Kalman formula?</b></summary>

The Kalman formula P⁻¹ = A⁻¹ + B⁻¹ assumes independent errors. In a mesh, estimates share
history (echoes of the same reports), so it double-counts and becomes overconfident. Covariance
Intersection, P⁻¹ = ωA⁻¹ + (1 − ω)B⁻¹, is consistent for any unknown correlation; ω minimizes
trace P.
</details>

<details><summary><b>9. Prove that Covariance Intersection can't be overconfident.</b></summary>

For any valid cross-covariance C, the joint covariance Σ ≤ diag(A/ω, B/(1 − ω)); the difference is
a congruence of Σ, so it's positive semi-definite. With W = [ωPA⁻¹, (1 − ω)PB⁻¹], the true error
covariance W Σ Wᵀ ≤ ωPA⁻¹P + (1 − ω)PB⁻¹P = P. See §8.
</details>

<details><summary><b>10. What does Covariance Intersection cost you, and what are the alternatives?</b></summary>

Conservatism: with truly independent inputs it discards information (1.98 against 0.99 in the
worked example). Channel filters are exact but need a tree network. Inverse covariance
intersection is less conservative. Explicitly tracking common information needs bookkeeping a
partitioning mesh can't keep reliably.
</details>

<details><summary><b>11. How do track identities stay consistent across 50 drones with no coordinator?</b></summary>

Each identity is (origin drone, local sequence), and when two tracks fuse or merge the lower one
wins. min is commutative, associative and idempotent, so every node converges to the same identity
regardless of message order or duplicates. The known gap: identity-first matching without a gate
lets one identity name different vehicles at different nodes (M1b).
</details>

<details><summary><b>12. What's the difference between NEES and NIS? Why can't a drone compute NEES?</b></summary>

NEES normalizes the *state* error by P and needs the true state. NIS normalizes the *innovation*
(measurement minus prediction) by S and needs only the measurement. A drone has no truth, so it
monitors NIS online; the evaluator, which has truth, computes NEES.
</details>

<details><summary><b>13. Your steady NEES is 1.9 against bounds of 3.83–4.17. Is that good or bad?</b></summary>

It's conservative: the covariance is larger than the errors. The cause is q sized for instant
maneuvers, which a vehicle on a straight road doesn't make. It's the safe direction, so the test gates
only the upper bound. Add the caveat: NEES is sampled only while held, which biases it low.
</details>

<details><summary><b>14. Your maneuvering NEES is 6.4. What would you do?</b></summary>

That's overconfidence during turns and stops: the constant-velocity model's covariance is too small
right after a maneuver. Upgrade to IMM (constant velocity, coordinated turn, stopped), keep the
current filter as the comparison, and gate the maneuvering NEES upper bound once IMM is in.
</details>

<details><summary><b>15. How do you know a drone never uses truth? Tell me about a leak you found.</b></summary>

Crates: autonomy depends only on the model crate, checked in CI; decisions receive only a
`LocalView`. Detections have no identity and are sorted by position. The leak: detection covariance
was σ(true range)², and σ is public and invertible, so autonomy could have recovered the true
range. Found in cross-model review; now computed from measured geometry and pinned by a test.
</details>

<details><summary><b>16. Why does determinism matter here, and how did you get bit-identical native and WASM runs?</b></summary>

Replay, exact seek, committed regression metrics, and fair Monte Carlo comparisons all need it.
Only correctly rounded IEEE operations (+ − × ÷ sqrt), `libm` for transcendentals, no fused
multiply-add, ordered collections only, no clocks or threads, and counter-based randomness. CI
compares per-tick BLAKE3 digests of native and WASM runs.
</details>

<details><summary><b>17. How would you compare two autonomy policies fairly?</b></summary>

Matched worlds. Counter-based randomness means vehicle spawns, routes and speeds depend only on
(seed, stream, entity, tick), not on anything the drones do, so both policies face the same
traffic. Then Monte Carlo over many seeds with confidence intervals (M5), including a baseline
that's allowed to win.
</details>

<details><summary><b>18. What does a custody fraction of 0.82 mean, and what's wrong with the metric?</b></summary>

Averaged over vehicles, the fraction of ticks some operator track had the vehicle's true position
within Mahalanobis distance 3 and was assigned to it. The flaw: the gate scales with the track's
own covariance, so a stale, vague track can "hold" a vehicle far away. An age or precision cap is
the M1b decision. Also, one vehicle is never detected at all, because there's no search yet.
</details>

<details><summary><b>19. Why do identity swaps cluster where vehicles are close, and how would you fix it?</b></summary>

When two vehicles are within a few σ, both detections fall inside both gates, and GNN must pick one
pairing each tick. Noise sometimes picks wrong, and the Kalman update then locks the error in. M0
vehicles also have no following model and can overlap on shared roads. The fix is JPDA (soft,
probability-weighted updates) or MHT (keep several hypotheses and decide later).
</details>

<details><summary><b>20. A report arrives 0.1 s old. What do you do with it? What about relayed copies?</b></summary>

Predict it forward by its age (the continuous-time Q makes any interval correct), then associate
and fuse it. Relayed copies are an M2 issue: preserve the original send time through relays,
de-duplicate to the freshest copy, and drop reports that echo back to their source. A relayed
duplicate already can't create a second track with the same identity.
</details>

<details><summary><b>21. Why 2-of-3 confirmation, counted over sensing opportunities rather than ticks?</b></summary>

M-of-N suppresses false tracks from one-off detections. Counting opportunities means a tick counts
only if the drone could have seen the track (field of regard and line of sight on the public
map), so a vehicle hidden by a ridge isn't deleted for being hidden.
</details>

<details><summary><b>22. How does message load scale, and what reduces it?</b></summary>

In M1a every drone that sees a vehicle reports it to everyone, so load grows with reporters times
receivers (Valley Watch: 2.95 messages, 384 bytes per drone-second). M1b's custody allocation
assigns one or two custodians per track. M2's mesh adds real bandwidth limits, which makes this
matter.
</details>

<details><summary><b>23. What's the weakest part of M1a?</b></summary>

Association under crowding (GNN swaps) and the custody definition. Both are measured, both are
named in the release note, and both have a planned fix: JPDA/MHT on the spec's trigger, and the
custody cap in M1b.
</details>

---

## 13. Try it

```bash
# The filter's own consistency and tuning tests
cargo test -p skein-autonomy the_filter_is_consistent -- --nocapture
cargo test -p skein-autonomy default_tuning_holds -- --nocapture

# Straight-road NEES against its bounds (prints both sides)
cargo test -p skein-engine --test straight_road -- --nocapture

# Crossings and the close-vehicle absorption probe
cargo test -p skein-autonomy --test crossing -- --nocapture
cargo test -p skein-autonomy --test tracking -- --nocapture
```

**Make a filter overconfident on purpose.** In
[`the_filter_is_consistent_when_the_truth_follows_its_model`](../../crates/skein-autonomy/src/track/kf.rs#L218),
pass `update` a measurement covariance of `linalg::diag([0.25 * sigma * sigma; 2])` while the
simulated noise stays σ. The filter now believes the sensor is twice as precise as it is. Run the
test and watch NEES fail above its upper bound (`NEES 10.157… outside [3.776…, 4.229…]`): the
error variance is about 10.16 / 4 ≈ 2.5 times what the filter believes. Undo with
`git checkout -- crates/skein-autonomy/src/track/kf.rs`.

**Do the Covariance Intersection example by hand.** A = diag(1, 100), B = diag(100, 1), ω = 0.5. Compute P from
P⁻¹ = 0.5 A⁻¹ + 0.5 B⁻¹, then compare with (A⁻¹ + B⁻¹)⁻¹. Explain which is right when the errors
are fully correlated, and which when they are independent.

---

## 14. Further reading

- Y. Bar-Shalom, X. R. Li, T. Kirubarajan, *Estimation with Applications to Tracking and
  Navigation*, Wiley, 2001. The Kalman filter, white-noise acceleration models, consistency tests
  (§5.4) and IMM.
- S. Blackman, R. Popoli, *Design and Analysis of Modern Tracking Systems*, Artech House, 1999.
  Gating, GNN, JPDA, MHT and track management.
- S. J. Julier, J. K. Uhlmann, "A non-divergent estimation algorithm in the presence of unknown
  correlations," American Control Conference, 1997. Covariance Intersection.
- H. W. Kuhn, "The Hungarian method for the assignment problem," *Naval Research Logistics
  Quarterly*, 1955.
- E. B. Wilson, M. M. Hilferty, "The distribution of chi-square," *PNAS*, 1931.

## Since this note

`docs/metrics/valley-watch-m0.json` is seed 1 of this note's Valley Watch, which the file names
Valley Watch (M0), on the code as it stands. It was last what this note quotes at `d54c3b6`, on
2026-09-24. The next commit to change it, which flies the drones as small multirotors (`c5ea260`),
moved every figure below, and later ones moved some again: the custody rule and the time a track is
first held (`0c9b790`), how position error is taken (`0238ae1`), message headers and the station's
heartbeat (M2a), the intent version in a heartbeat (M2c). v0.3.2 moved none of them: it added its
own counts to the file and moved the final digest. The table covers the Valley Watch rows of "Numbers to know" and the places in the text
that repeat them. The note's other numbers come from tests, commands and the M1a release note, and
were not read again here.

| The note says | Where | The file says now | File | Last held at |
|---|---|---|---|---|
| Valley Watch custody fraction 0.8207 | §10 | 0.7832 | `docs/metrics/valley-watch-m0.json`, `evaluation.custody_fraction` | `d54c3b6` |
| Breaks / identity changes / swaps 303 / 174 / 141 (137 crowded); "141 identity swaps, 137 of them" with another vehicle within 100 m | §10; §6, "Crowding"; §11's table; §12 | 312 / 161 / 107 (106 crowded) | The same file, `evaluation.breaks`, `id_changes`, `swaps` and `crowded_swaps` | `d54c3b6` |
| Mean position error / mean track age 6.31 m / 0.42 s | §10 | 6.36 m / 0.43 s | The same file, `evaluation.position_error_m.mean` and `track_age_s.mean` | `d54c3b6` |
| Message load 2.95 messages, 384 bytes per drone-second | §10; §12 | 2.98 messages, 412 bytes per drone-second, the drones' own. The ground station has sent a heartbeat since M2a, one message and 69 bytes a second, which the file counts apart | The same file, `load.drone_mean` and `load.station` | `d54c3b6` |
