# M1.5b measurements: the close-out's recorded output

The output of the M1.5b close-out's commands (the M1.5b plan's Task 12), recorded on the desktop
when they ran and copied here line for line. The
[M1.5b release note](../../releases/m1-5b.md) cites this file for every figure that is not a test's.
It follows [M1.5a's record](measurements.md) in form.

- **Measured commit:** `048b519`. The desktop probe ran against `web/dist` built from it with the
  tracked tree clean, so both results record `buildCommit` `048b519`, with no `-dirty`. The probe
  version `m1-5b-1` was committed before that build (`561115e`).
- **When:** 2026-10-01, from 20:47 to 22:37 PDT (UTC−07:00); the timed runs from 22:29 to 22:36; Step 4,
  after the final review's fixes, from 23:32 to 23:55.
- **The machine:** the desktop of the M1 release note's "How it was measured": Intel(R) Core(TM)
  Ultra 7 265KF (20 cores), NVIDIA GeForce RTX 5070, Windows 11 Home 10.0.26200, the display at
  359 Hz.

**Timings vary between runs.** The times recorded here are the evidence for the times the note
quotes. Every other figure is deterministic, and the same command prints it again exactly: counts,
digests, fractions, bytes.

**How the output was run and shown.**
- Git Bash at the repository root unless a command says `cd web`, one command at a time.
- Long outputs are trimmed to the lines the note uses, and each trim says so.
- **Which tree each run used.**
  - The Rust and tool gates and the first WASM tick, 20:47–20:56: the working tree at `3b6beaf` with
    Task 12's first edits, none in Rust or the scenarios; `tools/` differed only in the probe
    table's printer, which no gate runs.
  - The web gates, the first smoke run, `@readability` and the captures, 20:56–21:35: a build made at
    20:55 from the working tree whose `web/src` equals `561115e`'s. The readability suite and the
    captures ran on specs equal to `4be5f2c`'s; the first smoke run, on its axe spec before the fix
    described below.
  - The second smoke run, 21:37: `4be5f2c`, built clean.
  - The timed runs, 22:29–22:36: `048b519`, built clean at 22:28. The commits after `4be5f2c` change
    a CI comment (`c2a88d0`) and the Tracks search's placeholder text (`048b519`).
  - Step 4, after the final review's fixes, 23:32–23:55: `0594532`, built clean at 23:33. The probe
    and the WASM tick did not run again; the bundle, the unit and smoke suites, axe and the
    readability suite did.

## The interference guard (the desktop's timed runs)

No other agent ran a heavy command in the window: the final reviewer was paused by a flag file
until the last timed run ended (22:36:22; the file was deleted at 22:36:43), and a plan agent ran
read-only commands. A loop logged the machine about every 1.5 s through every timed run: a
PowerShell script, `guard.ps1`, kept in the session's scratch directory and not committed. Its one
change between the runs is described below. It logged:
- the processor total, one 1-second `\Processor(_Total)\% Processor Time` sample;
- the cores each busy program used over the interval, this run's own marked `[own]` (Playwright's
  Chromium, whose path is under `ms-playwright`; the `@perf` runner and its children; the timed
  `wasm-tick.mjs`; the loop itself), and, from the second probe run on, a process new in the
  interval marked `+`, its CPU time counted in that interval;
- **"other"**, the share of the processor that is not this run's own: the total less its own cores;
- interfering processes: `cargo`, `rustc`, `skein`, `clippy-driver`, `wasm-pack`,
  `chrome-headless-shell`, `headless_shell` or `msedge` not this run's, or a Node process running
  Playwright that this run did not start.

**A run was kept only with no interfering process in its window and "other" never over 15 %.**
The untimed builds (`wasm-pack` for the Node package and the web, then `npm run build`) ended at
22:28:35, before the loop began.

### The headed probe: the first run, discarded
22:29:11–22:31:37. No interfering process, "other" 2.9 % on average over 94 samples, but over 15 %
three times:
```
2026-10-01 22:29:15 -07:00 cpu 25.2 % | other 22 % | powershell[own] 0.29, node[own] 0.22, steamwebhelper 0.1, node[own] 0.09, claude 0.06, explorer 0.05 | interfering: none
2026-10-01 22:29:40 -07:00 cpu 25.9 % | other 17 % | chrome[own] 1.17, chrome[own] 0.31, powershell[own] 0.27, ApplicationFrameHost 0.12, node 0.1, claude 0.08 | interfering: none
2026-10-01 22:29:41 -07:00 cpu 15.8 % | other 7 % | chrome[own] 1.17, powershell[own] 0.29, chrome[own] 0.27, SystemSettings 0.19, claude 0.1, steamwebhelper 0.07 | interfering: none
2026-10-01 22:31:02 -07:00 cpu 18.4 % | other 16 % | powershell[own] 0.26, explorer 0.11, steamwebhelper 0.09, chrome[own] 0.05, claude 0.04, node[own] 0.05 | interfering: none
```
This first form of the loop could not attribute a process new in its interval: its CPU time stayed
in "other". The 22:29:15 and 22:31:02 samples fall at the two launches of the probe's own browser
(the full run's, then the uncapped run's), so they are most likely those. The 22:29:40 sample is
not: Windows' Settings app (`SystemSettings`, `ApplicationFrameHost`) was busy in the full probe's
first minute, at 17 %. **Both results were discarded.** The script was then changed, in scratch
only, to count a new process's CPU time in the interval it appeared (marked `+`), and the probe ran
again.

### The headed probe: the second run, kept
Before, 22:32:31–22:32:48, trimmed to the processor columns:
```
2026-10-01 22:32:31 -07:00 cpu 3.1 % | other 2 %
2026-10-01 22:32:32 -07:00 cpu 4 % | other 3 %
2026-10-01 22:32:34 -07:00 cpu 4.6 % | other 3 %
2026-10-01 22:32:35 -07:00 cpu 1.5 % | other 0 %
2026-10-01 22:32:37 -07:00 cpu 2.4 % | other 1 %
2026-10-01 22:32:38 -07:00 cpu 1.7 % | other 1 %
2026-10-01 22:32:40 -07:00 cpu 5.5 % | other 4 %
2026-10-01 22:32:41 -07:00 cpu 3.2 % | other 2 %
2026-10-01 22:32:42 -07:00 cpu 7.5 % | other 6 %
2026-10-01 22:32:44 -07:00 cpu 5.8 % | other 5 %
2026-10-01 22:32:45 -07:00 cpu 2 % | other 1 %
2026-10-01 22:32:47 -07:00 cpu 12.2 % | other 11 %
2026-10-01 22:32:48 -07:00 cpu 5 % | other 4 %
```
The run, 22:32:49–22:35:14: 94 samples, "other" 2.1 % on average and 13 % at most, no interfering
process. Every tenth sample, and the two highest:
```
2026-10-01 22:32:50 -07:00 cpu 9.6 % | other 6 % | powershell[own] 0.24, node[own]+ 0.24, node 0.13, steamwebhelper 0.1, node[own]+ 0.1, claude 0.06 | interfering: none
2026-10-01 22:32:55 -07:00 cpu 25.8 % | other 13 % | chrome[own] 1.19, chrome[own] 0.96, powershell[own] 0.3, claude 0.1, OneDrive.Sync.Service 0.1, steamwebhelper 0.07 | interfering: none
2026-10-01 22:33:06 -07:00 cpu 16.8 % | other 3 % | chrome[own] 1.31, chrome[own] 1.17, powershell[own] 0.26, steamwebhelper 0.1, ChatGPT 0.08, steamwebhelper 0.07 | interfering: none
2026-10-01 22:33:21 -07:00 cpu 8.7 % | other 1 % | chrome[own] 0.87, chrome[own] 0.28, powershell[own] 0.26, claude 0.09, steamwebhelper 0.07, ChatGPT 0.06 | interfering: none
2026-10-01 22:33:37 -07:00 cpu 10.8 % | other 2 % | chrome[own] 0.88, chrome[own] 0.69, powershell[own] 0.27, steamwebhelper 0.09, steamwebhelper 0.06, ChatGPT 0.02 | interfering: none
2026-10-01 22:33:52 -07:00 cpu 12.5 % | other 7 % | chrome[own] 0.87, powershell[own] 0.24, steamwebhelper 0.09, claude 0.09, steamwebhelper 0.04, brave 0.02 | interfering: none
2026-10-01 22:34:07 -07:00 cpu 2.9 % | other 1 % | powershell[own] 0.25, chrome[own] 0.18, steamwebhelper 0.11, chrome[own] 0.04, steamwebhelper 0.03, DDPM.Subagent.User 0.03 | interfering: none
2026-10-01 22:34:23 -07:00 cpu 6.7 % | other 3 % | chrome[own] 0.32, chrome[own] 0.25, powershell[own] 0.25, steamwebhelper 0.09, steamwebhelper 0.05, ChatGPT 0.02 | interfering: none
2026-10-01 22:34:38 -07:00 cpu 12 % | other 10 % | powershell[own] 0.27, steamwebhelper 0.15, claude 0.09, chrome[own] 0.07, chrome[own] 0.04, node[own] 0.03 | interfering: none
2026-10-01 22:34:54 -07:00 cpu 23.2 % | other 1 % | chrome[own] 2.31, chrome[own] 1.93, powershell[own] 0.25, claude 0.07, node 0.04, steamwebhelper 0.03 | interfering: none
2026-10-01 22:35:09 -07:00 cpu 4.4 % | other 0 % | chrome[own] 0.75, powershell[own] 0.25, chrome[own] 0.03, steamwebhelper 0.03, claude 0.02, ChatGPT 0.01 | interfering: none
```
**No interfering process in the window, and "other" never over 15 %.**

### The WASM tick, three runs, 22:35:32–22:36:22
Back to back, after the probe, from the Node package built at 22:28 (`parity.sh`'s first line):

| Run | Window | Samples | "other": mean; most | Interfering |
|---|---|---|---|---|
| 1 | 22:35:32–22:35:49 | 13 | 2.1 %; 6 % | none |
| 2 | 22:35:49–22:36:05 | 12 | 2.2 %; 6 % | none |
| 3 | 22:36:05–22:36:22 | 12 | 1.5 %; 3 % | none |

The timed Node process held one core throughout (`node[own] 0.84–1.1`). All three were kept.

## Step 2: the standing gates

### The Rust and tool gates, 20:47–20:56
On the working tree at `3b6beaf` with Task 12's first edits, none in Rust, the scenarios or `tools/`
but the probe table's printer. Each with its exit status.

| Command | At | Result |
|---|---|---|
| `cargo fmt --all --check` | 20:47:15 | exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | 20:47:15 | exit 0 |
| `cargo test --workspace` | 20:47:16 | exit 0: the 23 `test result` lines sum to 430 passed, 0 failed, 2 ignored |
| `python tools/check_boundary.py` | 20:48:42 | `information boundary ok` |
| `bash tools/parity/parity.sh` | 20:48:42 | exit 0, 6 min 0 s; the eight lines below |
| `bash tools/metrics/summaries.sh --check`, then `git status --short docs/metrics` | 20:54:42 | exit 0; `git status` printed nothing |
| `cargo build --release -p skein-cli` | 20:55:37 | exit 0 |
| `./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80` | 20:55:37 | exit 0: `"mean": 0.8329614583333333`, `"threshold": 0.8`, `"passed": true` |
| `./target/release/skein check-contact --scenario scenarios/cut-off.json --seeds 20` | 20:55:59 | exit 0: on all 20 seeds `"silent_after_s": 4.9`, `"stayed_silent": true`, `"heard_again_s": 0.9`, `"longest_other_silent_s": 0.9`; `"passed": true` |
| `./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100` | 20:56:12 | exit 0: `"crossings": 100`, `"successes": 100`, `"handoffs": 0`, `"success_fraction": 1.0` |

`parity.sh`'s result lines:
```
parity ok: Test Ridges, 6000 ticks, final 8c74c8a38686876fc0243f9701ffef6f78e92df5bed2832a8b843d2be789c76b
parity ok: Straight Road, 6000 ticks, final 2ba41dbf0c6f1763cca8b816733b69a3c913d0997eb84b29119e910ead2be20a
parity ok: Valley Watch (M0) — Valley of Fire, NV, 12000 ticks, final 6d2180f55f63b78903a73f8ebefc800950f10e445ccdd7ceb71643bbbeb81f08
parity ok: Ridge Handoff, 4000 ticks, final 8c28703f3f038cbb2f263208b9cc011fddb1074bc1fdecd140f480b604cc4cd1
parity ok: Crossing, 6000 ticks, final 577721734cba6ed6b61b7df1da28c739f37a93348184e21ef54a58ba08ad7cb9
parity ok: Valley Watch — Valley of Fire, NV, 12000 ticks, final 4a21740ac922831e6cb84267dd092e73bcf8a8fc51665f054347bf6e9e90da3c
parity ok: Valley Watch (radio) — Valley of Fire, NV, 12000 ticks, final 61781a3ed846443dd8612820c0b795454dc00b25c0095e054e2e9319179feb33
parity ok: Cut Off — Valley of Fire, NV, 7200 ticks, final 756892962bb718166b3919d3d4676bbbb5f21dd6279887c9155eeb1d0b332896
```
The custody mean is M2a's keep-station figure (the [M2a engine release note](../../releases/m2a-radio-engine.md)),
since the merge with `main` (`99480c5`); M1.5a's 0.828374652777778 predates keep-station.

### The WASM tick: `node tools/perf/wasm-tick.mjs scenarios/valley-watch.json`
At 20:56:44, in the gates run, before the guard:
```
{"scenario":"Valley Watch — Valley of Fire, NV","ticks":12000,"meanTickMs":1.332921708333334,"worstWindowMs":1.9534379999999998,"snapshotBytes":254022,"snapshotMs":0.910070000000087,"loadSnapshotMs":0.6985599999999976,"peakTracks":13,"trailBytes":5808}
```
Under the guard, 22:35:32–22:36:22, three runs back to back (above), at `048b519`:
```
{"scenario":"Valley Watch — Valley of Fire, NV","ticks":12000,"meanTickMs":1.3752789916666668,"worstWindowMs":1.9649319999999988,"snapshotBytes":254022,"snapshotMs":0.8425500000001194,"loadSnapshotMs":0.6879899999999907,"peakTracks":13,"trailBytes":5808}
{"scenario":"Valley Watch — Valley of Fire, NV","ticks":12000,"meanTickMs":1.3658423333333327,"worstWindowMs":1.9709339999999997,"snapshotBytes":254022,"snapshotMs":0.8589700000000449,"loadSnapshotMs":0.6885699999998905,"peakTracks":13,"trailBytes":5808}
{"scenario":"Valley Watch — Valley of Fire, NV","ticks":12000,"meanTickMs":1.3754321166666672,"worstWindowMs":1.9987869999999999,"snapshotBytes":254022,"snapshotMs":0.8979699999999866,"loadSnapshotMs":0.7264400000000023,"peakTracks":13,"trailBytes":5808}
```
The median of the three, 1.3752 ms, is the note's: within the 3 ms budget. M2a's guarded median for
Valley Watch was 1.3137 ms in five rounds ([`wasm-tick.json`](../m2a/wasm-tick.json)), so the
station's ledger costs about 0.06 ms a tick (est.: two sessions, one machine). M1.5a's 1.4377 ms
predates M2a's engine.

The snapshot at the end of the run, 254,022 B, is M2a's 248,353 B
([`wasm-tick.json`](../m2a/wasm-tick.json), Valley Watch) plus the station's ledger, 5,669 B (2.28 %),
as Task 1 measured it on M1.5a's 245,061 B: 250,729 B, plus 5,668 B (2.31 %). `peakTracks` is the
most operator tracks at once (sampled every 100 ticks), and `trailBytes` the trail layer at the
run's end: 12 rows × 121 floats × 4 B = 5,808 B; at the peak's 13 rows it would be 6,292 B.

### The web gates
On the same working tree, 20:56:
```
cd web && npm run wasm                 → exit 0
cd web && npm run build                → exit 0
cd web && npm run lint                 → exit 0
cd web && npm run typecheck            → exit 0
cd web && npm test                     → Test Files  78 passed (78); Tests  682 passed (682)
```

### The smoke suite on one worker, 20:57:07–21:06:08
`cd web && PLAYWRIGHT_JSON_OUTPUT_NAME=… npx playwright test --workers=1 --reporter=list,json`:
```
Running 63 tests using 1 worker
…
  ✓  22 [chromium] › e2e\smoke.spec.ts:1437:1 › trails survive seeks: the trail… (8.2s)
  ✓  23 [chromium] › e2e\smoke.spec.ts:1507:1 › ] to a handoff pauses, selects … (19.6s)
  ✓  58 [chromium] › e2e\smoke.spec.ts:3120:1 › the cards: a track is named by … (17.5s)
  ✓  59 [chromium] › e2e\smoke.spec.ts:3244:1 › lists and instruments: F centre… (1.3m)
  ✓  60 [chromium] › e2e\smoke.spec.ts:3620:1 › the camera at its limits: pause… (58.0s)
  ✓  61 [chromium] › e2e\smoke.spec.ts:3729:1 › the laptop: the card takes the … (24.1s)
  ✘  62 [after] › e2e\a11y.spec.ts:61:1 › text contrast meets WCAG AA on the… (40.4s)
  ✓  63 [after] › e2e\probe.spec.ts:9:1 › the §8.2 probe runs in the page a… (20.8s)
…
  1 failed
  62 passed (9.0m)
```
Trimmed to M1.5b's six smoke tests and the `after` project. The one failure was the axe scene Task
12 added, the View-as track card: its first form pressed the rail's Tracks button on the open
Tracks list, which closes it. Fixed, the axe spec alone passed three times, in 21.2, 22.4 and
22.3 s (`npx playwright test e2e/a11y.spec.ts --no-deps --workers=1`); its log is under
[Axe](#axe-cd-web--npx-playwright-test-e2ea11yspects---no-deps).

The JSON reporter: 539,650 ms in all; the 61 `chromium` tests sum to 475,285 ms, and the `after`
project to 61,200 ms (axe 40.4 s, failing at its 20 s wait; the probe 20.8 s). M1.5b's six:
lists and instruments 78.3 s, the camera at its limits 58.0 s, the laptop 24.1 s, the jumps 19.6 s,
the cards 17.5 s, trails after a seek 8.2 s. Each test's `ciTimeout` was measured in its own task
(no `(est.)` figure is left in `smoke.spec.ts`); the lists test's 78.3 s here is 1.5 % over its
77.1 s, inside the timeout's 1.6× margin.

### CI's shards (pre-flight H6)
Split by count as `--project=chromium --fully-parallel --shard=i/2` splits it, in file order, with
the `after` specs on the second, the shards would take 171.1 s and 347.3 s here, the axe spec at its
22.4 s alone: about 18 and 33 min on CI at its factor of about 5.5, with the runner's setup. The
heavy tests sit at the file's end. The new split, from the times above:

| Shard | Its tests | Here | On CI at × 5.5, with setup |
|---|---|---|---|
| 1 | `--grep-invert @heavy --fully-parallel --shard=1/3`: 20 tests, `smoke.spec.ts:193` to `:1323` | 132.7 s | 12.1 + 1.6 = 13.7 min |
| 2 | `--grep-invert @heavy --fully-parallel --shard=2/3`: 20 tests, `:1400` to `:2215`; the unit checks; the `after` project (axe 22.4 s, the probe 20.8 s) | 68.7 + 43.2 = 111.9 s | 10.2 + 2.4 = 12.6 min |
| 3 | `--grep-invert @heavy --fully-parallel --shard=3/3`: 19 tests, `:2303` to `:3731` | 137.5 s | 12.6 + 1.6 = 14.2 min |
| 4 | `--grep @heavy`: lists and instruments, the camera at its limits | 136.3 s | 12.4 + 1.6 = 14.0 min |

The setup is the runner's checkout, toolchain, `npm ci`, WASM, build and browser install. In main's
run after PR #7 (`36908302787`) it took 1 min 31 s on shard 2 (18:38:19 to the smoke step at
18:39:50) and 2 min 21 s on shard 1, with the unit checks (18:38:16 to 18:40:37). The table adds
1.6 and 2.4 min, those times rounded up to the tenth, so its estimates err long by up to 0.1 min
(with 1.5 and 2.35 they read 13.6, 12.6, 14.1 and 13.9 min).

**Every test runs exactly once** (`--list`, on the tree with the tags, 21:1x):
```
$ L() { npx playwright test --list "$@" | grep '›' | sed 's/^ *//'; }
$ L > list-all.txt
$ L --project=chromium --grep-invert @heavy --fully-parallel --shard=1/3 --workers=1 > list-s1.txt
$ L --project=chromium --grep-invert @heavy --fully-parallel --shard=2/3 --workers=1 > list-s2.txt
$ L --project=after --no-deps --workers=1 > list-s2-after.txt
$ L --project=chromium --grep-invert @heavy --fully-parallel --shard=3/3 --workers=1 > list-s3.txt
$ L --project=chromium --grep @heavy --workers=1 > list-s4.txt
$ wc -l list-*.txt
   63 list-all.txt
   20 list-s1.txt
    2 list-s2-after.txt
   20 list-s2.txt
   19 list-s3.txt
    2 list-s4.txt
duplicates across shards: 0
in the full list but in no shard: 0
in a shard but not in the full list: 0
```

### The parity job's steps on CI
`gh run view 36908302787 --json jobs`, main's run after PR #7 (2026-10-01), the `parity` job's steps
(UTC), before the two 20-seed gates moved out of it:

| Step | Start | End | Took |
|---|---|---|---|
| The job | 18:38:18 | 19:07:38 | 29 min 20 s |
| Native vs WASM digests | 18:38:38 | 18:51:20 | 12 min 42 s |
| Committed metrics summaries are current | 18:51:20 | 18:53:38 | 2 min 18 s |
| The paired arms' readings | 18:53:38 | 18:53:38 | under 1 s |
| Ridge Handoff, 100 seeds | 18:53:38 | 18:53:47 | 9 s |
| Valley Watch custody over 20 seeds | 18:53:47 | 19:02:00 | 8 min 13 s |
| Cut Off, 20 seeds | 19:02:00 | 19:07:35 | 5 min 35 s |

The job now ends after Ridge Handoff, which that run reached 15 min 29 s after the job started:
**about 15.4 min (est.)**. Each gate now runs on its own runner after the checkout, the toolchain and
a release build of the CLI from its cache, which no CI run has timed yet, then 8 min 13 s (custody)
or 5 min 35 s (Cut Off), as there.

### The smoke suite again, on the committed tree, 21:37:34–21:47:18
At `4be5f2c` (Task 12's spec, CI and `CLAUDE.md` commits), its `dist` built clean (`grep -l 4be5f2c
dist/assets/*.js` finds the probe's chunk, and `-dirty` appears in no file), with the same command:
```
Running 63 tests using 1 worker
…
  63 passed (9.7m)
```
The owner's game (`deadlock`, about 5.2 cores, started at 21:37:38) ran through it, so its times are
not the shard estimate's: 582,186 ms in all, the `chromium` tests 526,288 ms and the `after` project
52,684 ms. M1.5b's six: lists and instruments 76.9 s, the camera at its limits 63.1 s, the laptop
34.5 s, the cards 20.7 s, the jumps 19.5 s, trails after a seek 8.2 s; axe 32.0 s, the probe 20.7 s.
By these times the four shards would take 15.3, 15.0, 15.6 and 14.4 min on CI at × 5.5.

### Axe: `cd web && npx playwright test e2e/a11y.spec.ts --no-deps`
Its log in the run above, at `4be5f2c` (the same counts as its three runs alone at 21:07–21:10):
```
{"scene":"map","checked":57,"unread":34,"violations":0}
{"scene":"jump notice","checked":7,"unread":0,"violations":0}
{"scene":"jump notice","structure":["button-name","aria-allowed-attr","aria-valid-attr-value","aria-allowed-role"],"violations":0}
{"scene":"drone selected","checked":103,"unread":37,"violations":0}
{"scene":"drone selected","structure":["definition-list","dlitem","button-name","aria-allowed-attr","aria-valid-attr-value","empty-heading"],"violations":0}
{"scene":"track selected","checked":98,"unread":35,"violations":0}
{"scene":"track selected","structure":["definition-list","dlitem","button-name","aria-allowed-attr","aria-valid-attr-value","empty-heading"],"violations":0}
{"scene":"Tracks list: a row selected, one hovered, a search","checked":41,"unread":0,"violations":0}
{"scene":"Drones list: a row selected, one hovered","checked":73,"unread":84,"violations":0}
{"scene":"Areas list","checked":20,"unread":0,"violations":0}
{"scene":"truth","checked":118,"unread":41,"violations":0}
{"scene":"keys list","checked":152,"unread":41,"violations":0}
{"scene":"replay chip","checked":9,"unread":0,"violations":0}
{"scene":"laptop, card in the list slot","checked":58,"unread":25,"violations":0}
{"scene":"View as: a track card, the drone's own record","checked":22,"unread":0,"violations":0}
```
Twelve states, 0 violations. The new scene, the View-as track card, checked 22, so its floor is 12
(ten under, as the file asks). The card scenes M1.5a floored at 31 and 32 check 103, 98, 118 and
58: the cards added text, and no floor fell. The unread counts vary by one or two between runs (text
over the canvas); the checked counts do not.

### The readability suite: `READABILITY=1 npx playwright test --grep @readability --workers=1`, 21:13:48–21:25:52
On the working tree with Task 12's spec edits. The six tests, and their JSON lines, trimmed where
marked:
```
{"summary":{"scenes":75,"overlaps":0,"outside":0,"underChrome":0,"minGapPx":2,"closePairs":0,"hiddenHigh":0,"smallestFontPx":12,"fewestFriendlyPx":75,"friendlyCoveredScenes":[…18 entries…], …}, "pinned":{"tick":2600,"track":"T1.22","custody":"10/12 held","breakdown":"1 unheld · 1 untracked", …},"decoder":{"node":"d1149119","browser":"d1149119"}}
  ✓  1 [chromium] › e2e\readability.spec.ts:310:1 › @readability the reference scenes (5.6m)
  ✓  2 [chromium] › e2e\readability.spec.ts:437:1 › @readability a jump's named drones at the far tier: … (F34, R13) (47.5s)
{"on":{"cover":true,"from":100,"to":12000,"ticks":120,"ticksWithHidden":0,"totalHidden":0,"hiddenAt":{},"overlaps":0,"closePairs":0,"minGapPx":2,"tiers":["mid"]},"off":{"cover":false,"from":100,"to":12000,"ticks":120,"ticksWithHidden":2,"totalHidden":2,"hiddenAt":{"300":1,"7200":1},"overlaps":0,"closePairs":0,"minGapPx":2,"tiers":["mid"]}}
  ✓  3 [chromium] › e2e\readability.spec.ts:466:1 › @readability hidden alerts over the whole run, with the cover fallback and without (4.6m)
{"limits":{"windowMs":5000,"clocks":21,"others":11},"tiers":[{"tier":"mid", … "byKind":{"clocks":{"changed":2,"most":11},"figures":{"changed":3,"most":4},"labels":{"changed":0,"most":0},"badges":{"changed":6,"most":3}}},{"tier":"near", … "byKind":{"clocks":{"changed":2,"most":15},"figures":{"changed":1,"most":2},"labels":{"changed":9,"most":4},"badges":{"changed":0,"most":0}}}]}
  ✓  4 [chromium] › e2e\readability.spec.ts:577:1 › @readability changing figures update at a limited rate (24.4s)
{"fontsFetchedBytes":88992,"fonts":{"files":["IBMPlexSans-Regular-Latin1-BUjEsRx4.woff2","IBMPlexSans-SemiBold-Latin1-CIhZjzyK.woff2","IBMPlexMono-Regular-Latin1-DYPusg7z.woff2","IBMPlexMono-SemiBold-Latin1-ChfWfxA6.woff2","IBMPlexSans-Regular-Greek-DUFCzuy2.woff2"],"transferBytes":88992,"bodyBytes":87492}}
  ✓  5 [chromium] › e2e\readability.spec.ts:663:1 › @readability the banner at both edges, never covered, and every text drawn in IBM Plex (OD10; design §4.2) (17.3s)
{"cardFactsPer100px":{"1600x900 drone":5.084745762711864,"1600x900 track":3.9603960396039604,"1366x768 drone":5.084745762711864,"1366x768 track":3.9603960396039604},"symbolsUnderOpaqueChrome":{"1600x900 drone":0,"1600x900 track":0,"1366x768 drone":0,"1366x768 track":0},"symbolsUnderControls":{"1600x900 drone":0,"1600x900 track":0,"1366x768 drone":0,"1366x768 track":0}}
  ✓  6 [chromium] › e2e\readability.spec.ts:739:1 › @readability a card holds at least three facts per 100 px of its facts grid; its labels keep clear; no symbol stands under an opaque instrument (notes §9 items 4, 9; CD2) (19.2s)
  6 passed (12.0m)
```
From `results.json`:
- the fewest friendly-colored pixels round a drone, by viewport: 82 (1280 × 720), 84
  (1366 × 768), 94 (1366 × 630), 75 (1600 × 900) and 80 (1920 × 1080), against a floor of 40;
- the drones the measure set aside, recorded and never gated (L19): 18, in 9 map scenes, under the
  docked list (9), the scale bar (6, four of them the pick), the zoom pair (2) and the lens bar (1);
- the jump scenes at the far tier, by viewport: 9, 9, 9, 11 and 11 labels; 0 overlapping, 0 closer
  than 2 px, 0 outside the visible stage or under the furniture; the least gap 4, 5, 5, 5 and 8 px;
- the text nodes whose fonts CDP read, all IBM Plex, and the banner's faults (none): 1600 × 900,
  104 on the map, 158 with a card, 198 with the keys list; 1366 × 630, 82, 100 and 140 (this run's;
  the run at `0594532` read 83 on the 1366 × 630 map);
- a card's facts per 100 px of its facts grid: the drone card 5.08 (six facts), the track card 3.96
  (eight), at both 1600 × 900 and 1366 × 768.

### Two contrast ratios: the footprint's ring and muted text
Computed from the committed tokens with `contrast.ts`'s WCAG 2.x formulas (`parseHex` and `toHex`
at :14–24, `over` at :27–33, `luminance` and `contrast` at :35–45), in a scratch Node script that
copies them:
- the ring: `FOOTPRINT_RING_ALPHA` 0.4 (`Footprint.tsx:31`), drawn as `premixed('selection', 0.4,
  'background')` (`Footprint.tsx:39`): `selection` #ffffff (`palette.ts:21`) over `background`
  #0b0f14 (`palette.ts:31`), against `terrainLit` #38424d (`palette.ts:40`);
- muted text: `--muted` #8593a1 (`app.css:29`) on `--panel` #121922 (`app.css:27`) and on
  `--panel-raised` #182230 (`app.css:54`).
```
ring = premixed('selection' #ffffff, 0.4, 'background' #0b0f14) = #6d6f72; on terrainLit #38424d: 2.0281305626191024
--muted #8593a1 on --panel #121922: 5.628086410490196
--muted #8593a1 on --panel-raised #182230: 5.102106354595013
```
Truncated: the ring 2.02:1, under WCAG's 3:1 for non-text; muted text 5.1–5.6:1, within WCAG AA's
4.5:1 and under MIL-STD-1472H's 6:1.

### The captures: `CAPTURE=1 npx playwright test --grep @capture --workers=1`, 21:26:37–21:35:46
On the working tree whose `web/` equals `4be5f2c`'s, against the build of 20:55:
```
Running 33 tests using 1 worker
…
  33 passed (9.0m)
```
Every M1c, M1d and M1.5a capture passed unchanged, and so did M1.5b's six (`b-track-card`,
`b-drone-card-factors`, `b-trails-4x`, `b-footprint`, `b-jump`, `b-search`): no test needed a fix
for the lists or the cards. `b-footprint` asserts `sceneStats.footprintLoops > 0` and
`sceneStats.footprintClipped` 0 before its shot.

## Step 3: the desktop

### The build and the bundle, 22:28
`cd web && npm run wasm && npm run build` at `048b519` with the tracked tree clean (the drafts of
this record and the note were untracked); the build's output, trimmed to the lines the note uses:
```
dist/assets/skein_wasm_bg-Dj9EKGXp.wasm                   711.95 kB │ gzip: 278.26 kB
dist/assets/index-B-8xhZrt.css                             26.49 kB │ gzip:   5.88 kB
dist/assets/ProbePanel-BlRoW40z.js                         24.15 kB │ gzip:   9.70 kB
dist/assets/index-BwsciVwZ.js                           1,347.79 kB │ gzip: 387.00 kB
```
Vite's own "gzip" column uses a different gzip setting and is not the figure the note quotes: the
budget is `gzip -c` at its default level, as M1's record has it. `grep -l 048b519 dist/assets/*.js`
finds the commit in the probe's chunk, and `grep -c 048b519-dirty dist/assets/*.js` counts 0 in every
file. Then Step 3's commands, at gzip's default level, with the fonts:
```
$ for f in dist/assets/index-*.js dist/assets/index-*.css; do printf '%s ' "$f"; gzip -c "$f" | wc -c; done
dist/assets/index-BwsciVwZ.js 382549
dist/assets/index-B-8xhZrt.css 5837
$ ls -l dist/assets/*.woff2 | awk '{s+=$5} END {print s}'
111888
$ gzip -c src/wasm/pkg/skein_wasm_bg.wasm | wc -c
273621
$ ls -l src/wasm/pkg/skein_wasm_bg.wasm
711955
$ npx vitest run src/budgets.test.ts --reporter=verbose --silent=false
fonts: 111888 B
context: 1179648 B
```
JS and CSS: 382,549 + 5,837 = **388,386 B**, against 404,732 (decimal kB, M1.5a's L10 ruling) and
M1.5a's 369,127 B (+19,259 B, 5.2 %). The WASM, gzipped, is 273,621 B against M1d's 216,323 B. The
same file built from `main` at `a89be16` (the M2a engine, before the merge), in a scratch copy
(`git archive a89be16 crates Cargo.toml Cargo.lock rust-toolchain.toml clippy.toml`, then
`wasm-pack build crates/skein-wasm --release --target web` with its own target directory), is
669,937 B, 258,661 B gzipped: M2a's engine added 42,338 B gzipped, and M1.5b's ledger 14,960 B
(5.7 %). Raw, 711,955 B, within the 1.5 MB budget.

### `cd web && PERF=1 npx playwright test --grep @perf --headed`, 22:32:49–22:35:14
The second run (the first is discarded above), against the `dist` built at `048b519`. Exit 0:
```
Running 2 tests using 1 worker
  ✓  1 [chromium] › e2e\perf.spec.ts:35:1 › @perf the §8.2 probe on Valley Watch (1.8m)
  ✓  2 [chromium] › e2e\perf.spec.ts:44:1 › @perf frame cost on Valley Watch, frames not held to the display (36.2s)
  2 passed (2.4m)
```
Its two results are committed unedited as [`b-desktop.json`](b-desktop.json) (`measuredAt`
`2026-10-02T05:32:57.263Z`, held to the display) and
[`b-desktop-uncapped.json`](b-desktop-uncapped.json) (`2026-10-02T05:34:43.799Z`, `light`, not held).
Both have `throttle.throttled: false` and `buildCommit` `048b519`. The table,
`node tools/perf/probe-table.mjs docs/perf/m1-5/a-desktop.json docs/perf/m1-5/b-desktop.json docs/perf/m1-5/b-desktop-uncapped.json`,
is in the release note.

**The samples behind the medians**, from the results (ms), against M1.5a's
[`a-desktop.json`](a-desktop.json). The discarded first run is not evidence, and its figures are not
given:

| Interaction (five each) | M1.5a | M1.5b |
|---|---|---|
| Select (a map click to its card) | 4.5, 3.5, 4.1, 3.6, 3.5 | 6.6, 4.5, 4.5, 4.2, 4.4 |
| Lens switch | 4.5, 2.1, 2.3, 8.3, 2.5 | 5.3, 2.7, 2.8, 7.4, 4.5 |
| Command | 3.7, 1.4, 2.6, 2.3, 1.2 | 3.4, 1.6, 2.8, 1.3, 2.1 |
| List row hovered, its ring drawn | — | 1.5, 3.2, 1.6, 2.4, 1.1 |
| List row clicked, its card shown | — | 7.4, 5.5, 6, 7, 5.5 |
| `]`, its notice shown | — | 3.2, 3.8, 4.7, 3.9, 3.2 |
| `]`, landed on its tick | — | 59.9, 34.3, 78, 67.6, 10.4 |
| `F` (Center on), its first frame moved | — | 4.9, 5, 4.7, 6.6, 4.1 |
| `F` (Center on), its last frame | — | 401, 404.2, 401.2, 405.9, 402.8 |

The samples are rounded to 0.1 ms here, as the probe's timer steps; the result files hold them
whole.

**Against M1.5a** (accepted as the cost of the cards and the lists; the causes are hypotheses, none
profiled):
- a regression: select, median 3.59 → 4.5 ms, worst 4.5 → 6.6 ms; likely the richer card a click
  mounts and the list's selected row scrolled into view;
- a regression: the lens switch, median 2.5 → 4.5 ms, worst 8.29 → 7.39 ms; likely the open list
  rebuilt for the new lens;
- small: frame work not held to the display, p95 0.2 → 0.4 ms (interval p95 0.7 → 0.79 ms); likely
  the trails, the footprint and the list's rows; held to the display, 0.3 ms at p95 as before;
- small: the store taking a frame, p95 0.1 → 0.19 ms; likely the trail layer it copies;
- small: layout shift over the visit, 0.052 → 0.0678 (while loading 0.0004, the budgeted figure);
  likely the probe's new card steps moving the stage's furniture.

Each M1.5a figure is in [`a-desktop.json`](a-desktop.json) and
[`a-desktop-uncapped.json`](a-desktop-uncapped.json); each M1.5b one in [`b-desktop.json`](b-desktop.json)
and [`b-desktop-uncapped.json`](b-desktop-uncapped.json). The jumps went from tick 3000 to 3330, 3348, 3845, 5442 and 5446, each target within the
look-ahead's reach when it was sent. Main §9 rule 8 bounds a camera move's duration: a move lasts
`FLY_MS`, 400 ms, from the frame that begins it. The probe times from the key, so its first frame
moved 4.89 ms after it (median; the response), and its last frame landed 402.8 ms after it (median;
405.89 at worst): the move, plus the first frame's start and up to one frame (2.8 ms here).

## Step 4: after the final review's fixes, at `0594532`

The final review's fix round (`5973554` to `0594532`: the card's focus rescue and Footprint
`aria-disabled`, the toast and refusals under View as, the list after a seek, a rename numbered 0,
"Meters", the search through `numberName`, the queried drone through `holders.ts`) touches none of
the probe's paths, so the timings above stand at `048b519` (the ruling recorded for M1.5b). These
commands ran again on 2026-10-01, at `0594532` with the tracked tree clean.

### The web gates at `0594532`
`cd web && npx tsc -p tsconfig.json && npx eslint . && npx vitest run`, trimmed to vitest's summary:
```
 Test Files  79 passed (79)
      Tests  690 passed (690)
```
682 at `048b519`, and eight new: the focus rescue's rule (`Panel.test.ts`), the toast and a refusal
across a lens switch (`store.test.ts`), a notice's track under each lens (`viewLens.test.ts`), the
list's read after a seek and its selected row (`ListPanel.test.ts`, a new file, two), a rename
numbered 0 (`timelineMath.test.ts`), the search's `T` forms (`search.test.ts`) and `askedHolder`
(`holders.test.ts`).

### The build and the bundle at `0594532`, 23:33
`cd web && npm run build` with the tracked tree clean (the docs edits stashed); the build's output,
trimmed to the lines the note uses:
```
dist/assets/skein_wasm_bg-Dj9EKGXp.wasm                   711.95 kB │ gzip: 278.26 kB
dist/assets/index-fiEQAYxt.css                             26.54 kB │ gzip:   5.88 kB
dist/assets/ProbePanel-BtINu3AU.js                         24.15 kB │ gzip:   9.70 kB
dist/assets/index-UFZFtrrd.js                           1,348.84 kB │ gzip: 387.29 kB
```
`grep -l 0594532 dist/assets/*.js` finds the commit in the probe's chunk, and `grep -c dirty` counts 0
in every file. Then:
```
$ for f in dist/assets/index-*.js dist/assets/index-*.css; do printf '%s ' "$f"; gzip -c "$f" | wc -c; done
dist/assets/index-UFZFtrrd.js 382838
dist/assets/index-fiEQAYxt.css 5843
$ gzip -c src/wasm/pkg/skein_wasm_bg.wasm | wc -c
273621
```
JS and CSS: 382,838 + 5,843 = **388,681 B**, against 404,732: +295 B over `048b519`'s 388,386 B, and
+301 B over Task 12's 388,380 B at `c2a88d0`. The WASM is unchanged, 273,621 B gzipped.

### The smoke suite at `0594532`, two workers, 23:33:48–23:42:13
`cd web && npx playwright test --workers=2`, both projects, against that `dist`; trimmed to the tests
the fixes changed and the summary:
```
  ✓  49 [chromium] › e2e\smoke.spec.ts:2668:1 › on a test world with no place on the earth the readout gives the tile’s own metres, and never throws (pre-flight H4) (446ms)
  ✓  58 [chromium] › e2e\smoke.spec.ts:3122:1 › the cards: … (22.1s)
  ✓  59 [chromium] › e2e\smoke.spec.ts:3278:1 › lists and instruments: … @heavy (1.3m)
  ✓  63 [after] › e2e\a11y.spec.ts:61:1 › text contrast meets WCAG AA on the running app: … (30.2s)
  63 passed (8.4m)
```
`the cards` now seeks with Show factors focused and with Center on focused on a track the picture
does not hold, and expects the card's heading focused each time, then presses `3` on Footprint and
expects the focus kept there. One worker alone, it took 22.8, 23.1 and 23.8 s (18.8 and 18.9 s
before). `lists and instruments` counts the frames from each of two seeks' landings to its rows (2
and 2 in a probe run here; under 8 passes) and checks the selected row in view in a 1600 × 520 list;
alone, 79.0, 79.8 and 81.2 s.

### Axe at `0594532`: `cd web && npx playwright test e2e/a11y.spec.ts --no-deps`
Its log in the run above (the counts were the same in its runs alone):
```
{"scene":"map","checked":57,"unread":34,"violations":0}
{"scene":"jump notice","checked":7,"unread":0,"violations":0}
{"scene":"jump notice","structure":["button-name","aria-allowed-attr","aria-valid-attr-value","aria-allowed-role"],"violations":0}
{"scene":"drone selected","checked":103,"unread":37,"violations":0}
{"scene":"drone selected","structure":["definition-list","dlitem","button-name","aria-allowed-attr","aria-valid-attr-value","empty-heading"],"violations":0}
{"scene":"track selected","checked":98,"unread":35,"violations":0}
{"scene":"track selected","structure":["definition-list","dlitem","button-name","aria-allowed-attr","aria-valid-attr-value","empty-heading"],"violations":0}
{"scene":"Tracks list: a row selected, one hovered, a search","checked":41,"unread":0,"violations":0}
{"scene":"Drones list: a row selected, one hovered","checked":73,"unread":84,"violations":0}
{"scene":"Areas list","checked":20,"unread":0,"violations":0}
{"scene":"truth","checked":118,"unread":41,"violations":0}
{"scene":"keys list","checked":152,"unread":41,"violations":0}
{"scene":"replay chip","checked":9,"unread":0,"violations":0}
{"scene":"laptop, card in the list slot","checked":58,"unread":25,"violations":0}
{"scene":"View as: a drone card, Footprint aria-disabled","checked":40,"unread":1,"violations":0}
{"scene":"View as: a drone card, Footprint aria-disabled","structure":["button-name","aria-allowed-attr","aria-valid-attr-value"],"violations":0}
{"scene":"View as: a track card, the drone's own record","checked":22,"unread":0,"violations":0}
```
Thirteen states, 0 violations. The new scene, the View-as drone card, checked 40, so its floor is 30;
its action bar, where Footprint carries `aria-pressed` and `aria-disabled` together, passes the
structure rules. Alone, the spec took 22.8, 23.3 and 23.25 s.

### The readability suite at `0594532`: `READABILITY=1 npx playwright test --grep @readability --workers=1`, 23:43:01–23:55:11
Against the same `dist`; trimmed to the summary fields the note uses and the six results:
```
{"summary":{"scenes":75,"overlaps":0,"outside":0,"underChrome":0,"minGapPx":2,"closePairs":0,"hiddenHigh":0,"smallestFontPx":12,"fewestFriendlyPx":75, …}}
{"cardFactsPer100px":{"1600x900 drone":5.084745762711864,"1600x900 track":3.9603960396039604,"1366x768 drone":5.084745762711864,"1366x768 track":3.9603960396039604}, …}
  6 passed (12.2m)
```
The same figures as at Task 12's run: 75 scenes with no overlap, nothing outside the visible stage
or under the furniture, the fewest friendly pixels round a drone 75, and the cards' 5.08 and 3.96
facts per 100 px.
