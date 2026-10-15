# M2a UI part measurements: the close-out's recorded output

The output of the M2a UI part's close-out (the plan's Task 14, Steps 1–3 and 6), recorded on the desktop as it ran.
The [M2a UI release note](../../releases/m2a-ui.md) cites this file for every figure that is not a test's. It follows
[M1.5d's record](../m1-5/d-measurements.md) in form.

- **Measured trees.** Step 1's WASM tick: this branch (`m2a-t14` on `2675f51`, Task 13's head; the engine as at
  `f089135`, Task 5's, since Tasks 6–14 changed no crate), and its base, `main` at `bced299` (M1.5d's merge, whose
  engine is M1.5c's, `5d7f969`), in a scratch worktree. Steps 2 and 6 ran after this branch was rebased onto `m2a-ui`
  at `0c92739` (Task 13 final); the rebase moved no crate, scenario or tool, so the engine is Step 1's. Each `web/dist`
  below was built with the tracked tree clean (the documents stashed), so no build carries `-dirty`.
  - **Step 6's Rust, web, smoke, capture and readability runs** used `e62ee2a` (Task 14's first three code commits) and
    its build; the four re-pinned captures re-ran on that build with `5239825`'s test edits (test files only).
  - **The kept headed probe** (Step 2's third run) ran on a clean build of `af9efa7`, the branch's last code: its four
    committed results record `buildCommit` `af9efa7`. The two discarded runs ran on builds of `e62ee2a` and `6df9b60`.
  - **The probe spec** (the smoke suite's `after` project) re-ran on the `6df9b60` and `af9efa7` builds.
- **When:** 2026-10-13, PDT (UTC−07:00): Step 1 from 04:36 to 04:48; Step 6 from 06:06 to 08:07.
- **The machine:** the desktop of the M1 release note's "How it was measured": Intel(R) Core(TM) Ultra 7 265KF
  (20 cores: 8 performance, 12 efficiency), NVIDIA GeForce RTX 5070, Windows 11 Home 10.0.26200. The display ran at
  60 Hz, as at M1.5d's close (the probe's frame interval at rest, 16.7 ms).

**Timings vary between runs.** The times recorded here are the evidence for the times the note quotes. Every other
figure is deterministic, and the same command prints it again exactly: counts, digests, fractions, bytes.

## The interference guard (the timed runs)

The guard of [`docs/perf/m1-5/measurements.md`](../m1-5/measurements.md), as M2a's engine part ran it
([`docs/perf/m2a/wasm-tick.json`](../m2a/wasm-tick.json)'s `guard`), by a PowerShell script in the session's scratch
directory, not committed:
- **Load:** the processor total, one `\Processor(_Total)\% Processor Time` sample about every 1.5 s. A run starts only
  after five quiet samples, under 15 %; it is kept only if its window (the whole run and one sample after it) averages
  under 15 % with no two consecutive samples at or over it. The timed Node process is about 5 % of it (one of 20
  logical processors).
- **Intruders:** no `cargo`, `rustc`, `skein`, `clippy-driver`, `wasm-pack`, `chrome`, `chrome-headless-shell`,
  `headless_shell`, `msedge` or `playwright*` process, and no Node process running Playwright, Vite, Vitest, parity or
  another perf tool, at any sample. Idle Node processes (language servers and tool hosts) are not intruders; their load
  counts in the threshold.
- **Throttling:** each timed Node process is opted out of Windows' execution-speed throttling at its start, the QoS
  watcher's call (`SetProcessInformation` with `ProcessPowerThrottling`, the execution-speed bit controlled and off).
  The watcher itself opts out only the browsers; M1.5d measured the throttling's cost to a Node tick at about 0.37 ms
  ([`d-measurements.md`](../m1-5/d-measurements.md), "Node is throttled the same way"). The watcher ran throughout.
- **Discards:** an attempt whose pre-window was not quiet was not run, and one whose window was not clean was
  discarded; [`wasm-tick.json`](wasm-tick.json) lists every attempt. Another session ran short Playwright runs in the
  main checkout during the window; the guard caught each one.

## Step 1: the frame's bytes and the WASM tick

`tools/perf/wasm-tick.mjs` gains `frameBytes`: the largest CONTACT, RADIO_LINK and MESH layers over the run, sampled
every 100 ticks outside the timed mean, in bytes. The same script ran in both trees (copied into the base's), each
against its own Node package, built by
`wasm-pack build crates/skein-wasm --release --target nodejs --out-dir pkg-node --out-name skein_wasm`. Three rounds,
each running the five configurations once, round-robin, so drift spreads across them. The mean tick of each kept run,
ms:

| Configuration | Run 1 | Run 2 | Run 3 | Median | Worst 100-tick window, median |
|---|---|---|---|---|---|
| Valley Watch (radio), this branch | 1.6358 | 1.6545 | 1.6547 | **1.6545** | 2.065 |
| Valley Watch (radio), the base (`bced299`) | 1.6337 | 1.6459 | 1.6430 | **1.6430** | 2.099 |
| Cut Off | 1.5973 | 1.5981 | 1.6089 | 1.5981 | 2.075 |
| Far Valleys | 0.1130 | 0.1128 | 0.1124 | 0.1128 | 0.235 |
| Valley Watch | 1.3805 | 1.3944 | 1.3909 | 1.3909 | 1.975 |

The kept runs began at 04:38:31 (the first) and 04:48:26 (the last). Their windows averaged 4.9 to 14.2 % of the
processor, with no two consecutive samples at or over 15 %. Of 30 attempts, 15 were kept, 7 not run (a busy
pre-window) and 8 discarded; the discarded runs read 1.3639 to 1.6561 ms, inside the kept runs' spread for their
configuration or within 0.1 ms of it, the busiest (49 % of the processor) included.

**Against the base** (the brief's expectation: within the noise of the base's slowest run; a rise over 0.05 ms
investigated before it is reported): this branch's median is 0.0115 ms (0.7 %) over the base's median and 0.0086 ms
over the base's slowest run, under the 0.05 ms line, and this branch's fastest run (1.6358 ms) is under the base's
slowest (1.6459 ms). The spreads are 0.019 and 0.012 ms (1.1 % and 0.7 % of their medians). The branch's engine differs
from the base by more than the events and the log filter the brief names: fleet groups (`7fbb4e7`), OD39's metric
definitions with the evaluator's full association (`e269c96`, `0238ae1`, `ca0fddd`), the run export's records (read
only by `export-run`), the contact events and the log filter (`c5c6698`), and the station's custody links with their
match at the report's tick (`2df4c2c`, `f089135`). Together they cost the tick about 0.01 ms, within the noise.

**M2 §12's budget, ≤ 3 ms on Valley Watch (radio):** met, the median 1.6545 ms and the slowest run 1.6547 ms, 55 % of
the budget. For context only: M2a's engine part read
1.544 ms [1.544–1.557] (before M1.5b's and M1.5c's engine changes, and without the opt-out), and M1.5d's Valley Watch
1.7569 ms as run, 1.3863 ms opted out.

**The frame layers' bytes** (deterministic; every run of a configuration printed the same):

| Scenario | Nodes | CONTACT | RADIO_LINK | MESH | Snapshot at the end |
|---|---|---|---|---|---|
| Valley Watch (radio) | 51 | 1,400 B | 25,500 B | 20 B | 297,810 B (the base: 297,783 B) |
| Cut Off | 51 | 1,400 B | 25,500 B | 20 B | 290,856 B |
| Far Valleys | 7 | 168 B | 420 B | 20 B | 29,828 B |
| Valley Watch (ideal channel) | 51 | 1,400 B | 0 B | 20 B | 254,049 B (M1.5d: 254,022 B) |

- **CONTACT** is 7 floats, 28 B, a heard drone: 50 rows, 1,400 B, on every 50-drone world, the ideal one included.
- **RADIO_LINK** is 5 floats, 20 B, for each pair of nodes with at least one direction up (a cut pair keeps its up
  bits). At 51 nodes it reached the bound, 1,275 rows × 20 B = **25,500 B a frame**, at some sampled tick on both radio
  worlds; Far Valleys' 7 nodes reached all 21 pairs, 420 B; the ideal channel posts none.
- **MESH** is one row of 5 floats, 20 B.

## Step 2: the render frame with every layer on

`cd web && npm run build && PERF=1 npx playwright test -c playwright.lane.config.ts --grep @perf --headed --workers=1`,
headed, its window in front, the display at 60 Hz, through the lane's scratch config. The four probes: Valley Watch's two
(the full probe held to the display, and the light one not held) and the two new uncapped ones, Cut Off seed 1 from
T+06:00 (`?at=360`) through the heal at T+07:00, the Tracks list and a held track's card open (`track:1.22`), in Truth with
the Comms layer on, and in Picture.

**Kept: the third run, 08:02:18–08:06:45, `web/dist` built clean from `af9efa7`; 4 passed (4.4 min).** The guard's
window: 144 samples, no interfering process, the processor median 9.6 % (at most 29.9 %, the probe's own browser
starting), the named programs not this run's 0.25 cores on average (at most 1.15). Before it, 21 samples quiet. The two
engine sessions in other checkouts paused their `cargo` runs for it, at the controller's request. Its four results are
committed unedited:
- [`ui-desktop.json`](ui-desktop.json): Cut Off, Truth and Comms on, not held;
- [`ui-desktop-picture.json`](ui-desktop-picture.json): Cut Off, Picture, not held;
- [`ui-desktop-vw.json`](ui-desktop-vw.json) and [`ui-desktop-vw-uncapped.json`](ui-desktop-vw-uncapped.json): Valley
  Watch, held and not held, the same probes as M1.5d's `d-desktop.json` and `d-desktop-uncapped.json`.

Each has `throttle.throttled: false`, `buildCommit` `af9efa7` and probe `m2a-1`.

**Two runs before it are not used.** The first (07:42:57–07:47:24, build `e62ee2a`) and the second (07:51:45–07:56:08,
build `6df9b60`) passed Valley Watch's probes, but their Cut Off rest baselines were invalid: the probe measured "the page
at rest" while Cut Off's own start seek (`?at=360`) was still on its way (the first: 0.3 ms at rest), then while the
frames its landing owes were still drawing (the second, Truth with Comms: 1.5 ms). Without vsync those frames came every
fraction of a millisecond and set the median, so each Cut Off run failed its throttle check against a baseline that was
not the page's rest (17.1–17.3 ms after, at rest). Their frame figures are not used. The fixes, `6df9b60` and `af9efa7`,
run only where the URL carries `?at=`: the probe waits for the seek to land, pauses, and waits for the canvas to rest
before it measures. A scratch check (headless, Cut Off at 360 in Truth with Comms, in Truth and in Picture with Comms)
drew 0 canvas frames in 3 s once paused after the landing. Runs without `?at=` skip the wait and behave as before.

**Design §7's frame budgets, each against the kept run:**

| Budget | Target | Cut Off, Truth and Comms on | Cut Off, Picture | Verdict |
|---|---|---|---|---|
| Render frame at 16×, the panels open (not held, so an interval is the frame's own cost), Relief; Imagery | p95 ≤ 16.7 ms | p95 0.9 ms (worst 17.19 ms); p95 1.19 ms (worst 8 ms) | p95 1.09 ms (worst 6.29 ms); p95 1 ms (worst 5.7 ms) | Met |
| Long animation frames during 16× playback, Relief and Imagery | none over 50 ms | 0 over 50 ms in each | 0 over 50 ms in each | Met |
| Label updates, p95 | ≤ 1 ms | 0.19 ms (24,386 of 24,386 timed) | 0.19 ms (17,336 of 17,336) | Met |
| Panel updates, p95 | ≤ 2 ms | 0.6 ms | 0.4 ms | Met |

The main thread's work in one Truth-with-Comms frame reached 31.69 ms once (its p95 0.4 ms), with no long animation
frame over 50 ms. **U5's stop rule is not triggered:** the p95 is met with the Comms layer on, so RADIO_LINK stays posted
with every frame.

Valley Watch beside M1.5d's close-out (`d-desktop.json`, `d-desktop-uncapped.json`, also at 60 Hz). Held, at rest
16.7 ms, its 16× playback dropped no frame in Relief or in Imagery (p95 16.8 ms, worst 16.9 and 17.2 ms, the display's own
interval), against M1.5d's 0 and 0. Not held, the frame's own cost read p95 1 ms (worst 5.39 ms) in Relief and 1 ms
(4.7 ms) in Imagery, against M1.5d's 0.89 (5.29) and 0.9 (5.7). Labels p95 0.2 ms and 0.19 ms; long animation frames 0.

The probe's table, as this command prints it, trimmed to the rows Step 2 reads (the frame-cost note in each interval
cell left out):
```
node tools/perf/probe-table.mjs docs/perf/m1-5/d-desktop-uncapped.json docs/perf/m2a-ui/ui-desktop-vw-uncapped.json docs/perf/m2a-ui/ui-desktop.json docs/perf/m2a-ui/ui-desktop-picture.json
```

| Measure | d-desktop-uncapped | ui-desktop-vw-uncapped | ui-desktop | ui-desktop-picture |
|---|---|---|---|---|
| Build commit; probe | 92b6f99; m1-5d-1 light | af9efa7; m2a-1 light | af9efa7; m2a-1 light | af9efa7; m2a-1 light |
| Frame interval at rest, before; after | 17.09 ms; 17 ms | 17.19 ms; 17.19 ms | 17.1 ms; 17.29 ms | 17.19 ms; 17.19 ms |
| Throttled (hidden, or slower at rest afterwards) | no | no | no | no |
| 16× playback from tick; the card open | 3000; track:15.0 | 3000; track:15.0 | 3600; track:1.22 | 3600; track:1.22 |
| Engine tick, WASM, 16× playback (mean / p95) | 1.81 ms / 2.16 ms | 1.81 ms / 2.2 ms | 2.17 ms / 2.46 ms | 2.31 ms / 2.83 ms |
| Frame interval, 16× playback, Relief (p95 / worst) | 0.89 ms / 5.29 ms | 1 ms / 5.39 ms | 0.9 ms / 17.19 ms | 1.09 ms / 6.29 ms |
| Frame interval, 16× playback, Imagery (p95 / worst) | 0.9 ms / 5.7 ms | 1 ms / 4.7 ms | 1.19 ms / 8 ms | 1 ms / 5.7 ms |
| Main-thread frame work, 16× playback, Relief (p95 / worst) | 0.3 ms / 4.39 ms | 0.3 ms / 0.9 ms | 0.4 ms / 31.69 ms | 0.4 ms / 1.09 ms |
| Long animation frames, 16× playback, Relief; Imagery (design §7: none over 50 ms) | 0 over 50 ms; worst —; 0 over 50 ms; worst — | 0 over 50 ms; worst —; 0 over 50 ms; worst — | 0 over 50 ms; worst —; 0 over 50 ms; worst — | 0 over 50 ms; worst —; 0 over 50 ms; worst — |
| Label layer each frame, 16× (p95 / worst; updates timed of all) | 0.09 ms / 0.6 ms; 22305 of 22305 | 0.19 ms / 0.5 ms; 17997 of 17997 | 0.19 ms / 0.6 ms; 24386 of 24386 | 0.19 ms / 0.7 ms; 17336 of 17336 |
| Panel updates, 16× (p95 / worst; updates timed of all; design §7: p95 ≤ 2 ms) | 0.4 ms / 0.6 ms; 90 of 90 | 0.5 ms / 0.6 ms; 91 of 91 | 0.6 ms / 0.7 ms; 101 of 101 | 0.4 ms / 0.7 ms; 91 of 91 |
| First frame on screen; time to interactive | 244 ms; 641.2 ms | 248.69 ms; 666 ms | 403.59 ms; 744.79 ms | 241 ms; 671.9 ms |

The cold load reads 3.72 MB in each of the three new light runs (3,727,774 B on Valley Watch, 3,727,901 B on Cut Off),
against M1.5d's 3.68 MB: the bundle and the WASM grew, within design §7's 5 MB.

### D10's headed-Chromium tick (the engine part's carry)

The same kept run's probes record the engine's step in the browser's worker: `playback.stepMs`, the mean WASM time a tick
in each frame of 16× playback (Relief; Imagery):

| Run | Mean | p95 | Slowest frame's step | Node's `wasm-tick.mjs` mean (Step 1) |
|---|---|---|---|---|
| Cut Off, Truth and Comms on | 2.17; 2.29 ms | 2.47; 2.77 ms | 2.93; 3.10 ms | 1.5981 ms |
| Cut Off, Picture | 2.32; 2.31 ms | 2.83; 2.77 ms | 3.25; 3.17 ms | 1.5981 ms |
| Valley Watch, held | 1.75; 1.76 ms | 2.00; 2.07 ms | 2.33; 2.30 ms | 1.3909 ms |
| Valley Watch, not held | 1.81; 1.83 ms | 2.20; 2.23 ms | 2.80; 2.45 ms | 1.3909 ms |

Headed Chromium's mean runs 1.26–1.45× Node's (M2 §12's headroom estimate used 1.5×). The gate is Node's mean (D10),
met at 1.6545 ms on Valley Watch (radio). The slowest single frame's mean step passed 3 ms in three of Cut Off's four
playbacks (3.10 to 3.25 ms, Picture's Relief the most): reported, not gated. Each is one frame of about 567, and the p95
stays under 2.9 ms.

## Step 3: what the frame layers cost as the fleet grows

From the formulas, not a run.
- **RADIO_LINK** holds N(N + 1)/2 rows at most for N drones and the station, 20 B a row:

  | Drones | Rows at most | A frame |
  |---|---|---|
  | 50 | 1,275 | 25.5 KB |
  | 200 | 20,100 | 402 KB |
  | 500 | 125,250 | 2.5 MB |

  The worker posts it with every frame (U5), copied into the display frame only in Truth with the Comms layer on. At
  50 drones it is 8.6 % of a snapshot (297,810 B on Valley Watch (radio)); at 500 it is about a quarter of the
  9.2–10.6 MB snapshot M2a's engine part measured there, in every frame.
- **CONTACT** grows as 28 B a heard drone (5.6 KB at 200, 14 KB at 500); **MESH** stays one 20 B row.
- **The outlines.** Each group's outline is the union of discs round its S members and their badges (X1), not a hull:
  its centres thinned to the first in each 1 px cell (each 4 px cell past 256), sorted by x (O(S log S)), each circle
  tested against its neighbours within two radii in the sweep, a circle wholly covered skipped. A scratch probe in
  Task 12c's fix round (`ab1c8a6`) timed, a frame: a Cut Off-like group 0.09 ms; 512 drones in 300 m at 30 m/px 1.8 ms;
  512 in 30 m 0.09 ms; a 512-drone column 4 m apart 0.92 ms; a 512-drone ring at 1.07 px 1.4 ms. The segment buffers
  hold a lone member's 26 segments for every drone, 13,312 a set.
- **200 drones or more already miss the 3 ms tick** (M2a's engine part: 8.94 ms native at 200 at steady state, 47.8 ms
  at 500, [`bench.json`](../m2a/bench.json)), routed to M4. So the UI's own cost there is M4's to measure with the
  engine's fix: the RADIO_LINK bytes above, and the Drones list's render at 200 rows (M1.5b's carry: `Row` is not
  memoized and has an inline pointer handler).

## CI: the minutes Tasks 3 and 13 add

Against the shards as `ci.yml` sets them at the PR: five web runners, measured on the CI-only PR's first run
(`38205462460`: shards 15 min 4 s, 10 min 51 s, 9 min 52 s, 8 min 58 s and 11 min 59 s; parity 16 min 28 s; the contact
gate 5 min 25 s). No CI run of this lane has measured them yet, so each figure is projected:
- **Parity** gains Far Valleys' case: 7.6 and 7.9 s locally (native 1.9 s, WASM 5.8 s with its resumed half), about
  18 s on CI by the parity job's own ratio (Task 3, `bbaa308`).
- **The gates job** gains `check-mast` on a runner of its own (`8a8c17a`): 2.8 s locally against `check-contact`'s
  14.4 s, so its runner is mostly checkout and the release build, about the contact gate's 5 min 25 s.
- **The web shards** gain the two smoke page loads (Task 13; its runs' reporter, one worker, the QoS watcher on):
  - the contested test (Cut Off at the cut), 50.0 s alone, 61.9, 59.3 and 63.4 s beside a second browser; about 311 s
    on CI at the frame-bound ratio 6.22 (`d-measurements.md`), heavier than the lightest `@heavy` tests (68 and 67 s on
    CI), so tagged `@heavy`: shard 5, 11 min 59 s + about 5.2 min, about 17.2 min. Task 14's tilt check (Task 13's
    re-review m-6) extends it, adding no page load: 52.6 s alone, so about 16 s more on CI at the same ratio;
  - the Far Valleys test, 10.5 s alone, 11.9, 11.6 and 11.1 s loaded; about 65 s on CI, untagged: shard 3, 9 min 52 s
    + about 1.1 min, about 10.9 min.

  By `--list`, the untagged tests split 20/20/20 and the `@heavy` tests 5/5 (20/20/19 and 5/4 before); no other test
  moves between shards. How to balance the shards is the owner's call.
- **The `after` project** (shard 2) gains the review's fix-round probe spec, the light probe on Test Ridges with
  `?at=360`: 30 s locally (the two probe specs together 56.4 s), most of it wall-clock waits, so about 40–60 s on CI by
  the wall-clock tests' 1.3–2× ratio (`d-measurements.md`).

## Figures from Tasks 12c to 13

Figures the release note and the study note quote from the lane's earlier tasks, each with its scene and how it was
read. The first two were read again for this record in Node's WASM build (`crates/skein-wasm/pkg-node`, a scratch script,
not committed), stepping Cut Off seed 1 from the start.

| Figure | Scene | How it was read |
|---|---|---|
| Cut Off's out-of-contact group spans 6.5 × 7.2 km | Cut Off seed 1 at tick 3600 (T+06:00): D36–D50's held positions in FLEET | First by the design batch (Task 12c, `3ee9a4b`'s message). Read again here: 6,503 m east to west and 7,237 m north to south across the 15 members |
| Cut Off peaks at 4 weak one-way links drawn with nothing selected, at T+07:16 | Cut Off seed 1, the RADIO_LINK rows at every whole second | First by Task 13's reviewer, a WASM scan of the link rows per second. Read again here: the most one-way rows (one up bit, not cut) at any second is 4, first at tick 4360 (T+07:16) and held through 4370. All are weak, from the station to D5, D7, D43 and D47. Under the amended D25 a one-way row is drawn with nothing selected |
| The 3D hoops, about 34 × 12 px | Cut Off seed 1 at T+06:00, Picture, near tier, in 3D (55° perspective) | Task 13's capture `m2a-outline-3d`, measured on its screenshot at `2675f51` (`dabb8e6`'s message). Since `dabb8e6` no outline draws in 3D, and the capture became `m2a-group-3d`, so the figure can no longer be read at HEAD; it is the measurement behind the ruling |
| At 30° tilt, frames crossed by up to 1.7 px and badges by up to 5.1 px; top-down, frames cleared by 3.2 px and badges by 10 px | Cut Off seed 1 at T+06:00, near tier (4.5 m/px), top-down and tilted to 30° | Task 13's fix-round probe (`95f5a4a`'s message): the drawn outline, ink to ink, against each member's arch and 10 px badge. West cluster: D39's, D43's and D45's frames crossed by up to 1.7 px, and D45's badge by 5.1 px. East cluster: its frames by up to 1.6 px, and D42's badge by 2.4 px. Since `95f5a4a` no outline draws on a tilted map, so it can no longer be read at HEAD |

## OD39: what the nearest-vehicle condition drops on Crossing

OD39's full association (main spec §6.8) pairs a track only with the true vehicle nearest its estimate. Crossing's four
vehicles meet at a junction, so it is where that condition costs most. A scratch probe in `mod tests` (never committed)
measured it on seed 1 at `ec9cfce`, in the final fix wave: after each step it built the full association as the
evaluator does (`full_pairs`), the same one-to-one rule without the condition (`e269c96`'s: the most pairs, then the
least total d², over every track with a positive-definite position covariance), and the custody association
(`CUSTODY_RULE`), and compared them. `cargo test --release -j 2 -p skein-engine --lib -- --ignored --nocapture`, 0.33 s
of run; the probe, and the two `pub(crate)` markings it needed in `evaluator.rs`, were restored with git after it.

| Crossing seed 1 | |
|---|---|
| Vehicle-ticks (4 vehicles × 6,000 ticks) | 24,000 |
| Pairs made without the condition that the full association drops | 115, the farthest 26.0 m from its vehicle |
| Of those, vehicle-ticks left with no pair | 78 (0.325 %); the other 37 pair the vehicle with another track |
| Of the 78, the dropped track the vehicle's own custody track (its holding track) | 69 (0.287 %) |
| The vehicle the track went to instead, from the vehicle left unpaired | at most 25.9 m, median 11.7 m |
| The longest unpaired run | 19 ticks (1.9 s), from tick 154 |

- **Geometry, not consistency.** The condition drops a pair by where the vehicles stand, never by its NEES, so it
  conditions nothing on the covariance (`evaluator.rs`'s module comment).
- **The figure it feeds.** Crossing's steady NEES on the full association reads 1.995 over 417 samples
  (`docs/metrics/crossing.json`).

## Task 15: the operator's log names custody from the station's data

The Step 6 autonomy review's I-1, fixed after the close-out by `71374a9`, `d403f32` and `1a84451` (hashes after the
rebase onto `7895673`). The figures come from debug runs: the committed tests, and scratch probes run in a
`git archive` copy, not committed.
- **Caution on `check_log`'s figures** (the unshown, never-heard, wrong-previous-holder and missed counts). They
  re-derive the code's own rule from the frame layers, which read the same `custody_holders`. So they show that the log
  names what the map draws, not that the rule is right (the engine review's m-3).
- **The independent checks:**
  - the red runs against `0c92739`;
  - the pure `custody_takes` cases;
  - `tally_events`, against the drones' own slots;
  - the traces below.

### Before and after
The committed probe `the_log_names_no_take_the_station_never_heard_at_cut_off_or_on_valley_watch_radio` is `#[ignore]`d,
a release measurement. Its red half ran on a build of `0c92739`'s engine with this branch's tests. Run once in release
at the final tree, it prints the After column's counts ("Task 15's gates", below).
- **Before:** a logged event is "never reported" when no heartbeat the drone sent at or after it reached the station
  before the station lost the drone.
- **After:** "unshown" counts takes the station's picture did not show on their tick.

| Run | Before (`0c92739`) | After (`1a84451`) |
|---|---|---|
| Cut Off s1 | 115 logged: 7 never reported (D40 3040, D49 3041, D47 3043, D36 3044, D45 3045, D43 3047, D42 3048), the other 108 a tick before their report | 119 takes (48 transfers); 0 never reported, 0 unshown |
| Cut Off s2 | 100 logged: 5 never reported (D38 3042, D37 3043, D47 3043, D45 3045, D44 3046), 95 a tick early | 110 takes (32 transfers); 0, 0 |
| Cut Off s3 | 91 logged: 6 never reported (D40 3040, D50 3040, D48 3042, D45 3045, D43 3047, D42 3048), 85 a tick early | 104 takes (43 transfers); 0, 0 |
| Valley Watch (radio) s1 | 174 logged: 0 never reported, all 174 a tick early | 214 takes (73 transfers); 0, 0 |

- **The never-reported 18 are each a cut drone's, at the cut.** They are 18 events over three seeds (7, 5 and 6, each
  seed's by distinct drones), all from Cut Off's 15-drone cut group, D36–D50: 12 of its ids appear. Each took a slot
  whose lease it saw lapse, on the tick the station's 5 s contact rule last heard it, and the station lost it on the
  next tick.
- **The plain suite's version** is `cut_offs_cut_drones_are_never_named_for_takes_no_heartbeat_reported`: Cut Off seed
  1 with its cut moved from 300 s to 60 s (the same drones and 120 s), run to tick 700.
  - Before, it logged 10 never-reported takes at ticks 640–648; now 0.
  - It takes 8.1 s in a debug build.
  - Other placements took longer, red against `0c92739`: the cut at 100 s took 14.2 s with 11 never reported; at
    150 s, 20.4 s with 8. Run to tick 3100 unmoved, it would take 45.9 s.
- **Valley Watch (ideal) seed 1**
  (`every_win_on_valley_watch_is_logged_within_a_heartbeat_period`, `#[ignore]`d): 178 drone wins (84 transfers) in
  the evaluator's input; 219 takes (84 transfers) in the log, since fix round 1's renumber ruling (85 before: D11's
  renumber onto T004 at 11,101 named D23 a second time, a tick after D11's take of T027 from D23).
  - Every win is logged exactly one tick later but one: D23's at 11,107. It won the very slot its heartbeat of 11,097
    already reported, and the new report moved the station's match onto another track still in the picture, so the
    filter dropped it as a link move. Had the match not moved, the station would have seen no change at all.

### What the log names
Each take's cause, at full length, under the rule as built. The columns are takes (transfers among them).

| Cause | VW s1 | VW (radio) s1 | Cut Off s1 | Cut Off s2 | Cut Off s3 |
|---|---|---|---|---|---|
| The drone's own win, reported by its heartbeat | 177 (84) | 175 (73) | 111 (48) | 93 (32) | 91 (42) |
| Renumber: the old number merged into the successor, the same holder on the same slot (none names a previous holder) | 42 (0) | 39 (0) | 4 (0) | 14 (0) | 9 (0) |
| Regain: a drone heard again (none names a previous holder) | 0 | 0 | 4 (0) | 2 (0) | 2 (0) |
| Other: a re-link after a gap; one slot change with no win reported | 0 | 0 | 0 | 1 (0) | 2 (1) |
| Total | 219 (84) | 214 (73) | 119 (48) | 110 (32) | 104 (43) |

- **Fix round 1 moved one cell.** VW s1's renumbers were 42 (1): D11's renumber onto T004 at 11,101 named D23, a tick
  after D11's take of T027 from D23 at 11,100. A renumber now names no previous holder, the controller's ruling on the
  engine re-review's m-2, so the total is 219 (84), the drones' own 84 transfers. No other run had a renumber naming
  one (the re-review's release probe; the ignored tests' counts at `ba05ec6`).
- **Left out of the log** (measured at `71374a9`, before the filter): the station's own link moves, a report of the
  same slot re-matched onto another track still in the picture, whether or not a new heartbeat brought it. That was 26
  on VW s1 (3 of them transfers), among them D48's T001 at 3,148 and back to T010 at 3,153, and 9 on Cut Off s1.
- **A loss and a win again of the same slot between two heartbeats is never a take; a re-win onto another track's slot
  shows as a normal take.** For the same slot the new report names the slot the last one did: the station sees no
  change, or, as for D23 above, the report moves the match onto another live track and the move is dropped.

### The previous holder against the drone's record
Each drone transfer's take, against the previous holder the drone's own record names.

| Run | Drone transfers | Agrees | Names none (no previous holder, or never shown) | Names a different drone |
|---|---|---|---|---|
| VW s1 | 84 | 71 | 1 | 12 |
| VW (radio) s1 | 72 | 60 | 0 | 12 |
| Cut Off s1 | 53 | 41 | 5 | 7 |
| Cut Off s2 | 38 | 23 | 9 | 6 |
| Cut Off s3 | 59 | 32 | 18 | 9 |

**Why the logged transfers differ from the drones' own.** Among the wins, the log's transfers are the drones' own less
those whose take names none (the "names none" column), plus the wins whose take names a previous holder where the drone's
record names none, two drones having reported the one slot (the six cases below); Cut Off s3 adds one transfer from a
slot change no win reported (the cause table's "other"). So VW s1 84 − 1 + 1 = 84, VW (radio) s1 72 − 0 + 1 = 73, and
Cut Off s1 53 − 5 + 0 = 48, s2 38 − 9 + 3 = 32 and s3 59 − 18 + 1 + 1 = 43.

- **"Names none" holds three honest readings.**
  - A first report or a regain: such a report says the drone holds the slot, not whom it took it from.
  - A cut drone's take superseded during the cut, which no report showed.
  - A slot matching no operator track, so the take never shows.

  Cut Off s3's 18 are:
  - 4 first reports at tick 3;
  - 12 cut drones' takes (D36–D50) that no take showed, superseded or still unshown at the run's end;
  - 2 takes that name none (D21 at 3,049, D26 at 4,754), not traced.

  Cut Off s1's 5 are all cut drones' wins during the cut (D41–D47): D45's at 3,045 and D47's at 3,553 superseded before
  any take showed them, D42's at 3,048 and D45's at 3,375 with no take by the run's end, and D41's at 3,049, whose take
  names none. Cut Off s2's 9 hold 5 such (D37 at 3,043, D44 at 3,046, D45 at 3,055, D38 at 3,542, D42 at 3,868) and 4
  before the cut. So 22 of Cut Off's 32 are cut drones' takes that no report showed: most of why its log names fewer
  transfers than the drones made (the Task 15 measure probe's listing).
- **"Names a different drone": 15 traced** (`trace_cases`, a scratch probe):
  - VW s1 318, 6599, 8729;
  - VW (radio) s1 7198, 9425, 11812;
  - Cut Off s1 3047, 3048, 5777;
  - Cut Off s2 2201, 5324, 6920;
  - Cut Off s3 386, 1783, 2467.
- **What the traces found: every one is real double custody.**
  - The record's previous holder and the station's were both in `Duty::Custody` of the taker's very slot on the tick
    before. Their own estimates of the track lay 0–18 m from the taker's, so neither is an identity collision.
  - The station names the lower id; the record names the holder in the taker's claims table.
  - In one case (Cut Off s3, 2467) the station's choice, D33, let go of the slot on the win's tick. D43, the record's
    choice, held on.
  - None is a defect in the rule.
- **The engine review's identity collision** (Cut Off s2, 2013: D27's slot identity named another vehicle at D7) now
  falls under "names none": D27's own track matches T002, D7's slot T005, so no drone held T002 on the taker's slot.
- **Wins with no previous holder whose take names one: VW s1 1, VW (radio) s1 1, Cut Off s2 3 and Cut Off s3 1, all six
  traced** (a scratch probe in `mod tests` in the final fix wave, release, at `ec9cfce`, never committed). In each, two
  drones reported the one slot: the station's previous holder had reported it in its last heartbeat, while the winner's
  own round found no live claim on it, so the winner's record names none. In five of the six the previous holder was
  still in custody of the slot at the win, a real double custody; in VW s1's its own record had moved on.
  - VW (radio) s1, the run's 73rd logged transfer against the drones' 72: D11 won slot 38.54#1 at 9,789, taken on T022
    at 9,790 from D5, which had reported the slot at 9,785 and still held it at the win.
  - VW s1: D35 won 38.96#0 at 9,795, taken on T023 at 9,796 from D5, whose heartbeat of 9,785 had reported the slot. On
    the tick before the win D5's own record held 11.74#0 instead, and its newer claim, naming that, replaced the one D35
    knew on 38.96#0.
  - Cut Off s2: D24, D34 and D44 each won 7.3#0 at 6,916, each taken on T026 at 6,917 from D40, which had reported the
    slot at 6,910 and still held it.
  - Cut Off s3: D7 won 21.11#0 at 6,573, taken on T018 at 6,574 from D45, which had reported it at 6,565 and still
    held it.

### Two limits of the keyed rule
The engine re-review's n-1 and n-2. The controller ruled them limits, not fixes: telling them apart would mean carrying
the tick before through the station's renames, new engine surface late in the branch. The evaluator reads the drones'
own transfers, so no metric depends on either.
- **n-1: a handover on its track's merge tick names no previous holder.** The previous holder is looked for on the
  taker's number on the tick before, and on a merge's tick that held the retired number. So the log shows two plain
  takes where a handover happened. The unit test is
  `a_limit_a_handover_on_the_tick_its_tracks_number_merges_logs_two_plain_takes`.
- **n-2: a re-match onto a neighbour as its number merges away counts as a renumber take.** The link-move filter asks
  whether the old number is still in the picture, not whether the new number is its successor. The log shows "D took"
  the neighbour, naming no previous holder, though the drone reported nothing new. The unit test is
  `a_limit_a_re_match_onto_a_neighbour_as_its_number_merges_away_is_logged_as_a_renumber_take`.
- **Each test fails under a mutant that changes the behaviour.** For n-1, a drone on a number gone from the picture is
  counted as on the taker's number: D2 then names D1. For n-2, a same-slot re-match is never a take: D1's take goes.
  Each was restored with git.
- **The method.** A scratch `#[ignore]`d probe at `afb1900` (a temporary patch to `sim.rs`, restored with git), run in
  release over the five full runs.
  - Each tick it reads the station's custody picture (the LINK and TRACK layers), the log's Custody events, and that
    tick's successors: a `TrackRenamed` merge's retired number to the survivor's, and a likely duplicate's dropped
    number to its neighbour's, with a same-tick chain followed.
  - n-1 counts a take that names none, by a drone heard on the tick before, that is no renumber, where another drone
    was shown on the taker's very slot on the tick before, on a number that became the take's number that tick.
  - n-2 counts a renumber take (the drone's reported slot unchanged, its old number gone from the picture) onto a
    number that is no successor of the old one.

| Run | Renumber takes (all onto a merge's survivor) | n-1 | n-2 |
|---|---|---|---|
| VW s1 | 42 | 1: D11 at 10,070 takes T004, where D27 was shown on the slot on T024, which merged into T004 that tick | 0 |
| VW (radio) s1 | 39 | 1: D25 at 5,706 takes T012, where D21 was shown on the slot on T016, which merged into T012 that tick | 0 |
| Cut Off s1 | 4 | 0 | 0 |
| Cut Off s2 | 14 | 0 | 0 |
| Cut Off s3 | 9 | 0 | 0 |

- **The renumber counts match the cause table above** (42, 39, 4, 14 and 9), a check on the probe.
- **VW s1's n-1 case is its one "names none"** in the previous-holder split: D11's win at 10,069, whose record names
  D47.

### The station's custody links against truth (`custody_quality` (c))
`cargo test --release -p skein-engine --test custody_quality -- --ignored --nocapture`, at the rebased tree, 50 s.
- Valley Watch seeds 1–3: 440,692 link-ticks.
- 0 lie more than 100 m from the slot the drone's last heartbeat reported. This is the gated figure, a consistency check
  that copies `held_track_at`'s own gate (Step 6 review m-3).
- Against truth, 2,022 (0.46 %) join a neighbouring vehicle, 2,014 of them while the two vehicles are within 50 m of
  each other. These are reported, not gated: 1,083, 464 and 475 on seeds 1–3.
- 0 link a drone the station does not hear.

## Task 15's gates

Run once on 2026-10-14, 22:40–23:04 for the build, the Rust and tool gates and the web unit gates, at `2f35143` with the
phase-2 documents, code comments and e2e pins on disk (committed after it). The QoS watcher was on. Every check
`ci.yml` runs, plus `arms.mjs --check` and the two `#[ignore]`d release measurements. No gate here is timed but the
browser suites' own timeouts.

| Command | Result |
|---|---|
| `cd web && npm run wasm`, then `npm run build` | exit 0; cargo had nothing to rebuild, and the package's `skein_wasm_bg.wasm` is 751,480 B, the size of the Node package `parity.sh` builds |
| `cargo fmt --all --check` | exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | exit 0 |
| `cargo test --workspace` | exit 0, 155 s: the `test result` lines sum to 526 passed, 0 failed, 4 ignored (Step 6's 518 and 2, plus Task 15's eight tests and its two `#[ignore]`d measurements) |
| `python tools/check_boundary.py` | `information boundary ok` |
| `bash tools/parity/parity.sh` | exit 0, 446 s: 9 `parity ok`, each final digest the one Step 6 recorded at `e62ee2a` (below) |
| `bash tools/metrics/summaries.sh --check`, then `git status --short docs/metrics` | exit 0, 72 s; `git status` printed nothing |
| `node tools/metrics/arms.mjs --check` | `docs/perf/m2a/arms.json is current`, 150 s |
| `node --test 'tools/metrics/*.test.mjs'` | 6 tests, 6 passed |
| `node tools/fixtures/alert-logs.mjs --check` | `up to date (12 + 19 + 7 + 27 + 8 + 5 events)`, 40 s: the lost-track excerpt as `2f35143` regenerated it |
| `./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100` | exit 0: 100 crossings, 100 successes, `"success_fraction": 1.0` |
| `./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80` | exit 0: `"mean": 0.8329614583333333`, `"passed": true`, byte-identical to `docs/perf/m2a/custody-keep.json` |
| `./target/release/skein check-contact --scenario scenarios/cut-off.json --seeds 20` | exit 0, `"passed": true`, byte-identical to `docs/perf/m2a/check-contact.json` |
| `./target/release/skein check-mast --scenario scenarios/far-valleys.json --seeds 20` | exit 0, `"passed": true`, byte-identical to `docs/perf/m2a-ui/check-mast.json` |
| `cargo test --release -p skein-engine --lib -- --ignored --nocapture the_log_names_no_take every_win_on_valley_watch` | 2 passed in 55.8 s: Cut Off seeds 1–3 log 119 (48), 110 (32) and 104 (43) takes (transfers); Valley Watch (radio) seed 1, 214 (73); Valley Watch seed 1, 178 wins (84 transfers) and 219 takes (85; 84 since fix round 1, below), lag `{1: 177}` |
| `cargo test --release -p skein-engine --test custody_quality -- --ignored --nocapture` | 1 passed: the figures in "The station's custody links against truth" above |
| `cd web && npm run lint`, then `npm run typecheck` | exit 0, exit 0 |
| `cd web && npm test` | `Test Files 113 passed (113)`; `Tests 1313 passed \| 10 skipped (1323)` |

So no digest, metrics summary, paired arm or CLI gate moved: the evaluator still reads the drones' own wins.

The browser suites ran through the lane's scratch config (the repository's config on port 5297, never 5190), one
worker, the QoS watcher on, with nothing else of this lane running: the two focused tests right after the build, before
the gates above; the full runs after the gates.

| Command, in `web/` | At | Result |
|---|---|---|
| `T11_PORT=5297 npx playwright test -c playwright.lane.config.ts e2e/smoke.spec.ts --project=chromium -g "the HUD sums up custody\|handoff pauses, selects the track" --workers=1` | 22:41 | 2 passed (1.1 min): the rebuilt two-lanes check and the `]` jump with its pins at 1,013, 970, 1,045 and 1,069 |
| `T11_PORT=5297 npx playwright test -c playwright.lane.config.ts --project=chromium --workers=1 --reporter=list` | 23:03:56 | `70 passed (20.5m)` |
| `T11_PORT=5297 npx playwright test -c playwright.lane.config.ts --project=after --no-deps --workers=1 --reporter=list` | 23:24:46 | `3 passed (1.6m)`: the axe contrast check and both probe tests; 73 smoke tests in all |
| `CAPTURE=1 T11_PORT=5297 npx playwright test -c playwright.lane.config.ts --grep @capture --workers=1 --reporter=list` | 23:26:34 | `60 passed (21.8m)`; `b-jump` asserts `Jumped to T+01:41 · D7 → D38 · T004` from its seek to 970 |
| `READABILITY=1 T11_PORT=5297 npx playwright test -c playwright.lane.config.ts e2e/readability.spec.ts -g "named drones at the far" --workers=1` | 23:49:04 | 1 passed (56.5 s): the jump scene from its seek to 970 |

### The two-lanes check, rebuilt
The smoke test "the HUD sums up custody and the timeline marks and steps through events" checks that a click on a
lane's mark jumps to that lane's mark at its tick, not the tick's first mark in any lane (Task 10 review m-3).
- **Its old premise is gone.** Seed 1's first tick with marks in two lanes was 3,329: T012's confirmation, then D32's
  handoff of T012 to D21. The handoff is now logged at 3,330.
- **The scan.** Over Valley Watch seed 1's whole log (12,000 ticks, the Node package at this tree, the strip's own
  `markOf` and lanes), 105 ticks carry marks, 85 handoff marks among them, and no tick carries marks in two lanes. At
  `ba05ec6` (fix round 1, a renumber naming no previous holder) it is 104 ticks and 84 handoff marks, the mark at
  11,101 gone, and still no tick with two lanes.
- **The new setup.** A patrol order sent paused at 3,329, which the station applies at 3,330, makes the shared tick.
  The premise is asserted as `[3330, ['orders', 'custody']]`: no earlier tick shares lanes, and the order's mark comes
  before the handoff's.
- **What it checks.** A click on the Custody lane must name the handoff (`Jumped to T+05:33 · D32 → D21 · T012 (and 1
  more)`) and select T012. An order selects no track, so the selection now tells the lanes apart as well. At 3,329 both
  marks were T012's.
- **The mutant.** A click that ignores its lane (`jumpTo(tick, null)`) failed the test with `Jumped to T+05:33 · Patrol
  area (and 1 more)`. `EventStrip.tsx` was restored with git and the build rebuilt.
- **Fix round 1 (Task 15 review m-3): the Orders click.** The test also clicks the Orders lane's mark at 3,330 and
  expects `Jumped to T+05:33 · Patrol area (and 1 more)`.
  - Two mutants that the Custody click alone let through now fail on it, each with `Received: "Jumped to T+05:33 · D32
    → D21 · T012 (and 1 more)"`: a click wired to the Custody lane (`jumpTo(tick, 'custody')`), and one that acts on
    the tick's last mark. Each was restored with git and the build rebuilt.
  - The test takes 18.1, 18.6 and 18.3 s alone (`--repeat-each=3`), inside its 30.9 s budget figure.

### Fix round 1's gates
Run on 2026-10-15, 00:35–01:24, at `ba05ec6` (the renumber ruling and the engine re-review's m-1 and n-3) with the
round's web and document edits on disk, the QoS watcher on.

| Command | Result |
|---|---|
| `cargo test -p skein-engine` | exit 0: lib 249 passed, 0 failed, 3 ignored; the integration suites pass |
| `cargo test -p skein-cli` | exit 0, among them `committed_web_fixtures_match_the_generator`: the web contract did not move |
| `cargo fmt --all --check`; `cargo clippy --workspace --all-targets -- -D warnings`; `python tools/check_boundary.py` | exit 0; exit 0; `information boundary ok` |
| `cargo test --release -p skein-engine --lib -- --ignored --nocapture the_log_names_no_take every_win_on_valley_watch` | 2 passed in 44.6 s: Valley Watch seed 1, 178 wins (84 transfers) and 219 takes (84), lag `{1: 177}`; Cut Off seeds 1–3, 119 (48), 110 (32), 104 (43); Valley Watch (radio) seed 1, 214 (73): only Valley Watch seed 1's transfers moved. Before the fix the same pair failed with `wrong_from: [(11101, 11, Some(23), None)]` and 85 transfers |
| `bash tools/parity/parity.sh` | exit 0, 411 s: 9 `parity ok`, each final digest the one Step 6 recorded |
| `bash tools/metrics/summaries.sh --check`, then `git status --short docs/metrics` | exit 0, 57 s; nothing changed |
| `node tools/fixtures/alert-logs.mjs --check` | `up to date (12 + 19 + 7 + 27 + 8 + 5 events)`, 33 s: not regenerated |
| `cd web && npm run wasm`, `npm run build`, `npm test` | exit 0 (the package's `skein_wasm_bg.wasm` 751,570 B, the Node package's size); exit 0; 113 files, 1,313 passed, 10 skipped |
| `cd web && npm run lint`, `npm run typecheck` | exit 0, exit 0 |
| The full smoke, both projects, `T11_PORT=5297`, one worker | chromium `70 passed (18.6m)`; `after` `3 passed (1.6m)` |
| `CAPTURE=1 … --grep "@capture (b-track-card\|b-jump\|c-lanes\|c-alerts-custody\|c-lost-track\|c-handover-4x\|the selection panel\|the HUD)"` | `8 passed (3.3m)`; `b-track-card` shows the caption "Custody takes, newest first (releases are not logged)" |

Mutants, each restored with `git checkout --` (the tree clean after each):

| Mutant | Killed by |
|---|---|
| `from` skips a drone now on another slot of the number (the doc's old rule, the re-review's M13) | the pure `from` test's mover case |
| The renumber rule off (a renumber names a previous holder again) | the link-move test's renumber case |
| A renumber is any take whose drone held custody the tick before (slot-blind) | the pure `from` test (a custodian of another track winning a slot) and the link-move test |
| A renumber is any take whose old number left the picture (number, not slot) | the link-move test's case of a drone that won another slot |
| The regain check off | 5 tests, among them the link-move test's regain, a real one since n-3 |
| The strip's click wired to the Custody lane; the strip's click on the tick's last mark | the two-lanes smoke test's Orders click |

## Task 16's gates

Task 16 (the close-out's design review: STOP 2, answers (a) and (b)) changes the web and the documents only. Its full gates
ran once on 2026-10-15, 01:31–02:38, at `a4468ec`: Task 16's commits on Task 15's fix round (`b58b91f`), the WASM
package rebuilt from that engine. Task 15's last two commits, `afb1900` (engine unit tests) and `44bb8b1` (documents),
change no runtime code. So after the rebase onto them, at `08cc184`, only lint, typecheck, the unit tests and the build
ran again (the controller's ruling). The browser suites ran through the lane's scratch config (the repository's config
on port 5294, never 5190), one worker, the QoS watcher on, with no other Playwright run of this lane. Another session ran
cargo tests and one focused smoke test in the main checkout meanwhile; no test failed, so none was re-run.

| Command, in `web/` | At | Result |
|---|---|---|
| `npm run wasm` | 01:30:06 | exit 0: Task 15's engine at `b58b91f` |
| `npm run lint`, `npm run typecheck` | 01:30:13, 01:30:18 | exit 0, exit 0 |
| `npm test` | 01:30:29 | `Test Files 114 passed (114)`; `Tests 1328 passed \| 10 skipped (1338)`: Task 15's 1,313, plus Task 16's 15 (the group label's members, the legend's three states and its store, the dimmed links' count and ink) |
| `npm run build` | 01:30:42 | exit 0 |
| `T11_PORT=5294 npx playwright test -c playwright.lane.config.ts --project=chromium --workers=1 --reporter=list` | 01:31:39 | `71 passed (19.3m)`: the contested test 52.0 s, Far Valleys 11.0 s, Task 16's legend test 20.8 s |
| `T11_PORT=5294 npx playwright test -c playwright.lane.config.ts --project=after --no-deps --workers=1 --reporter=list` | 01:51:38 | `3 passed (1.7m)`: axe 45.5 s, every state 0 violations, the Layers panel scenes among them; both probe tests. 74 smoke tests in all |
| `CAPTURE=1 T11_PORT=5294 npx playwright test -c playwright.lane.config.ts --grep @capture --workers=1 --reporter=list` | 01:53:44 | `61 passed (20.0m)`: the close-out's 60, and `m2a-comms-dimmed`, now a test of its own |
| `READABILITY=1 T11_PORT=5294 npx playwright test -c playwright.lane.config.ts --grep @readability --workers=1 --reporter=list` | 02:13:58 | `11 passed (24.2m)` |
| After the rebase onto `44bb8b1`: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` | 02:39:01–02:39:21 | exit 0, exit 0, 114 files with 1,328 passed and 10 skipped, exit 0 |

- **The group label covers no member** in any of the 10 capture scenes that place it (`covered: []`). The members drawn:
  - 15 at each of the five-second scene's three viewports, in `m2a-truth-comms` and in `m2a-lens-bar-picture`;
  - 5 in `m2a-truth-comms-near`, 14 in `m2a-group-label-d1-mid`, 3 in `m2a-truth-near`, 5 in `m2a-truth-near-d1`;
  - 7 in `m2a-group-3d`.
- **The dimmed links** (`m2a-comms-dimmed`): tick 4360, D16 selected, the rows 0–5, 0–7, 0–43 and 0–47 one way and
  weak, 62 segments with `commsDimLinks` 4, the station, D5, D7, D16, D43 and D47 on the stage.
- **The readability suite holds Step 6's figures:**
  - The 120 reference scenes: `overlaps`, `outside`, `underChrome`, `closePairs` and `hiddenHigh` 0; `minGapPx` 2;
    `smallestFontPx` 12; `fewestFriendlyPx` 48.
  - The Imagery scenes: every gated count 0; `fewestFriendlyPx` 76, 78 and 56; `sidesOffInk` 0.
  - The 1472H block's gated pair passed, with held against hollow at drones 3.22:1 in Relief and 3.24:1 in Imagery, and
    tracks 4.12:1.
  - So the group label's member rule hid no alert in any gated scene.
- **The captures on disk:** every file under `web/captures/` was written by this run or the readability run, none older.
  None comes from a mutant build.

## The alert count with the silence rows (the final review's F-1)

The controller's ruling STOP 2 (2026-10-11) bound the alert count to count what the queue counts, the comms rows
(`queueNow`: the log's entries and `commsExtra`'s rows) as well as the log's annunciations; Task 12's brief dropped it,
and the final review found it. `alertCount.test.ts` now reads, on every tick of every run, the queue's comms rows from the
frame's CONTACT and FLEET layers through the app's own `commsEntries`, and reads them through the queue (`alertsAt`),
which annunciates an entry from outside the log once, at its onset, keyed `key@onset`. A silence Attention row is one
annunciation, counted again only when the queue annunciates it anew under a new onset; a back-in-contact row is Info,
never annunciated. `ALERTS=1`, seeds 1–20 of every world:

| World | List | Annunciated: log + comms | Per 10 min | Busiest 10 min | Runs past the flood line |
|---|---|---|---|---|---|
| Valley Watch | gated | 15 + 0 | 0.375 | 4 | 0 |
| Valley Watch (radio) | gated | 22 + 0 | 0.55 | 6 | 0 |
| Ridge Handoff | gated | 0 | 0 | 0 | 0 |
| Crossing | gated | 0 | 0 | 0 | 0 |
| Valley Watch (M0) | patrol | 535 + 0 | 13.375 | 28 | 18 |
| Test Ridges | patrol | 172 + 0 | 8.6 | 15 | 7 |
| Straight Road | patrol | 45 + 0 | 2.25 | 10 | 0 |
| Cut Off | contested | 38 + 21 = 59 | 2.458 | 5 (4 from the log alone) | 0 |
| Far Valleys | contested | 74 + 40 = 114 | 3.563 | 8 | 0 |

- **Cut Off crossed the manageable line** once its silence rows were counted: 2.458 per 10 min against 2, where the log
  alone reads 1.583. Its scripted cut (D36–D50 from 300 s to 420 s) raises one silence alarm a run, `silent:42:3298` on
  every seed; seed 1 adds a one-tick split fragment, `silent:43:3297` at 4,207 (the silence alert's keys' limit (c)), and
  without it Cut Off would read 2.417, still past the line.
- **The owner's ruling (2026-10-15): Cut Off is a contested world**, reported, not gated. Its silence is a scripted
  contingency, and the alarm it raises is the designed one, not a nuisance alarm: the footing of Far Valleys' mast
  outage, contested since the controller's ruling of 4 October. The report gives each contested world its reason
  (`contested.reasons`).
- **The gate holds the custody worlds**, every one inside both lines, unchanged by the count: none has a comms row.
- **What could bring Cut Off back under the gate:** ISA-18.2's designed suppression, a silent group's alarm suppressing
  its members' consequential per-track entries, carried to M2c.
- **The reports.** The test writes `docs/perf/m1-5/c-alerts.json`, which its always-run checks read (they now read the
  comms cause, `fromComms`); `docs/perf/m2a-ui/alerts.json`, which the release note cites, is the same file. M1.5c's own
  figures stay in `c-alerts.json`'s history (`0fc3197`, and `a40ac7a` with Far Valleys).

## The final fix wave's gates

The fix wave after the final whole-branch review (2026-10-15, from `ec9cfce`): the Out of contact rows' copy (F-6), the
Comms layer's refused-segment count (F-8), a contract test's order (F-9), the documents, and the alert count with its
silence rows (F-1), committed after the owner's ruling on Cut Off. No engine runtime changed;
two scratch probes ran in `mod tests` in release and were restored with git (the Crossing drop above, the traces in
Task 15's section). The browser runs used the lane's scratch config on port 5297, one worker, the QoS watcher on.

In the order run, from 03:10:

| Command | Result |
|---|---|
| `bash tools/parity/parity.sh` | 9 `parity ok`, every final digest identical to the run before the wave: Test Ridges `1f298b6f…`, Straight Road `27b81796…`, Valley Watch (M0) `91dbacd9…`, Ridge Handoff `85a466b7…`, Crossing `7cdcccb6…`, Valley Watch `808d633b…`, Valley Watch (radio) `19d5753d…`, Cut Off `27118a50…`, Far Valleys `b77197c3…` |
| `cargo test --release -p skein-engine --test straight_road -- --nocapture` | 1.974 over 1,106 steady samples (0 skipped), bound 4.168; position 1.471, bound 2.120; maneuvering 13.397 over 86, position 3.898 (OD39's figures, re-read) |
| `cd web && npm run wasm`, `npm run lint`, `npx tsc --noEmit -p .` | exit 0 each |
| `npm test` | `Test Files 114 passed (114)`; `Tests 1329 passed \| 10 skipped (1339)`: Task 16's 1,328 and F-8's overfill test |
| `npm run build` | exit 0 |
| The contested smoke test, focused (03:41) | 1 passed (52.8 s): the 15 Out of contact rows read `1:0x · holding` or `· searching`, whole at 1280 and 1600 px |
| `CAPTURE=1 … e2e/capture-m2a.spec.ts --grep "five-seconds\|comms-dimmed"` | 2 passed (56.7 s); the five-second record's Drones-list rows re-read; the dimmed scene 62 segments, `commsDimLinks` 4, `commsCut` 0 |
| `bash tools/metrics/summaries.sh --check` | exit 0 (80 s); `docs/metrics` unchanged |
| `node tools/fixtures/alert-logs.mjs --check` | `up to date (12 + 19 + 7 + 27 + 8 + 5 events)` (35 s) |
| The full smoke, `--project=chromium` (03:48:54) | `71 passed (19.5m)`: the contested test 54.0 s, its row check among it |
| The full smoke, `--project=after --no-deps` (04:08) | `3 passed (1.6m)`: axe 38.4 s, every state 0 violations; both probe tests. 74 smoke tests in all |
| F-1, after the owner's ruling: `ALERTS=1 npx vitest run src/alertCount.test.ts` | 1,259 s; every world measured, 0 frame mismatches; the gate `[]`, the custody worlds inside both lines; the report written ([above](#the-alert-count-with-the-silence-rows-the-final-reviews-f-1)), each world's figures identical to the run before the ruling, when Cut Off was still gated and the gate read `cut-off: 2.4583… past ISA-18.2's manageable 2`. The run's own committed-report check read the file before the run rewrote it; run again after, it passes |
| `npm run lint`, `npx tsc --noEmit -p .`, `npm test` | exit 0, exit 0; 114 files, `1330 passed \| 10 skipped`: F-1's comms-count test added |
| `node tools/fixtures/alert-logs.mjs --check` | up to date |

- **The mutants:** the row copy restored, `commsCut` never incremented, never reset per frame and never written to the
  scene stats each fail a test (`lists.test.ts`, `radioLinks.test.ts`), and the restored copy fails the contested smoke
  test at 1280 px. Each was restored and the web rebuilt; no capture came from a mutant build.
- **F-1's mutants:** the comms rows dropped from the count, a re-raised row counted once (keyed without its onset),
  every reading counted and the Info rows annunciated each fail the comms-count test. The gate reading Cut Off again
  fails on the committed report (`cut-off: 2.4583… past ISA-18.2's manageable 2`), and Cut Off moved back into the
  gated list fails the gate's test and the report's lists.

## Step 6: the standing gates

### The Rust and tool gates at `e62ee2a`, 06:06–06:18
Each with its exit status and wall time. An autonomy review ran `cargo test -j 2` in the main checkout at the same time;
no gate here is timed.

| Command | At | Result |
|---|---|---|
| `cargo fmt --all -- --check` | 06:06:18 | exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | 06:06:18 | exit 0 |
| `cargo test --workspace` | 06:06:20 | exit 0, 127 s: the `test result` lines sum to 518 passed, 0 failed, 2 ignored |
| `python tools/check_boundary.py` | 06:08:27 | `information boundary ok` |
| `bash tools/parity/parity.sh` | 06:08:27 | exit 0, 378 s: 9 `parity ok`, below |
| `bash tools/metrics/summaries.sh --check`, then `git status --short docs/metrics` | 06:14:45 | exit 0, 58 s; `git status` printed nothing |
| `node tools/fixtures/alert-logs.mjs --check` | 06:15:43 | `up to date (12 + 19 + 7 + 27 + 8 + 5 events)`, 34 s |
| `./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80` | 06:16:17 | exit 0: `"mean": 0.8329614583333333`, `"passed": true`, byte-identical to `docs/perf/m2a/custody-keep.json` |
| `./target/release/skein check-contact --scenario scenarios/cut-off.json --seeds 20` | 06:16:37 | exit 0, `"passed": true`, byte-identical to `docs/perf/m2a/check-contact.json` |
| `./target/release/skein check-mast --scenario scenarios/far-valleys.json --seeds 20` | 06:16:51 | exit 0, `"passed": true`, byte-identical to `docs/perf/m2a-ui/check-mast.json` |
| `./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100` | 06:16:54 | exit 0: 100 crossings, 100 successes, `"success_fraction": 1.0` |
| `node tools/metrics/arms.mjs --check` | 06:16:54 | `docs/perf/m2a/arms.json is current`, 96 s |
| `node --test 'tools/metrics/*.test.mjs'` | 06:18:30 | 6 tests, 6 passed |

`parity.sh`'s result lines:
```
parity ok: Test Ridges, 6000 ticks, final 1f298b6fb96b279c62f5f7826c1f29540947c60267e62f4e5496ca28ade57b29
parity ok: Straight Road, 6000 ticks, final 27b817960f0c445a1b34ceacf10842d1baae4eb18be5eb28588461dd26f028ef
parity ok: Valley Watch (M0) — Valley of Fire, NV, 12000 ticks, final 91dbacd9c51741a0a98c2cc1c3ae9719359e114c4aa2d0f9fd5cf33238a78137
parity ok: Ridge Handoff, 4000 ticks, final 85a466b72cbc86a443d689f2b74987653047ad635a6141fba0191fcc4a98d635
parity ok: Crossing, 6000 ticks, final 7cdcccb6791942de5a422b2c483ce9af492a2dac46b9e61202f23ca2ac626476
parity ok: Valley Watch — Valley of Fire, NV, 12000 ticks, final 808d633bf5fde09ca988a0699c54dadca6d77ef468304ab446c5ca5a9ec1f3ee
parity ok: Valley Watch (radio) — Valley of Fire, NV, 12000 ticks, final 19d5753dbba859e7b55b90034a19f2e2c162d061d7bd4268ad76f0e23e43c6ce
parity ok: Cut Off — Valley of Fire, NV, 7200 ticks, final 27118a501edf99e3c1cea5c0721487a3d6e073b749d4baffabd5e48ac084a895
parity ok: Far Valleys — Valley of Fire, NV, 9600 ticks, final b77197c3e0b34c167696f1f351e25f4af434ae89a5a5acaf0f03c59be8d6334e
```

### The web gates at `e62ee2a`, 06:06–06:07
```
cd web && npm run wasm        → exit 0 (the package's skein_wasm_bg.wasm byte-identical to the one it replaced)
cd web && npm run lint        → exit 0
cd web && npm run typecheck   → exit 0
cd web && npm test            → Test Files  113 passed (113); Tests  1313 passed | 10 skipped (1323)
cd web && npm run build       → exit 0 (only the chunk-size notice)
```
At `af9efa7`, after the probe's two fixes: `npm run lint` and `npm run typecheck` clean again, and `npm test` the same
1,313 passed and 10 skipped in 113 files.

### The build and the bundle, 06:06:38
`cd web && npm run build` at `e62ee2a` with the tracked tree clean. The start-load loop of
[`d-measurements.md`](../m1-5/d-measurements.md) (every file `index.html` loads at start):
```
assets/index-DoFuZ8Um.css 7225
assets/index-uPlt0J9n.js 369527
total 376752
wasm gz 287043 raw 747894
```
JS and CSS: **376,752 B**, against the 404,732 B ceiling (OD31): **27,980 B under**, and 10,057 B over M1.5d's close
(366,695 B). The probe's chunk carries `e62ee2a`, and no file carries `-dirty`. The WASM, gzipped, is 287,043 B (raw
747,894 B), within the 1.5 MB budget. Built again at `af9efa7`, the branch's last code (clean, for the kept probe run), the
start load is 369,525 B of JS and 7,225 B of CSS, **376,750 B**: the probe's fixes moved 2 B into the main chunk.

### The smoke suite on one worker, 06:18:31–06:38:15
`T11_PORT=5299 npx playwright test -c playwright.lane.config.ts --workers=1 --reporter=list,json` in `web/`:
both projects, through the lane's scratch config (the repository's config on port 5299, never
5190), the QoS watcher on:
```
Running 72 tests using 1 worker
…
  72 passed (19.5m)
```
The contested test, with Task 14's tilt check, took 50.3 s; Far Valleys 10.2 s; the `after` project's axe 36.8 s (every
state 0 violations) and the probe spec 26.0 s (its pin now `m2a-1`).

### The captures, 06:38:23–07:01:19
`CAPTURE=1 npx playwright test -c playwright.lane.config.ts --grep @capture --workers=1`, through the lane's scratch
config:
```
Running 60 tests using 1 worker
…
  3 failed
  57 passed (22.9m)
```
The three failures were scenes pinned under the drones' own duties, which Task 5's station custody links moved; no task
since had run the whole capture suite (Task 13 ran the M2a captures):
- `c-alerts-custody` (`capture-m1-5.spec.ts`): no row `custody:5:1966` at Cut Off seed 3's tick 2200;
- `c-handover-4x` (`capture-m1-5.spec.ts`): T010's row at Valley Watch seed 3's tick 3879 no longer read
  `handing over · D11`;
- the labels (`capture.spec.ts`): no `UNHELD` label at Valley Watch seed 1's tick 2600. The HUD capture in the same file
  passed there while showing the wrong state: `2600: "11/12 held"`, where its comment wants the figure short.

**The scan behind the re-pins** (the controller's approval; a scratch script, not committed). Node's WASM build, stepped
every tick, reading the frame the app reads (`operatorTracks` and `custodyLinks`): a track is unheld while no link names
it, and held by handover alone while every link that names it is of kind 1.
- **Cut Off, seeds 1 to 6, unheld spells of 15 s or more:** one, seed 3's T005 from 1968 to 2413 (it was 1966 by the
  drones' duties). `alerts.test.ts` already pins its entry as `custody:5:1968`, active from 2068.
- **Valley Watch, seeds 1 to 6, handover-only ticks:** 9 in all. Seed 2: 5662 (T020, D33). Seed 3: 3883–3885 (T010, D11)
  and 8740 (T024, D13). Seed 5: 7664–7665 (T006, D27) and 11356–11357 (T026, D25). Seeds 1, 4 and 6: none.
- **Valley Watch seed 1, unheld spells before 4000:** one tick each at 247, 248, 313, 760, 1435, 1479, 2177, 2450 and
  2509; T010 at 2603–2605 and 3148–3152 (`unheld-scan.md` read the same at its sampled ticks).

So each scene keeps its seed. `c-alerts-custody` keeps tick 2200, inside the active span, with the key `custody:5:1968`.
`c-handover-4x` moves to 3884, the middle of 3883–3885. The labels and the HUD move to 2604, the middle of 2603–2605,
with their files renamed for the tick. Each keys on the custody picture or the custody alert, not on a log entry. The
four tests re-ran on the edits committed as `5239825` (test files only; the `dist` built from `e62ee2a`), 07:03–07:05:
4 passed (2.0 min). The HUD then logged `2604: "10/12 held"`, and the labels
test wrote its `UNHELD` crop.

**OD26's Valley Watch scenes, re-measured** by the same run's `d-five-seconds` (`web/captures/m1-5/d-five-seconds.json`,
06:48): T+01:00 `5/12 held · 7 untracked`, nothing flagged, the swarm in Highway corridor and North road; T+05:10
`11/12 held · 1 untracked`, nothing flagged, the swarm in Highway corridor, North road and Northwest spur. These are
M1.5d's answers ([`d-five-seconds.json`](../m1-5/d-five-seconds.json)), unchanged under the station's links. The capture
now also records the area labels it read. OD26's contested scene (`m2a-five-seconds.json`, 06:51) reads as
[`five-seconds-cut-off.md`](five-seconds-cut-off.md) gives it: `10/12 held · 2 untracked`, `Mesh 35/50 · 1 group out`,
`15 OUT` over `LAST 1:00`, the station 51.7 px outside the outline.

### The readability suite, 07:06–07:30
`READABILITY=1 npx playwright test -c playwright.lane.config.ts --grep @readability --workers=1`:
```
Running 11 tests using 1 worker
  ✓   1 … the reference scenes (9.5m)
  ✓   2 … a jump's named drones at the far tier … (56.2s)
  ✓   3 … hidden alerts over the whole run, with the cover fallback and without (10.1m)
  ✓   4 … changing figures update at a limited rate (26.1s)
  ✓   5 … the banner at both edges, never covered, and every text drawn in IBM Plex … (20.8s)
  ✓   6 … a card holds at least three facts per 100 px of its facts grid … (27.5s)
  ✓   7 … the slot maps as drawn … (808ms)
  ✓   8 … Imagery and the grid at 1366 × 630 … (46.4s)
  ✓   9 … Imagery and the grid at 1366 × 768 … (45.8s)
  ✓  10 … Imagery and the grid at 1600 × 900 … (46.5s)
  ✓  11 … MIL-STD-1472H, measured (reported, the attention words on a pill gated at 6:1 …) (23.8s)
  11 passed (24.5m)
```
- **The 120 reference scenes** (the 75 Valley Watch scenes and Task 13's three contested scenes, at five viewports and
  three modes): `overlaps`, `outside`, `underChrome`, `closePairs` and `hiddenHigh` 0; `minGapPx` 2; `smallestFontPx`
  12; `fewestFriendlyPx` 48 (floor 40), Task 13's figures.
- **The Imagery scenes**, nine at each viewport: every gated count 0; `fewestFriendlyPx` 76, 78 and 56; `sidesOffInk` 0.
- **The 1472H block:** the gated pair (the attention words on a pill at 6:1) passed. Held against hollow, drones 3.22:1
  in Relief and 3.24:1 in Imagery, tracks 4.12:1, both conforming, as Task 13 read them.

### The headed probe
Step 2, above: the kept run at 08:02–08:07 on `af9efa7` (4 passed), after two runs whose Cut Off rest baselines were
invalid. `af9efa7` and `6df9b60` change only the probe's wait for rest under `?at=`; the probe spec in the smoke suite's
`after` project passed again on each (26.0 and 27.4 s).

**The review's fix round** (`db8cc76`, probe `m2a-2`). The probe records `playback.target`, the tick it was asked to
play from, and `restAfterStartSeek`, its wait for the start seek under `?at=` (null without). `probe.spec.ts` runs the
light probe on Test Ridges as before (target 3000, no wait) and again with `at=360` (target 3600, a wait that ran and
rested at or past 3600): 2 passed, 56.4 s, headless. Two mutants were run, each restored from a copy. The rest wait
disabled failed the new test (`restAfterStartSeek` null). The call site playing 600 ticks early failed the old one
(`[2400, null]` against `[3000, null]`). The committed perf results above are probe `m2a-1`, from `af9efa7`, and carry
neither field. The re-pinned HUD and labels captures (`1c9d618`) now assert their scene's point: both are red moved back
to 2600, and 2 passed at 2604 (1.4 min).
