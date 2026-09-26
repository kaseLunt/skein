# Straight-road maneuvering NEES: 6.421 at M1a, 8.740 at M1b. Where the change comes from

This is the execution-time measurement behind the [M1b release note](m1b.md)'s maneuvering-NEES
entry. It is reproducible from the checkout by the patches and commands in its reproduction
section (section 5).

Date: 2026-09-25. Environment: rustc 1.93.0 (254b59607 2026-01-19), cargo 1.93.0 (083ac5135
2025-12-15), `test` profile (debug), Windows 11 Home 10.0.26200.9445 x86_64, Git Bash (MSYS
MINGW64 3.6.5), Python 3.13.7.

Scope: measurement only. Nothing in the checkout was edited or built; every build ran in scratch
copies under a scratch directory, `<scratch>`, with
one shared `CARGO_TARGET_DIR`. Section 5 has everything needed to reproduce each number from the
repository: the instrumentation patches, the exact commands, the analysis scripts in full,
checksums of the raw data, and a map from each figure to the script output that produced it.

## Method note (a pitfall that affects any repeat of this)
`git archive | tar -x` stamps every file with the commit time. Cargo's fingerprint for a path
crate doesn't depend on its absolute path, so with a shared target dir the second and later copies
looked fresh. Cargo reused the first commit's test binary, and every commit printed M1a's numbers.
The runner now `touch`es each copy's `crates/` before `cargo test`. Every run below shows
`Compiling skein-model/skein-autonomy/skein-engine` from its own scratch path.

## 1. Printed lines per commit (unmodified test, seeds 1–10)
`cargo test -p skein-engine --test straight_road -- --nocapture`

| commit | what it is | steady NEES (samples) | steady position NEES | maneuvering NEES (samples) | custody line (seed 1) |
|---|---|---|---|---|---|
| 6ce08d9 | M1a merge | 1.902 (1085) | 1.399 | 6.421 (68) | 0.997, breaks 4 |
| c5ea260 | Task 1: multirotor flight, 120 m floor | 1.966 (1105) | 1.463 | **8.817 (76)** | 0.990, breaks 5 |
| 366be89 | Task 2: identity gate, fail-closed merges | 1.966 (1105) | 1.463 | 8.817 (76) | 0.990, breaks 5 |
| 3d08aeb | Task 2: private report-born identity | 1.966 (1105) | 1.463 | 8.817 (76) | 0.990, breaks 5 |
| 316b174 | mission areas, custody params | 1.966 (1105) | 1.463 | 8.817 (76) | 0.990, breaks 5 |
| 0c9b790 | custody rule = MaxAge 5 s | 1.969 (1102) | 1.466 | **8.740 (73)** | 0.975, breaks 6 |
| 5df682d | autonomy fix | 1.969 (1102) | 1.466 | 8.740 (73) | 0.975, breaks 6 |
| 077b353 | custody brains in the tick loop | 1.969 (1102) | 1.466 | 8.740 (73) | 0.975, breaks 6 |
| 88544ff | Ridge Handoff world | 1.969 (1102) | 1.466 | 8.740 (73) | 0.975, breaks 6 |
| 93d4218 | M1b head | 1.969 (1102) | 1.466 | 8.740 (73) | 0.975, breaks 6 |

Steady bounds: 3.833–4.170 at M1a; 3.835–4.168 for 1105 samples; 3.835–4.169 for 1102 samples.
Steady position bounds: 1.883–2.121 at M1a; 1.884–2.120 after. The steady test passed at every commit.

Two steps: **c5ea260 (Task 1)** takes 6.421 (68) to 8.817 (76), and **0c9b790** takes it to
8.740 (73). Task 2 (366be89, 3d08aeb) printed byte-identical lines on straight road. Nothing after
0c9b790 moves any figure. `testworld::straight_road_bundle()` (which the test uses) and
`scenarios/straight-road.json` both set `policy: Patrol`, so the custody brain never runs here. The
patrol brain commands `agl = search_agl = 250 m`.

## 2. What was measured beyond the printed lines
Instrumented scratch copies of 6ce08d9, c5ea260 and 93d4218 add prints only. No logic changed; the
per-seed evaluations match the unmodified test exactly. The added prints were:
- every NEES sample: tick, ticks since the vehicle's last velocity change, full and position NEES,
  error vector, P diagonal, true velocity, age of the track's newest measurement;
- every sample tick *without* custody: the nearest operator track's NEES and age;
- every tick: the vehicle's true position and velocity, each drone's slant range to the vehicle,
  whether it detected it, AGL, position and velocity.

Runs: seeds 1–100 kept every print. Seeds 101–500 used the same binary, but the per-tick geometry
lines (`G `) were filtered out of the saved output. Seeds 1–500 is not a separate run: the scripts
pool the two outputs. The 101–500 run took 140–150 s per commit in debug. The 10-seed test
statistic is reproduced exactly at each commit.

Checks of the setup:
- The vehicle truth (position and velocity every tick, seeds 1–100) is byte-identical across the
  three commits (same md5). Vehicle randomness is keyed to (seed, vehicle, leg). NEES sample ticks
  and the steady/maneuvering classification are therefore identical too. Only the drones, and so
  the tracks and custody, differ.
- The filter didn't change. `track/kf.rs`, `assign.rs` and `linalg.rs` have no diff from 6ce08d9 to
  93d4218. Tracking params only gained `identity_gate`.
- Sensor noise draws are keyed to (seed, drone–vehicle pair, tick), so the same random numbers are
  scaled by different ranges.

### 2a. Geometry: the flight change did not put the vehicle at longer range
| | 6ce08d9 | c5ea260 / 93d4218 |
|---|---|---|
| drone AGL (all ticks, seeds 1–100) | 250.0 m | 250.0 m (the 120 m floor never binds under patrol) |
| drone speed | 17.9 m/s | 14.6 m/s |
| drone speed relative to the vehicle | 21.6 m/s | 19.5 m/s |
| mean detection slant range, seeds 1–100 | 651 m (σ 9.52 m) | 652 m (σ 9.52 m) |
| ticks with ≥ 1 detection, seeds 1–100 | 77.2 % | 78.5 % |
| same, maneuvering ticks only, seeds 1–100 | 48.9 %, range 731 m | 47.8 %, range 755 m |
| mean detection slant range, **seeds 1–10** | 680 m (σ 9.80 m) | 640 m (σ 9.40 m) |
| ticks with ≥ 1 detection, **seeds 1–10** | 78.9 % | 87.5 % |
| same, maneuvering ticks only, **seeds 1–10** | 47.7 % | 58.6 % |

Over 100 seeds the sensing geometry is unchanged. On the test's 10 seeds the slower drones happened
to be *closer* and saw the vehicle more often around its maneuvers. That's the opposite of "longer
range, larger σ".

### 2b. Where maneuvering NEES comes from (seeds 1–100)
The vehicle reverses **instantaneously** at each dead end of the 3.6 km road: `vehicles::step`
flips `forward` at full speed. The true velocity steps by 2v, about 35–40 m/s, in one tick, which
a constant-velocity filter cannot follow.

| samples by the vehicle's last event | 6ce08d9 | c5ea260 | 93d4218 |
|---|---|---|---|
| ≤ 2 s after a U-turn | n=50, mean 54.5, **53 % of the NEES sum** | n=53, mean 57.1, 55 % | n=30, mean 79.0, 61 % |
| 2–5 s after a U-turn | n=117, mean 8.1 | n=109, mean 8.3 | n=78, mean 5.2 |
| ≤ 5 s into a dwell stop | n=21, mean 7.4 | n=21, mean 6.5 | n=11, mean 7.9 |
| speed ramps and other | n=513, mean 2.6 | n=526, mean 2.7 | n=466, mean 2.2 |
| all maneuvering | 7.39 (701) | 7.76 (709) | 6.64 (585) |

Decomposition of the maneuvering mean: the position part is 1.8–2.0 (about the 2-dof expectation).
The velocity-given-position part is 4.7–5.9 (expectation about 2). On steady road the two parts
are 1.36–1.39 and 0.49–0.50. The overconfidence is in velocity, right after U-turns.

Within 2 s of a U-turn, NEES depends on how fresh the track is. The velocity error is the same
about 2v either way; a fresh track has a tight velocity covariance and scores it harder:

| newest measurement age | NEES (6ce08d9 / c5ea260) | velocity σ | abs. velocity error |
|---|---|---|---|
| ≤ 1 s | 84.5 / 87.5 | about 5.0 m/s | 32–36 m/s |
| 1–5 s | 56.5 / 59.1 | about 7 m/s | 37–38 m/s |
| > 5 s | 26.5 / 28.4 | 13–14 m/s | 38 m/s |

### 2c. The 10-seed jump at c5ea260, sample by sample
The sample ticks are paired: same seed, same tick, same truth. The maneuvering samples with NEES
above 20 at either commit are all U-turn instants:

| seed, tick | 6ce08d9 | c5ea260 | U-turn |
|---|---|---|---|
| 3, 5650 | **not held**: nearest track's position NEES 19.8 > 9, full 126.9 | held, **92.4** (age 0.9 s, σv 5.5) | 0.4 s ago |
| 7, 4450 | **not held**: nearest track's position NEES 9.8 > 9, full 104.9 | held, **82.5** (age 0.3 s, σv 4.8) | 0.5 s ago |
| 4, 2900 | held, 29.1 (age 10.2 s, σv 11.3) | held, 64.3 (age 1.2 s, σv 6.0) | 0.6 s ago |
| 7, 2650 | held, 67.5 (age 2.5 s, σv 7.3) | held, 91.9 (age 0.2 s, σv 4.4) | 0.5 s ago |
| 3, 3850 | held, 40.4 | held, 49.8 | 0.6 s ago |
| 8, 3600 | held, 66.6 (age 0.3 s) | held, 48.7 (age 1.8 s) | 0.7 s ago |
| 10, 5400 | held, 21.2 | not held | 3.6 s ago |

Sum of maneuvering NEES: 436.6 over 68 becomes 670.1 over 76. The two U-turn samples that newly
passed the 3σ custody gate (seed 3 tick 5650, seed 7 tick 4450) add 174.98 (92.43721 + 82.54174;
the first version of this record said 174.9, a truncation slip in hand arithmetic). **Without them, Task 1
would print 6.691**, so these two samples carry 2.1 of the 2.4 rise. Over all 64 samples held at
both commits, the mean moved 6.23 → 7.01, from a few large paired changes (+35, +24, −18, +15,
−12); the median paired change is 0.00. At M1a two samples (67.5, 66.6) carried the 10-seed mean in
the same way: without them it would be 4.58.

The mechanism: slower flight moved the drones, so on these seeds a drone was near the dead end at
the moment of a U-turn more often. A fresher track at a U-turn has a smaller covariance. It is more
likely to pass the 3σ custody gate and to be sampled, and it scores the same about 2v velocity
error with a much larger NEES. Better coverage at the turn raises the printed maneuvering NEES.

### 2d. Is the change real? 500 seeds
| | 6ce08d9 | c5ea260 | 93d4218 |
|---|---|---|---|
| maneuvering NEES, seeds 1–10 (the test) | 6.421 (68) | 8.817 (76) | 8.740 (73) |
| i.i.d. SE of that 10-seed mean | 1.51 | 2.22 | 2.31 |
| seed-bootstrap 95 % CI, seeds 1–10 | 4.56–8.65 | 4.52–14.21 | 4.26–14.39 |
| seeds 1–100 | 7.39 (701) | 7.76 (709) | 6.64 (585) |
| seeds 101–500 (fresh) | 7.78 (2969), CI 6.98–8.60 | 7.93 (2881), CI 7.08–8.82 | 6.66 (2391), CI 5.66–7.69 |
| seeds 1–500 | **7.71 (3670)**, CI 7.03–8.44 | **7.90 (3590)**, CI 7.18–8.68 | **6.65 (2976)**, CI 5.81–7.58 |
| steady NEES, seeds 1–500 | 1.863 | 1.871 | 1.898 |

Seed-clustered bootstrap 95 % CIs for the differences:
- c5ea260 − 6ce08d9: seeds 1–10 [−0.62, +6.17]; seeds 101–500 **[−0.43, +0.74]**; seeds 1–500
  [−0.32, +0.71]. Not significant.
- 93d4218 − c5ea260: seeds 101–500 **[−1.55, −1.02]**. A significant *decrease*, from 0c9b790.
- 93d4218 − 6ce08d9: seeds 101–500 [−1.82, −0.45].

The spread of the test statistic, from 50 disjoint 10-seed blocks (seeds 1–500):
- M1a: blocks range 3.52–12.90 (10th–90th percentile 4.56–11.41). 6.421 sits at rank 14/50.
- Task 1: 4.16–16.67 (5.47–10.56). 8.817 sits at rank 38/50.
- Head: 2.54–16.66 (3.60–10.49). 8.740 sits at rank 41/50.

For comparison, the pure chi-square(4) SE for 68 samples is sqrt(8/68) ≈ 0.34. The observed i.i.d.
SE is 1.5–2.3, 4–7 times larger, because about 7 % of maneuvering samples (those within 2 s of a
U-turn) average 55–80.

### 2e. 0c9b790: a conditioning change, not a filter change
0c9b790 made the evaluator's custody rule "3σ gate and a measurement at most 5 s old". It changes
only which samples are admitted:
- Over seeds 1–100, 432 samples held at c5ea260 are dropped at 93d4218, and every one has a newest
  measurement older than 5 s (minimum 5.1 s).
- The 585 maneuvering samples held at both commits have byte-identical NEES (0 of 585 differ). So
  366be89/3d08aeb/077b353 change no estimate on straight road.
- It removes the stale, wide-covariance samples. Those include the moderate U-turn samples (stale
  tracks score 27–28 at a U-turn) and most stale ramp samples. It keeps the fresh, tight ones.
  Within 2 s of a U-turn the mean rises to 79.0, but the overall expectation falls by about 1.3
  (7.93 → 6.66 on seeds 101–500). On the test's 10 seeds it removed only 3 samples (−0.08).

## 3. Verdict
- **(c) Small-sample noise: the main explanation of 6.421 → 8.740.** The 10-seed statistic has a
  10–90 % range of roughly 4.5–11.4 at a fixed commit. Over 400 fresh seeds, Task 1's flight change
  moved the expected maneuvering NEES by +0.15 (95 % CI −0.43 to +0.74). Two U-turn samples that
  newly entered custody on seeds 3 and 7 account for 2.1 of the 2.4 rise. M1a's 6.421 was on the
  low side of its own distribution (rank 14/50) and the head's 8.740 is on the high side of its
  (rank 41/50).
- **(b) A change in what gets sampled: real, and it is how the noise enters.** NEES is sampled only
  while the vehicle is held. At a U-turn a fresher track is both more likely to be held and scores
  higher. The flight change reshuffled which U-turn instants were covered on seeds 1–10 (that is
  the jump), without changing coverage on average (maneuvering-tick detection 48.9 % vs 47.8 %
  over 100 seeds). Separately, 0c9b790's 5 s custody rule is a systematic conditioning change. It
  *lowers* the expected maneuvering NEES from about 7.9 to about 6.65 and cuts the maneuvering
  samples by about 17 %. On seeds 1–10 it happens to barely register.
- **(a) A real consistency problem during maneuvers, but not a change.** At every commit the filter
  is overconfident while the vehicle maneuvers. The expectation is 7.7–7.9 under the M1a custody
  rule and 6.65 under M1b's, against 4 for a consistent filter, with the 95 % CIs well above 4. The
  excess is in velocity (velocity-given-position part 4.7–5.9 vs about 2). It is concentrated in
  the 1–2 s after the vehicle's instantaneous U-turn at a dead end: a 2v velocity step that a
  constant-velocity filter with road-vehicle process noise cannot follow. That is the pre-existing
  IMM case of spec §6.10. The filter code and parameters didn't change in M1b, and the M1a vs Task
  1 difference is not significant.

Other hypotheses checked and rejected:
- The 120 m operating floor never binds on straight road: patrol commands 250 m, and mean AGL is
  250.0 at every commit.
- Detections are not at longer range: 651 vs 652 m over 100 seeds, and 680 → 640 m (closer) on the
  test's seeds.
- The Task 2 fusion changes print byte-identical lines and change no held-sample estimate in 100
  seeds.

## 4. Suggested honest-limits text
Straight-road maneuvering NEES printed 8.740 over 73 samples at M1b, up from M1a's 6.421 over 68.
The rise is mostly small-sample noise, not a change in the filter. The printed figure first moved
at the multirotor flight change (6.421 → 8.817). The fusion commits printed identical lines, and
the 5 s custody rule moved it to 8.740. Over 400 other seeds (101–500) the flight change shifted
the mean by +0.15 (95 % CI −0.43 to +0.74), and the 5 s custody rule lowered it by about 1.3,
from 7.93 to 6.66. The expected value at M1b is 6.65 over 500 seeds (95 % CI 5.8–7.6), against
7.7 at M1a. The 10-seed statistic is heavy-tailed: about 7 % of maneuvering samples fall within
2 s of the vehicle's instantaneous U-turn at a road end and average 55–80. So one 10-seed block
ranges from about 4.5 to 11.4 (10th–90th percentile). On the test's seeds, two U-turn samples that
the new flight paths brought into custody account for 2.1 of the 2.4 rise. The overconfidence
itself is real and unchanged since M1a. It is in velocity during those U-turns, which a
constant-velocity filter cannot follow: the IMM case (spec §6.10).

It rests on: per-commit runs of the unmodified test, and instrumented scratch copies (prints only)
over seeds 1–500 at 6ce08d9, c5ea260 and 93d4218, with seed-clustered bootstrap CIs. Section 5
reproduces all of it.

## 5. Reproduction

Every number above can be regenerated from the repository with what follows. Nothing here needs
the real checkout to be modified: all work happens in a scratch directory.

### 5.1 Environment
- Date: 2026-09-25.
- rustc 1.93.0 (254b59607 2026-01-19) and cargo 1.93.0 (083ac5135 2025-12-15). The toolchain comes
  from the repository's `rust-toolchain.toml` (channel 1.93.0). Builds use the `test` profile
  (unoptimized + debuginfo), as `cargo test` does by default.
- Windows 11 Home 10.0.26200.9445, x86_64. Commands ran in Git Bash (MSYS MINGW64 3.6.5).
- Python 3.13.7 (standard library only).

### 5.2 Layout
Two variables are used below: `R` is the skein checkout and `W` is an empty scratch directory
outside it. The analysis scripts read fixed file names, so keep this layout:

| path | content |
|---|---|
| `$W/<commit>/` | `git archive <commit>` output, unmodified (section 1 runs) |
| `$W/<commit>i/` | `git archive <commit>` output with the instrumentation patch (section 2 runs) |
| `$W/out-<commit>.txt` | output of the unmodified test |
| `$W/diag-<commit>i.txt` | instrumented output, seeds 1–100, every print |
| `$W/diag2-<commit>i.txt` | instrumented output, seeds 101–500, `G ` lines removed |
| `$W/inst-<commit>.patch` | the patches in 5.4 |
| `$W/analyze.py`, `$W/analyze2.py`, `$W/check3.py` | the scripts in 5.6 |

Commits are the short ids used throughout: 6ce08d9, c5ea260, 366be89, 3d08aeb, 316b174, 0c9b790,
5df682d, 077b353, 88544ff, 93d4218.

### 5.3 Section 1: the unmodified test at every commit
`git archive` stamps files with the commit time. With a shared `CARGO_TARGET_DIR`, cargo then
reuses the previous commit's binary, because a path crate's fingerprint does not include its
absolute path. The `touch` is therefore required. Check that each `out-<commit>.txt` shows
`Compiling skein-engine v0.1.0 (<that commit's own path>)`.

The runner script, `$W/run.sh`, as run, with the scratch directory's absolute path replaced by
`<scratch>` (`S` is `$W`):

```bash
#!/bin/bash
# usage: run.sh <commit> [extra test args]
# git archive stamps files with the commit time, so touch the crates to force cargo to rebuild
# the workspace crates in the shared target dir.
S=<scratch>
c=$1; shift
export CARGO_TARGET_DIR=$S/target
find $S/$c/crates -type f -exec touch {} +
cd $S/$c && cargo test -p skein-engine --test straight_road "$@" -- --nocapture > $S/out-$c.txt 2>&1
echo "exit $?" >> $S/out-$c.txt
```

The commands, as run:

```bash
S=$W
for c in 6ce08d9 c5ea260 366be89 3d08aeb 316b174 0c9b790 5df682d 077b353 88544ff 93d4218; do
  mkdir -p $S/$c; git -C $R archive $c | tar -x -C $S/$c
done
for c in 6ce08d9 c5ea260 366be89 3d08aeb 316b174 0c9b790 5df682d 077b353 88544ff 93d4218; do
  $S/run.sh $c
  echo "== $c"; grep -E "Compiling skein|NEES|custody|exit|panicked" $S/out-$c.txt
done
```

The printed `steady NEES`, `steady position NEES`, `maneuvering NEES` and `custody` lines are the
section 1 table.

### 5.4 Instrumentation (section 2 data)
The instrumentation only adds prints plus one new test file. No existing statement changes. The
seed range is not edited in `straight_road.rs`: a new test, `tests/nees_diag.rs`, runs the same
simulation (`Sim::new(Arc::new(straight_road_bundle()), seed)`, stepped for `duration_ticks()`)
over `SEED_LO..=SEED_HI`, taken from the environment (default 1..=10).

Printed line formats:
- `SEED <seed>`: starts a seed's block.
- `NS <tick> <ticks since last velocity change> <full NEES> <position NEES> <err e> <err n>
  <err ve> <err vn> <P00> <P11> <P22> <P33> <true ve> <true vn> <age of newest measurement,
  ticks>`: one line per NEES sample. These are the samples the evaluator accumulates, steady and
  maneuvering alike. The analysis classes a sample as maneuvering when field 2 is below
  `STEADY_TICKS` = 100.
- `NU <tick> <ticks since last velocity change> <operator tracks> <full NEES> <position NEES> <age
  ticks>`: one line per NEES sample tick at which the vehicle is *not* held. It describes the
  operator track nearest by position NEES, or prints `nan nan 0` when there is no track.
- `G <tick> <vehicle e> <vehicle n> <vehicle ve> <vehicle vn>`, then for each of the 3 drones
  `<slant range to the vehicle's target point> <detected 0/1> <AGL> <e> <n> <ve> <vn>`: one line
  per tick, printed after sensing (tick step 3).
- `EVAL <seed> <steady samples> <steady mean> <steady position mean> <maneuvering samples>
  <maneuvering mean> <custody fraction>`: the seed's `evaluation()`.

**6ce08d9 and c5ea260**: this patch is byte-identical for both commits, `inst-6ce08d9.patch` =
`inst-c5ea260.patch`:

```diff
--- a/crates/skein-engine/src/evaluator.rs
+++ b/crates/skein-engine/src/evaluator.rs
@@ -157,6 +157,29 @@
                 rec.first_detection_tick = Some(tick);
             }
             let Some(t) = pairs[v].map(|k| &picture[k]) else {
+                if tick.is_multiple_of(NEES_PERIOD_TICKS) {
+                    let mut best: Option<(f64, f64, u64)> = None;
+                    for tr in picture {
+                        let e = [
+                            tr.est.x[0] - now.pos.e,
+                            tr.est.x[1] - now.pos.n,
+                            tr.est.x[2] - now.vel.e,
+                            tr.est.x[3] - now.vel.n,
+                        ];
+                        if let (Some(full), Some(pos)) = (
+                            linalg::mahalanobis2(&e, &tr.est.p),
+                            linalg::mahalanobis2(&[e[0], e[1]], &tr.est.pos_cov()),
+                        ) {
+                            if best.is_none_or(|b| pos < b.1) {
+                                best = Some((full, pos, tick.saturating_sub(tr.meas_tick)));
+                            }
+                        }
+                    }
+                    match best {
+                        Some((f, p, age)) => println!("NU {tick} {} {} {f:.5} {p:.5} {age}", tick - rec.steady_since, picture.len()),
+                        None => println!("NU {tick} {} {} nan nan 0", tick - rec.steady_since, picture.len()),
+                    }
+                }
                 if rec.holder.take().is_some() {
                     rec.breaks += 1;
                 }
@@ -189,6 +212,12 @@
                     linalg::mahalanobis2(&e, &t.est.p),
                     linalg::mahalanobis2(&[e[0], e[1]], &t.est.pos_cov()),
                 ) {
+                    println!(
+                        "NS {tick} {} {full:.5} {pos:.5} {:.4} {:.4} {:.4} {:.4} {:.5} {:.5} {:.5} {:.5} {:.4} {:.4} {}",
+                        tick - rec.steady_since, e[0], e[1], e[2], e[3],
+                        t.est.p[0][0], t.est.p[1][1], t.est.p[2][2], t.est.p[3][3],
+                        now.vel.e, now.vel.n, tick.saturating_sub(t.meas_tick)
+                    );
                     let acc = if tick - rec.steady_since >= STEADY_TICKS {
                         &mut self.nees_steady
                     } else {
--- a/crates/skein-engine/src/sim.rs
+++ b/crates/skein-engine/src/sim.rs
@@ -343,6 +343,22 @@
             &mut self.detected,
         );
 
+        if st.vehicles.len() == 1 {
+            let vg = self.vehicle_ground[0];
+            let vp = vg.with_up(terrain.height_at(vg) + skein_model::sensor::TARGET_HEIGHT_M);
+            let vv = vehicles::velocity(&st.vehicles[0], roads);
+            let mut line = format!("G {t} {:.2} {:.2} {:.3} {:.3}", vg.e, vg.n, vv.e, vv.n);
+            for (i, d) in st.drones.iter().enumerate() {
+                let r = (d.kin.pos - vp).norm();
+                let det = u8::from(!self.observations[i].is_empty());
+                line.push_str(&format!(
+                    " {:.2} {} {:.2} {:.2} {:.2} {:.3} {:.3}",
+                    r, det, d.kin.pos.u - terrain.height_at(d.kin.pos.horiz()),
+                    d.kin.pos.e, d.kin.pos.n, d.kin.vel.e, d.kin.vel.n
+                ));
+            }
+            println!("{line}");
+        }
         // 4. Deliver messages sent during the previous tick.
         st.metrics.messages_delivered += st.channel.deliver(t, &mut self.inboxes);
 
--- /dev/null
+++ b/crates/skein-engine/tests/nees_diag.rs
@@ -0,0 +1,26 @@
+use skein_engine::sim::Sim;
+use skein_engine::testworld::straight_road_bundle;
+use std::sync::Arc;
+
+#[test]
+fn diag() {
+    let lo: u64 = std::env::var("SEED_LO").ok().and_then(|s| s.parse().ok()).unwrap_or(1);
+    let hi: u64 = std::env::var("SEED_HI").ok().and_then(|s| s.parse().ok()).unwrap_or(10);
+    for seed in lo..=hi {
+        println!("SEED {seed}");
+        let mut sim = Sim::new(Arc::new(straight_road_bundle()), seed);
+        for _ in 0..sim.duration_ticks() {
+            sim.step();
+        }
+        let e = sim.evaluation();
+        println!(
+            "EVAL {seed} {} {} {} {} {} {}",
+            e.nees_steady.samples,
+            e.nees_steady.mean.unwrap_or(f64::NAN),
+            e.nees_steady.mean_position.unwrap_or(f64::NAN),
+            e.nees_maneuvering.samples,
+            e.nees_maneuvering.mean.unwrap_or(f64::NAN),
+            e.custody_fraction
+        );
+    }
+}
```

**93d4218** (`inst-93d4218.patch`): the same code at different line numbers:

```diff
--- a/crates/skein-engine/src/evaluator.rs
+++ b/crates/skein-engine/src/evaluator.rs
@@ -244,6 +244,29 @@
                 rec.first_detection_tick = Some(tick);
             }
             let Some(t) = pairs[v].map(|k| &picture[k]) else {
+                if tick.is_multiple_of(NEES_PERIOD_TICKS) {
+                    let mut best: Option<(f64, f64, u64)> = None;
+                    for tr in picture {
+                        let e = [
+                            tr.est.x[0] - now.pos.e,
+                            tr.est.x[1] - now.pos.n,
+                            tr.est.x[2] - now.vel.e,
+                            tr.est.x[3] - now.vel.n,
+                        ];
+                        if let (Some(full), Some(pos)) = (
+                            linalg::mahalanobis2(&e, &tr.est.p),
+                            linalg::mahalanobis2(&[e[0], e[1]], &tr.est.pos_cov()),
+                        ) {
+                            if best.is_none_or(|b| pos < b.1) {
+                                best = Some((full, pos, tick.saturating_sub(tr.meas_tick)));
+                            }
+                        }
+                    }
+                    match best {
+                        Some((f, p, age)) => println!("NU {tick} {} {} {f:.5} {p:.5} {age}", tick - rec.steady_since, picture.len()),
+                        None => println!("NU {tick} {} {} nan nan 0", tick - rec.steady_since, picture.len()),
+                    }
+                }
                 if rec.holder.take().is_some() {
                     rec.breaks += 1;
                 }
@@ -276,6 +299,12 @@
                     linalg::mahalanobis2(&e, &t.est.p),
                     linalg::mahalanobis2(&[e[0], e[1]], &t.est.pos_cov()),
                 ) {
+                    println!(
+                        "NS {tick} {} {full:.5} {pos:.5} {:.4} {:.4} {:.4} {:.4} {:.5} {:.5} {:.5} {:.5} {:.4} {:.4} {}",
+                        tick - rec.steady_since, e[0], e[1], e[2], e[3],
+                        t.est.p[0][0], t.est.p[1][1], t.est.p[2][2], t.est.p[3][3],
+                        now.vel.e, now.vel.n, tick.saturating_sub(t.meas_tick)
+                    );
                     let acc = if tick - rec.steady_since >= STEADY_TICKS {
                         &mut self.nees_steady
                     } else {
--- a/crates/skein-engine/src/sim.rs
+++ b/crates/skein-engine/src/sim.rs
@@ -370,6 +370,22 @@
             &mut self.detected,
         );
 
+        if st.vehicles.len() == 1 {
+            let vg = self.vehicle_ground[0];
+            let vp = vg.with_up(terrain.height_at(vg) + skein_model::sensor::TARGET_HEIGHT_M);
+            let vv = vehicles::velocity(&st.vehicles[0], roads);
+            let mut line = format!("G {t} {:.2} {:.2} {:.3} {:.3}", vg.e, vg.n, vv.e, vv.n);
+            for (i, d) in st.drones.iter().enumerate() {
+                let r = (d.kin.pos - vp).norm();
+                let det = u8::from(!self.observations[i].is_empty());
+                line.push_str(&format!(
+                    " {:.2} {} {:.2} {:.2} {:.2} {:.3} {:.3}",
+                    r, det, d.kin.pos.u - terrain.height_at(d.kin.pos.horiz()),
+                    d.kin.pos.e, d.kin.pos.n, d.kin.vel.e, d.kin.vel.n
+                ));
+            }
+            println!("{line}");
+        }
         // 4. Deliver messages sent during the previous tick.
         st.metrics.messages_delivered += st.channel.deliver(t, &mut self.inboxes);
 
--- /dev/null
+++ b/crates/skein-engine/tests/nees_diag.rs
@@ -0,0 +1,26 @@
+use skein_engine::sim::Sim;
+use skein_engine::testworld::straight_road_bundle;
+use std::sync::Arc;
+
+#[test]
+fn diag() {
+    let lo: u64 = std::env::var("SEED_LO").ok().and_then(|s| s.parse().ok()).unwrap_or(1);
+    let hi: u64 = std::env::var("SEED_HI").ok().and_then(|s| s.parse().ok()).unwrap_or(10);
+    for seed in lo..=hi {
+        println!("SEED {seed}");
+        let mut sim = Sim::new(Arc::new(straight_road_bundle()), seed);
+        for _ in 0..sim.duration_ticks() {
+            sim.step();
+        }
+        let e = sim.evaluation();
+        println!(
+            "EVAL {seed} {} {} {} {} {} {}",
+            e.nees_steady.samples,
+            e.nees_steady.mean.unwrap_or(f64::NAN),
+            e.nees_steady.mean_position.unwrap_or(f64::NAN),
+            e.nees_maneuvering.samples,
+            e.nees_maneuvering.mean.unwrap_or(f64::NAN),
+            e.custody_fraction
+        );
+    }
+}
```

How the patches relate to what ran: the instrumented copies that produced the data were made by
a Python string-replacement script that inserted exactly this code. That script wrote CRLF line
endings on Windows, which do not affect compilation. The patches above are that script's effect,
checked in two ways:
- Each patch was applied with `git apply` to a fresh `git archive <commit>` extraction. The
  result was compared with the instrumented copy that produced the data using `diff -r
  --strip-trailing-cr`: there were no differences in the whole tree, for all three commits.
- Seeds 1–10 were rerun from the freshly patched copies. The `SEED/G/NS/NU/EVAL` lines were
  byte-identical to the first ten seeds of the original `diag-<commit>i.txt` (md5 in 5.7).

Seeds 11–500 were not rerun from the patched copies. For those seeds, the source-tree equality
above is the evidence.

### 5.5 Instrumented runs
The three instrumented copies share one `CARGO_TARGET_DIR`. Run them one after another, with the
`touch` before each build:

```bash
export CARGO_TARGET_DIR=$W/target-i
for c in 6ce08d9 c5ea260 93d4218; do
  mkdir -p $W/${c}i && git -C $R archive $c | tar -x -C $W/${c}i
  (cd $W/${c}i && git apply $W/inst-$c.patch)
done

# Seeds 1-100, every print (600,000 G lines per commit). Seeds 1-10 and 1-30 in the analysis
# are subsets of this run.
for c in 6ce08d9 c5ea260 93d4218; do
  find $W/${c}i/crates -type f -exec touch {} +
  (cd $W/${c}i && SEED_LO=1 SEED_HI=100 cargo test -p skein-engine --test nees_diag -- --nocapture > $W/diag-${c}i.txt 2>&1)
done

# Seeds 101-500, with the per-tick geometry lines dropped to keep the files small.
for c in 6ce08d9 c5ea260 93d4218; do
  find $W/${c}i/crates -type f -exec touch {} +
  (cd $W/${c}i && SEED_LO=101 SEED_HI=500 cargo test -p skein-engine --test nees_diag -- --nocapture 2>&1 | grep -v '^G ' > $W/diag2-${c}i.txt)
done
```

Seeds 1–500 is not a separate run: `analyze2.py` pools `diag-*` (seeds 1–100) and `diag2-*`
(seeds 101–500). The seeds 1–10 check from 5.4 is the same first loop with `SEED_HI=10`, run on
the fresh patched copies.

The only differences from the original session are cosmetic. There, the `<commit>i` copies were
`cp -r` duplicates of the section 1 extractions, instrumented by the script. The seeds 1–100
loop ran for 6ce08d9i, c5ea260i and 93d4218i with `CARGO_TARGET_DIR=$W/target-i`. The seeds
101–500 loop ran as one background command, identical to the one above.

### 5.6 Analysis
```bash
cd $W
python analyze.py              # writes analysis.txt; reads diag-<commit>i.txt
python analyze2.py             # writes analysis2.txt; reads diag-* and diag2-*
python check3.py > check3.txt
```

**Seed-clustered bootstrap** (functions `seed_bootstrap_mean` and `seed_bootstrap_diff` in
`analyze.py`):
- The unit of resampling is the seed. For a set of k seeds, draw k seeds with replacement using
  `random.Random(...).choice`.
- For each draw, recompute the sample-weighted maneuvering mean: the sum of NEES over the drawn
  seeds' maneuvering samples divided by their count. That matches how the test pools seeds.
- 4000 resamples. The CI is the `int(0.025·n)`-th and `int(0.975·n)`-th element of the sorted
  resample means.
- Single-commit CIs use `random.Random(777)`. Difference CIs use `random.Random(12345)`, with
  both commits evaluated on the same drawn seeds (paired by seed) and the difference taken per
  resample.
- A fresh generator is built on every call, so a CI doesn't depend on call order.

The i.i.d. SE printed beside them is the population standard deviation of the samples divided by
√n.

`analyze.py`, in full:

```python
"""Parse diag-<commit>i.txt and attribute the maneuvering-NEES change."""
import math, random, sys, pathlib, statistics as st

S = pathlib.Path(__file__).parent
COMMITS = ["6ce08d9", "c5ea260", "93d4218"]
STEADY_TICKS = 100
SIG0, SIGR, RMAX = 3.0, 0.01, 1500.0


def load(c):
    seeds = {}
    cur = None
    for line in open(S / f"diag-{c}i.txt", encoding="utf-8", errors="replace"):
        p = line.split()
        if not p:
            continue
        k = p[0]
        if k == "SEED":
            cur = int(p[1])
            seeds[cur] = {"G": [], "NS": {}, "NU": {}, "EVAL": None}
        elif k == "G":
            seeds[cur]["G"].append(p[1:])
        elif k == "NS":
            t = int(p[1])
            seeds[cur]["NS"][t] = dict(
                since=int(p[2]), full=float(p[3]), pos=float(p[4]),
                e=[float(x) for x in p[5:9]], pd=[float(x) for x in p[9:13]],
                ve=float(p[13]), vn=float(p[14]), age=int(p[15]))
        elif k == "NU":
            t = int(p[1])
            seeds[cur]["NU"][t] = dict(since=int(p[2]), ntracks=int(p[3]),
                                       full=float(p[4]), pos=float(p[5]), age=int(p[6]))
        elif k == "EVAL":
            seeds[cur]["EVAL"] = p[1:]
    return seeds


def maneuvering(ns):
    return ns["since"] < STEADY_TICKS


def agg(data, seeds):
    n = sp = spos = 0.0
    m = []
    for s in seeds:
        for t, x in data[s]["NS"].items():
            if maneuvering(x):
                m.append(x["full"])
            else:
                n += 1; sp += x["full"]; spos += x["pos"]
    return int(n), sp / n, spos / n, m


def describe(vals):
    vals = sorted(vals)
    n = len(vals)
    mean = sum(vals) / n
    sd = st.pstdev(vals)
    trim = vals[: n - max(1, n // 20)]  # drop top 5 %
    return dict(n=n, mean=mean, se=sd / math.sqrt(n), median=vals[n // 2],
                gt9=sum(v > 9.488 for v in vals) / n, max=vals[-1],
                top3=vals[-3:], mean_wo_top5pct=sum(trim) / len(trim),
                mean_wo_top1=sum(vals[:-1]) / (n - 1))


def seed_bootstrap_diff(a, b, seeds, reps=4000):
    """Seed-clustered bootstrap of mean(maneuvering NEES, b) - mean(..., a)."""
    rng = random.Random(12345)
    per = {}
    for s in seeds:
        va = [x["full"] for x in a[s]["NS"].values() if maneuvering(x)]
        vb = [x["full"] for x in b[s]["NS"].values() if maneuvering(x)]
        per[s] = (sum(va), len(va), sum(vb), len(vb))
    diffs = []
    for _ in range(reps):
        pick = [rng.choice(seeds) for _ in seeds]
        sa = sum(per[s][0] for s in pick); na = sum(per[s][1] for s in pick)
        sb = sum(per[s][2] for s in pick); nb = sum(per[s][3] for s in pick)
        if na and nb:
            diffs.append(sb / nb - sa / na)
    diffs.sort()
    return diffs[int(0.025 * len(diffs))], diffs[int(0.975 * len(diffs))]


def seed_bootstrap_mean(a, seeds, reps=4000):
    rng = random.Random(777)
    per = {}
    for s in seeds:
        va = [x["full"] for x in a[s]["NS"].values() if maneuvering(x)]
        per[s] = (sum(va), len(va))
    out = []
    for _ in range(reps):
        pick = [rng.choice(seeds) for _ in seeds]
        n = sum(per[s][1] for s in pick)
        if n:
            out.append(sum(per[s][0] for s in pick) / n)
    out.sort()
    return out[int(0.025 * len(out))], out[int(0.975 * len(out))]


def geometry(data, seeds, which="all"):
    """Detections: mean slant range and sigma; drone speed; closing speed; agl."""
    rs, n_ticks, n_any, n_det_pairs, spd, rel, agl, nearest = [], 0, 0, 0, [], [], [], []
    for s in seeds:
        g = data[s]["G"]
        # maneuver mask from truth velocity, as the evaluator computes it
        prev = None; since = 0
        for row in g:
            t = int(row[0]); ve, vn = float(row[3]), float(row[4])
            if prev is None or math.hypot(ve - prev[0], vn - prev[1]) > 0.05:
                since = t
            prev = (ve, vn)
            man = (t - since) < STEADY_TICKS
            if which == "man" and not man:
                continue
            if which == "steady" and man:
                continue
            n_ticks += 1
            any_det = False
            dmin = 1e9
            for i in range(3):
                base = 5 + 7 * i
                r = float(row[base]); det = row[base + 1] == "1"; a = float(row[base + 2])
                dve, dvn = float(row[base + 5]), float(row[base + 6])
                spd.append(math.hypot(dve, dvn)); agl.append(a)
                rel.append(math.hypot(dve - ve, dvn - vn))
                dmin = min(dmin, r)
                if det:
                    any_det = True; n_det_pairs += 1; rs.append(r)
            nearest.append(dmin)
            n_any += any_det
    mr = sum(rs) / len(rs)
    msig = sum(SIG0 + SIGR * r for r in rs) / len(rs)
    return dict(ticks=n_ticks, frac_any_det=n_any / n_ticks, det_per_tick=n_det_pairs / n_ticks,
                mean_det_range=mr, mean_det_sigma=msig,
                mean_det_inv_var=sum(1 / (SIG0 + SIGR * r) ** 2 for r in rs) / n_ticks,
                mean_nearest_range=sum(nearest) / len(nearest),
                drone_speed=sum(spd) / len(spd), rel_speed=sum(rel) / len(rel),
                agl=sum(agl) / len(agl))


def main():
    data = {c: load(c) for c in COMMITS}
    out = []
    P = out.append
    for rng_name, seeds in [("1-10", list(range(1, 11))), ("1-30", list(range(1, 31))),
                            ("1-100", list(range(1, 101))), ("11-100", list(range(11, 101)))]:
        P(f"\n## seeds {rng_name}")
        for c in COMMITS:
            n, sm, spm, m = agg(data[c], seeds)
            d = describe(m)
            lo, hi = seed_bootstrap_mean(data[c], seeds)
            P(f"{c}: steady {sm:.3f} ({n}), pos {spm:.3f}, maneuvering {d['mean']:.3f} ({d['n']}) "
              f"SE(iid) {d['se']:.2f} seed-bootstrap95 [{lo:.2f}, {hi:.2f}] median {d['median']:.2f} "
              f"P(>9.49) {d['gt9']:.3f} max {d['max']:.1f} top3 {[round(v,1) for v in d['top3']]} "
              f"mean-without-max {d['mean_wo_top1']:.2f} mean-without-top5% {d['mean_wo_top5pct']:.2f}")
        for a, b in [("6ce08d9", "c5ea260"), ("c5ea260", "93d4218"), ("6ce08d9", "93d4218")]:
            lo, hi = seed_bootstrap_diff(data[a], data[b], seeds)
            P(f"  diff {b}-{a}: seed-bootstrap 95% [{lo:.2f}, {hi:.2f}]")

    # Paired analysis on 10 seeds and 100 seeds
    for rng_name, seeds in [("1-10", list(range(1, 11))), ("1-100", list(range(1, 101)))]:
        for a, b in [("6ce08d9", "c5ea260"), ("c5ea260", "93d4218")]:
            P(f"\n## paired maneuvering sample ticks {a} -> {b}, seeds {rng_name}")
            cats = {"both": ([], []), "only_old": ([], []), "only_new": ([], []), "neither": ([], [])}
            for s in seeds:
                A, B = data[a][s], data[b][s]
                ticks = set(A["NS"]) | set(A["NU"]) | set(B["NS"]) | set(B["NU"])
                for t in ticks:
                    xa = A["NS"].get(t); xb = B["NS"].get(t)
                    man_a = (xa or A["NU"].get(t))["since"] < STEADY_TICKS
                    if not man_a:
                        continue
                    if xa and xb:
                        cats["both"][0].append(xa["full"]); cats["both"][1].append(xb["full"])
                    elif xa:
                        cats["only_old"][0].append(xa["full"])
                        nu = B["NU"].get(t)
                        cats["only_old"][1].append(nu["full"] if nu else float("nan"))
                    elif xb:
                        nu = A["NU"].get(t)
                        cats["only_new"][0].append(nu["full"] if nu else float("nan"))
                        cats["only_new"][1].append(xb["full"])
                    else:
                        cats["neither"][0].append(0); cats["neither"][1].append(0)
            for k, (va, vb) in cats.items():
                def m(v):
                    v = [x for x in v if not math.isnan(x)]
                    return f"{sum(v)/len(v):.2f}" if v else "-"
                P(f"  {k}: n={len(va)} mean NEES {a}={m(va)} {b}={m(vb)}")
            ba, bb = cats["both"]
            if ba:
                diffs = sorted((y - x for x, y in zip(ba, bb)), key=abs, reverse=True)
                P(f"  both-held: largest paired changes {[round(d,1) for d in diffs[:6]]}; "
                  f"median paired change {sorted(y - x for x, y in zip(ba, bb))[len(ba)//2]:.2f}")
                wins = sum(y > x for x, y in zip(ba, bb))
                P(f"  both-held: {wins}/{len(ba)} samples higher at {b}")

    # Where does the mean come from: contributions of the largest samples (10 seeds)
    for c in COMMITS:
        rows = []
        for s in range(1, 11):
            for t, x in data[c][s]["NS"].items():
                if maneuvering(x):
                    rows.append((x["full"], s, t, x["pos"], x["since"], x["age"],
                                 math.sqrt(x["pd"][0]), math.sqrt(x["pd"][2]),
                                 math.hypot(x["e"][0], x["e"][1]), math.hypot(x["e"][2], x["e"][3]),
                                 math.hypot(x["ve"], x["vn"])))
        rows.sort(reverse=True)
        tot = sum(r[0] for r in rows)
        P(f"\n## {c}: largest maneuvering samples, seeds 1-10 (sum {tot:.1f} over {len(rows)})")
        P("  full  seed tick  posNEES since_steady(ticks) meas_age  sd_e  sd_ve  |pos err| |vel err| true_speed")
        for r in rows[:8]:
            P("  " + " ".join(f"{v:.2f}" if isinstance(v, float) else str(v) for v in r))

    # Velocity vs position share on maneuvering samples
    for rng_name, seeds in [("1-10", list(range(1, 11))), ("1-100", list(range(1, 101)))]:
        P(f"\n## decomposition of maneuvering NEES (seeds {rng_name}): pos part and velocity-given-pos part")
        for c in COMMITS:
            full = pos = n = 0.0
            sfull = spos = sn = 0.0
            for s in seeds:
                for x in data[c][s]["NS"].values():
                    if maneuvering(x):
                        full += x["full"]; pos += x["pos"]; n += 1
                    else:
                        sfull += x["full"]; spos += x["pos"]; sn += 1
            P(f"  {c}: maneuvering pos {pos/n:.2f} vel|pos {(full-pos)/n:.2f} (n={int(n)}); "
              f"steady pos {spos/sn:.2f} vel|pos {(sfull-spos)/sn:.2f}")

    # Unheld sample ticks
    for rng_name, seeds in [("1-10", list(range(1, 11))), ("1-100", list(range(1, 101)))]:
        P(f"\n## sample ticks without custody (seeds {rng_name})")
        for c in COMMITS:
            nu_m = [x for s in seeds for x in data[c][s]["NU"].values() if x["since"] < STEADY_TICKS]
            nu_s = [x for s in seeds for x in data[c][s]["NU"].values() if x["since"] >= STEADY_TICKS]
            ns_m = sum(1 for s in seeds for x in data[c][s]["NS"].values() if maneuvering(x))
            P(f"  {c}: maneuvering held {ns_m}, not held {len(nu_m)} "
              f"(no track {sum(1 for x in nu_m if math.isnan(x['full']))}); steady not held {len(nu_s)}")

    # Geometry
    for rng_name, seeds in [("1-10", list(range(1, 11))), ("1-100", list(range(1, 101)))]:
        for which in ["all", "man"]:
            P(f"\n## geometry, seeds {rng_name}, ticks={which}")
            for c in COMMITS:
                g = geometry(data[c], seeds, which)
                P("  " + c + ": " + ", ".join(f"{k} {v:.3f}" if isinstance(v, float) else f"{k} {v}" for k, v in g.items()))

    text = "\n".join(out)
    print(text)
    (S / "analysis.txt").write_text(text, encoding="utf-8")


main()
```

`analyze2.py`, in full (it execs the part of `analyze.py` before `def main():` to reuse its
functions):

```python
"""Part 2: maneuver types, top-contributor pairing on seeds 1-10, seeds 101-500 replication."""
import math, random, pathlib, sys
sys.argv = [sys.argv[0]]
S = pathlib.Path(__file__).parent
exec(compile(open(S / "analyze.py", encoding="utf-8").read().split("\ndef main():")[0], "a", "exec"))

COMMITS = ["6ce08d9", "c5ea260", "93d4218"]
out = []
P = out.append
data = {c: load(c) for c in COMMITS}

# 1. Classify each maneuvering sample by what the vehicle last did (from truth velocity in G rows).
def events(seed_data):
    """Per tick: (ticks since the last velocity jump > 1 m/s in one tick, kind of that jump)."""
    last_t, kind, prev = None, None, None
    res = {}
    for row in seed_data["G"]:
        t = int(row[0]); v = (float(row[3]), float(row[4]))
        if prev is not None:
            dv = math.hypot(v[0] - prev[0], v[1] - prev[1])
            if dv > 1.0:
                last_t = t
                if math.hypot(*v) < 1e-6:
                    kind = "stop"
                elif prev[0] * v[0] + prev[1] * v[1] < 0:
                    kind = "reversal"
                else:
                    kind = "jump"
        prev = v
        res[t] = (None if last_t is None else t - last_t, kind)
    return res

P("## maneuvering NEES by what the vehicle last did (seeds 1-100)")
P("bins: 'reversal <=Ns' = sample within N s after an instantaneous U-turn at the road's dead end;")
P("'ramp/other' = accelerating after a U-turn or a dwell, or other maneuvering samples")
for c in COMMITS:
    bins = {}
    for s in range(1, 101):
        ev = events(data[c][s])
        for t, x in data[c][s]["NS"].items():
            if x["since"] >= STEADY_TICKS:
                continue
            ago, kind = ev.get(t, (None, None))
            if kind == "reversal" and ago is not None and ago <= 20:
                b = "reversal <=2s"
            elif kind == "reversal" and ago is not None and ago <= 50:
                b = "reversal 2-5s"
            elif kind == "stop" and ago is not None and ago <= 50:
                b = "stopped (dwell) <=5s"
            else:
                b = "ramp/other"
            bins.setdefault(b, []).append(x["full"])
    tot = sum(len(v) for v in bins.values())
    allsum = sum(sum(v) for v in bins.values())
    P(f"  {c}: " + "; ".join(
        f"{b}: n={len(v)} mean {sum(v)/len(v):.1f} share of sum {sum(v)/allsum:.0%}"
        for b, v in sorted(bins.items())) + f"; total n={tot} mean {allsum/tot:.2f}")

# 1b. Within 2 s after a U-turn: NEES against the age of the track's newest measurement.
P("\n## samples within 2 s after a U-turn (seeds 1-100): NEES by age of the newest contributing measurement")
for c in COMMITS:
    bins = {}
    for s in range(1, 101):
        ev = events(data[c][s])
        for t, x in data[c][s]["NS"].items():
            ago, kind = ev.get(t, (None, None))
            if x["since"] < STEADY_TICKS and kind == "reversal" and ago is not None and ago <= 20:
                a = x["age"] / 10
                b = "age <=1 s" if a <= 1 else ("age 1-5 s" if a <= 5 else "age >5 s")
                bins.setdefault(b, []).append((x["full"], math.sqrt(x["pd"][2]),
                                               math.hypot(x["e"][2], x["e"][3])))
    P(f"  {c}: " + "; ".join(
        f"{b}: n={len(v)} mean NEES {sum(r[0] for r in v)/len(v):.1f}, mean sd_ve "
        f"{sum(r[1] for r in v)/len(v):.2f} m/s, mean |vel err| {sum(r[2] for r in v)/len(v):.1f} m/s"
        for b, v in sorted(bins.items())))

# 2. Seeds 1-10: the samples that make the 10-seed rise, paired.
P("\n## seeds 1-10: maneuvering samples with NEES > 20 at either 6ce08d9 or c5ea260, paired")
P("  seed tick | 6ce08d9: held? NEES meas_age sd_ve | c5ea260: held? NEES meas_age sd_ve | vehicle event")
A, B = data["6ce08d9"], data["c5ea260"]
for s in range(1, 11):
    ev = events(A[s])
    ticks = sorted(set(A[s]["NS"]) | set(A[s]["NU"]))
    for t in ticks:
        xa, xb = A[s]["NS"].get(t), B[s]["NS"].get(t)
        ua, ub = A[s]["NU"].get(t), B[s]["NU"].get(t)
        man = (xa or ua)["since"] < STEADY_TICKS
        if not man:
            continue
        fa = xa["full"] if xa else None
        fb = xb["full"] if xb else None
        if max(fa or 0, fb or 0) <= 20:
            continue
        def d(x, u):
            if x:
                return f"held {x['full']:6.1f} age {x['age']/10:4.1f}s sd_ve {math.sqrt(x['pd'][2]):5.2f}"
            if u and not math.isnan(u["full"]):
                return f"NOT held (nearest track NEES {u['full']:.1f}, pos {u['pos']:.1f}, age {u['age']/10:.1f}s)"
            return "NOT held (no track)"
        ago, kind = ev[t]
        P(f"  {s:3d} {t:5d} | {d(xa, ua)} | {d(xb, ub)} | {kind} {ago/10 if ago is not None else '-'}s ago")

# 3. Replication on seeds 101-500 (no geometry lines).
def load2(c):
    seeds, cur = {}, None
    for line in open(S / f"diag2-{c}i.txt", encoding="utf-8", errors="replace"):
        p = line.split()
        if not p:
            continue
        if p[0] == "SEED":
            cur = int(p[1]); seeds[cur] = {"NS": {}, "NU": {}}
        elif p[0] == "NS":
            seeds[cur]["NS"][int(p[1])] = dict(since=int(p[2]), full=float(p[3]), pos=float(p[4]))
        elif p[0] == "NU":
            seeds[cur]["NU"][int(p[1])] = dict(since=int(p[2]), full=float(p[4]))
    return seeds

try:
    d2 = {c: load2(c) for c in COMMITS}
    P("\n## replication, seeds 101-500 (400 seeds not used anywhere above)")
    seeds = list(range(101, 501))
    for c in COMMITS:
        n, sm, spm, m = agg(d2[c], seeds)
        dd = describe(m)
        lo, hi = seed_bootstrap_mean(d2[c], seeds)
        P(f"  {c}: steady {sm:.3f} ({n}), pos {spm:.3f}, maneuvering {dd['mean']:.3f} ({dd['n']}) "
          f"seed-bootstrap95 [{lo:.2f}, {hi:.2f}] median {dd['median']:.2f} P(>9.49) {dd['gt9']:.3f} "
          f"mean-without-top5% {dd['mean_wo_top5pct']:.2f}")
    for a, b in [("6ce08d9", "c5ea260"), ("c5ea260", "93d4218"), ("6ce08d9", "93d4218")]:
        lo, hi = seed_bootstrap_diff(d2[a], d2[b], seeds)
        P(f"  diff {b}-{a}: seed-bootstrap 95% [{lo:.2f}, {hi:.2f}]")
    # distribution of 10-seed block means at each commit
    P("\n## spread of the test's statistic: maneuvering NEES of each consecutive 10-seed block, seeds 1-500")
    for c in COMMITS:
        allseeds = {**{s: data[c][s] for s in range(1, 101)}, **d2[c]}
        blocks = []
        for k in range(50):
            ss = range(10 * k + 1, 10 * k + 11)
            _, _, _, m = agg(allseeds, ss)
            blocks.append(sum(m) / len(m))
        blocks.sort()
        P(f"  {c}: 50 blocks: min {blocks[0]:.2f}, 10th pct {blocks[5]:.2f}, median {blocks[25]:.2f}, "
          f"90th pct {blocks[45]:.2f}, max {blocks[-1]:.2f}; mean over 500 seeds "
          f"{sum(agg(allseeds, range(1, 501))[3]) / len(agg(allseeds, range(1, 501))[3]):.3f} "
          f"(n={len(agg(allseeds, range(1, 501))[3])})")
        if c == "6ce08d9":
            P(f"    rank of 6.421 (M1a test value) among 6ce08d9 blocks: {sum(b < 6.421 for b in blocks)}/50 below")
        if c == "c5ea260":
            P(f"    rank of 8.817 (Task 1 test value) among c5ea260 blocks: {sum(b < 8.817 for b in blocks)}/50 below")
        if c == "93d4218":
            P(f"    rank of 8.740 (head test value) among 93d4218 blocks: {sum(b < 8.740 for b in blocks)}/50 below")
    P("\n## pooled seeds 1-500")
    for c in COMMITS:
        allseeds = {**{s: data[c][s] for s in range(1, 101)}, **d2[c]}
        seeds = list(range(1, 501))
        n, sm, spm, m = agg(allseeds, seeds)
        lo, hi = seed_bootstrap_mean(allseeds, seeds)
        P(f"  {c}: steady {sm:.3f} ({n}), pos {spm:.3f}, maneuvering {sum(m)/len(m):.3f} ({len(m)}) "
          f"seed-bootstrap95 [{lo:.2f}, {hi:.2f}]")
    for a, b in [("6ce08d9", "c5ea260"), ("c5ea260", "93d4218"), ("6ce08d9", "93d4218")]:
        A2 = {**{s: data[a][s] for s in range(1, 101)}, **d2[a]}
        B2 = {**{s: data[b][s] for s in range(1, 101)}, **d2[b]}
        lo, hi = seed_bootstrap_diff(A2, B2, list(range(1, 501)))
        P(f"  diff {b}-{a}: seed-bootstrap 95% [{lo:.2f}, {hi:.2f}]")
except FileNotFoundError as e:
    P(f"(replication files missing: {e})")

text = "\n".join(out)
print(text)
(S / "analysis2.txt").write_text(text, encoding="utf-8")
```

`check3.py`, in full (run from `$W`):

```python
import pathlib, sys
S = pathlib.Path(".")
src = open("analyze.py", encoding="utf-8").read().split("\ndef main():")[0]
exec(src)
a, b = load("c5ea260"), load("93d4218")
removed = []; ages_kept = []
for s in range(1, 101):
    for t, x in a[s]["NS"].items():
        if t not in b[s]["NS"]:
            removed.append(x["age"])
        else:
            ages_kept.append(x["age"])
            assert b[s]["NS"][t]["full"] == x["full"]
print("samples dropped c5ea260->93d4218:", len(removed), "all with meas age > 5 s:", all(r > 50 for r in removed), "min age ticks", min(removed))
print("kept samples max age ticks:", max(ages_kept))
# 10-seed arithmetic
A, B = load("6ce08d9"), load("c5ea260")
sa = sum(x["full"] for s in range(1, 11) for x in A[s]["NS"].values() if x["since"] < 100)
na = sum(1 for s in range(1, 11) for x in A[s]["NS"].values() if x["since"] < 100)
sb = sum(x["full"] for s in range(1, 11) for x in B[s]["NS"].values() if x["since"] < 100)
nb = sum(1 for s in range(1, 11) for x in B[s]["NS"].values() if x["since"] < 100)
two = B[3]["NS"][5650]["full"] + B[7]["NS"][4450]["full"]
print(f"M1a sum {sa:.1f}/{na} = {sa/na:.3f}; Task1 sum {sb:.1f}/{nb} = {sb/nb:.3f}; without the two newly held U-turn samples {(sb-two)/(nb-2):.3f}")
print(f"M1a without its top two {sorted(x['full'] for s in range(1,11) for x in A[s]['NS'].values() if x['since']<100)[-2:]}:",
      (sa - sum(sorted(x['full'] for s in range(1,11) for x in A[s]['NS'].values() if x['since']<100)[-2:]))/(na-2))
# steady unheld counts / maneuvering ticks total
```

### 5.7 Checksums
Raw data: md5 of the data lines only, so the checksum does not depend on cargo's compile
messages or timings. The data lines are `grep -E '^(SEED|G|NS|NU|EVAL) ' diag-<commit>i.txt` and
`grep -E '^(SEED|NS|NU|EVAL) ' diag2-<commit>i.txt`:

| commit | seeds 1–100 | seeds 101–500 | seeds 1–10 (rerun from the patch) |
|---|---|---|---|
| 6ce08d9 | 409d764fcc5bfc53c378d2a549a25144 | 1c245d9c147b8d653faa5c55a4566e49 | 57047bbd4bb9305259e34d2e9e84b627 |
| c5ea260 | b5da1e1fa9c3ae2cf5e70ded31fa21bc | c34d1aff1d2524ab8a378c41c1405990 | e58d7294b9772dd31c4f0a60ea6e65b3 |
| 93d4218 | d5d86d076b08dc5c60e0deeca52795e9 | b26f4af16e0223e9a245896b91cfacb9 | 4d640ca7f2773ec5e8cf10186a849dac |

The seeds 1–10 checksums compare against
`grep -E '^(SEED|G|NS|NU|EVAL) ' diag-<commit>i.txt | awk '/^SEED 11$/{exit} {print}' | md5sum`.

Script outputs, as written on Windows (CRLF) and with line endings normalized to LF
(`tr -d '\r' < f | md5sum`). They are identical across two runs of the scripts:

| file | md5 as written (CRLF) | md5, LF |
|---|---|---|
| analysis.txt | d24db5403f53e03d3d260c17797fd8d0 | 2248e3321a5450479b5ec707de67f25f |
| analysis2.txt | cf9b088b0ac3c913979dac97c24e88c5 | a3a42d6e62dad6554a48f6a2f09a702d |
| check3.txt | 17badcfef3703a70e65299592b1dc9c1 | 80a1b50d219e2095fbe3b89302e4b59d |

### 5.8 Where each figure comes from
| figure(s) | source |
|---|---|
| Section 1 table, bounds | `out-<commit>.txt` (5.3) |
| Vehicle truth identical across commits | `grep -E '^(G\|SEED)' diag-<commit>i.txt \| awk '{print $1,$2,$3,$4,$5,$6}' \| md5sum` gives c3d5deb70ae95fa9f78e12add15d2b67 for all three commits |
| Filter unchanged | `git -C $R diff --stat 6ce08d9 93d4218 -- crates/skein-autonomy/src/track/kf.rs crates/skein-autonomy/src/track/assign.rs crates/skein-model/src/linalg.rs` prints nothing. `git -C $R diff 6ce08d9 93d4218 -- crates/skein-model/src/params.rs` shows `TrackingParams` gaining only `identity_gate` |
| Patrol policy, 250 m AGL | `crates/skein-engine/src/testworld.rs` (`straight_road_files`, `Policy::Patrol`), `scenarios/straight-road.json` (`"policy": "patrol"`), `crates/skein-autonomy/src/patrol.rs` (`agl: view.params.search_agl`) at 93d4218 |
| 2a geometry table | `analysis.txt`, `## geometry, seeds 1-100, ticks=all` / `ticks=man`, and the same for seeds 1-10 (`agl`, `drone_speed`, `rel_speed`, `mean_det_range`, `mean_det_sigma`, `frac_any_det`) |
| 2b event-bin table | `analysis2.txt`, `## maneuvering NEES by what the vehicle last did` |
| 2b position / velocity decomposition | `analysis.txt`, `## decomposition of maneuvering NEES (seeds 1-100)` |
| 2b age table | `analysis2.txt`, `## samples within 2 s after a U-turn` |
| 2c paired table | `analysis2.txt`, `## seeds 1-10: maneuvering samples with NEES > 20` |
| 2c sums 436.6/68, 670.1/76, 6.691, 4.58 | `check3.txt` |
| 2c 174.98 | the two `NS` values, seed 3 tick 5650 (92.43721) and seed 7 tick 4450 (82.54174), in the first ten seeds of `diag-c5ea260i.txt` |
| 2c 6.23 → 7.01, paired changes, median 0.00 | `analysis.txt`, `## paired maneuvering sample ticks 6ce08d9 -> c5ea260, seeds 1-10` |
| 2d rows for seeds 1–10 and 1–100 (means, i.i.d. SE, CIs, difference CIs) | `analysis.txt`, `## seeds 1-10`, `## seeds 1-100` |
| 2d rows for seeds 101–500 and 1–500, difference CIs, 10-seed block spread and ranks | `analysis2.txt`, `## replication, seeds 101-500`, `## pooled seeds 1-500`, `## spread of the test's statistic` |
| 2e 432 dropped, minimum age 51 ticks, kept maximum 49 ticks | `check3.txt` |
| 2e 585 held at both with identical NEES | `analysis.txt`, `## paired maneuvering sample ticks c5ea260 -> 93d4218, seeds 1-100` (both n=585, 0/585 higher), plus the equality `assert` in `check3.py` |

Figures derived by arithmetic from the outputs above:
- chi-square(4) SE for 68 samples: √(8/68) = 0.343.
- "4–7 times larger": 1.51 / 0.343 = 4.4; 2.22 / √(8/76) = 6.8; 2.31 / √(8/73) = 7.0.
- "about 7 % of maneuvering samples within 2 s of a U-turn": 50/701 = 7.1 % (6ce08d9) and 53/709 =
  7.5 % (c5ea260), seeds 1–100. At 93d4218 it is 30/585 = 5.1 %.
- "+0.15": 7.933 − 7.782 (seeds 101–500).
- "lowered by about 1.3": 7.933 − 6.656 = 1.277 (seeds 101–500).
- "cuts the maneuvering samples by about 17 %": 1 − 2976/3590 = 17.1 % (seeds 1–500).
- "2.1 of the 2.4 rise": 8.817 − 6.691 = 2.126 and 8.817 − 6.421 = 2.396.
- "−0.08 on seeds 1–10": 8.740 − 8.817 = −0.077.
- "10–90 % range of roughly 4.5–11.4": the 10th and 90th percentile 10-seed blocks at 6ce08d9,
  4.56 and 11.41.

### 5.9 Limits of the reproduction
- Checked only on this machine: Windows x86_64, debug build. The engine's determinism rules and
  the native/WASM parity check suggest Linux or release builds print the same numbers, but that
  was not verified here.
- Seeds 11–500 were not rerun from the patched copies. Their equivalence rests on the patched
  trees being identical to the ones that ran (5.4).
- The bootstrap CIs depend on Python's `random` module (Mersenne Twister, `choice`). They were
  produced and rerun on Python 3.13.7 only.
- The run times (140–150 s per 400 seeds) depend on the machine.
