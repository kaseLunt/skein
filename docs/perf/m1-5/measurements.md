# M1.5a measurements: the close-out's recorded output

The output of the M1.5a close-out's commands (the M1.5a plan, Task 10, Steps 2–4), recorded on the
desktop when they ran and copied here line for line. The [M1.5a release note](../../releases/m1-5a.md)
cites this file for every figure that is not a test's.

- **Measured commit:** `984e54e`. The desktop probe ran against `web/dist` built from it with the
  tracked tree clean, so both results record `buildCommit` `984e54e`, with no `-dirty` (pre-flight
  M8). The probe version `m1-5a-1` was committed before that build (`eef23b0`, CD4).
- **When:** 2026-09-30, from 14:50 to 15:45 PDT (UTC−07:00).
- **The machine:** the desktop of the M1 release note's "How it was measured": Intel(R) Core(TM)
  Ultra 7 265KF (20 cores), NVIDIA GeForce RTX 5070, Windows 11 Home 10.0.26200, the display at
  359 Hz.

**Timings vary between runs.** The times recorded here are the evidence for the times the note
quotes. Every other figure is deterministic, and the same command prints it again exactly: counts,
digests, fractions, bytes.

**How the output was run and shown.**
- Git Bash at the repository root unless a command says `cd web`, one command at a time.
- Long outputs are trimmed to the lines the note uses, and each trim says so.
- **Which tree each run used.** `984e54e` was committed at 15:26.
  - The probe, the bundle's sizes, the second axe run and the web gates at 15:43 ran on `984e54e`:
    its clean build, or its checkout.
  - The earlier runs used the working tree just before that commit:
    - the Rust and tool gates at 14:50;
    - the first axe run at 14:55;
    - the smoke suite at 14:56;
    - the captures at 15:03;
    - `@readability` at 15:11;
    - the first WASM tick at 14:54.
  - That tree's `web/src`, `tools/` and every spec file equal `984e54e`'s, with three exceptions:
    - one timing comment in `readability.spec.ts`, "About 30 s here", which became "About 19 s here"
      at 15:25;
    - for the Rust and tool gates and the first axe run, the axe laptop scene's floor, 31, which
      became 32 at 14:56, before the smoke suite;
    - the build those runs served embedded `23a3eb1-dirty` as its build commit, where `984e54e`'s
      embeds `984e54e`.
  - `ci.yml` took its final form at 15:03, before the captures; no browser run reads it.
  - `CLAUDE.md`, the readability auditor and the roadmap carried the edits committed later in
    `b80cfe8`; no run reads them.
  - No Rust file changed on the branch, so the Rust results stand for `984e54e`.

## The interference guard (the desktop's timed runs)

Another agent works in a second worktree of this repository, and ran `cargo test` and `parity.sh`
during this window. So each timed run (the WASM tick and the headed probe) was bracketed by a
snapshot, and a loop logged the machine every 15 s. **A run with any `cargo`, `rustc`, `skein`,
`clippy-driver` or `wasm-pack` process, or an engine test binary, inside its window was discarded.**

The snapshot, in PowerShell: the time, the total processor time (five 1-second samples), the five
busiest programs over 5 s in cores, then the interfering processes:
```powershell
(Get-Counter '\Processor(_Total)\% Processor Time' -SampleInterval 1 -MaxSamples 5).CounterSamples | ForEach-Object { [math]::Round($_.CookedValue, 1) }
$a = Get-Process | Select-Object Id, ProcessName, CPU; Start-Sleep -Seconds 5; $b = Get-Process | Select-Object Id, ProcessName, CPU
$b | ForEach-Object { $p = $_; $o = $a | Where-Object Id -eq $p.Id; if ($o -and $p.CPU -and $o.CPU) { [pscustomobject]@{ Name = $p.ProcessName; Cores = [math]::Round(($p.CPU - $o.CPU) / 5, 2) } } } | Sort-Object Cores -Descending | Select-Object -First 5
Get-Process -Name cargo, rustc, skein, clippy-driver, wasm-pack -ErrorAction SilentlyContinue
```
The loop logged, every 15 s, one 1-second processor sample, the cores each busy program used over
the interval (the probe's own Chromium marked `[pw]`), and the interfering processes.

**The processor total includes the measured run itself.** The WASM tick holds one core (5 % of 20),
and the probe's Chromium up to 3.2 cores. Measured runs are judged by the processes around them. The
other programs (Explorer, Task Manager, a mouse jiggler, the owner's browsers, this session's agent)
used 0.5–1.4 cores in the snapshots: 1.5 of 20 cores busy was the controller's reading of the quiet
machine at 15:28.

### The WASM tick, 15:31

Before, 15:30:51–15:31:02:
```
19.1
12.6
21.5
12.7
16.3

Name       Cores
----       -----
chrome       0.5
explorer    0.28
Move Mouse  0.27
chrome      0.25
claude      0.12

interfering: none
```
After, 15:31:19–15:31:30:
```
10.9
9.8
6.5
10.6
9.2

Name       Cores
----       -----
Move Mouse  0.24
explorer    0.18
Taskmgr     0.08
Telegram    0.04
claude      0.03

interfering: none
```
The 15 s loop over the run (its first form, processor total and interfering processes only):
```
2026-09-30 15:30:45 -07:00 cpu 21.1 % interfering: none
2026-09-30 15:31:00 -07:00 cpu 16.1 % interfering: none
2026-09-30 15:31:15 -07:00 cpu 18.7 % interfering: none
2026-09-30 15:31:30 -07:00 cpu 14.8 % interfering: none
```
A `cargo` had run at 15:29:14 and a `cargo` and two `rustc` at 15:29:05–15:29:16; the run waited for
60 s without any (15:29:37–15:30:37).

### The headed probe: the first run, discarded

15:33:04–15:35:58. The loop saw the other worktree's `cargo test` start 8 s in, and its engine test
binaries use up to 14.39 cores:
```
2026-09-30 15:33:12 -07:00 cpu 18.1 % | explorer 0.24, Move Mouse 0.24, Taskmgr 0.08, node 0.07, claude 0.06, chrome 0.04 | interfering: cargo(48232) rustc(29584)
2026-09-30 15:33:45 -07:00 cpu 98.3 % | chrome[pw] 0.75, Move Mouse 0.21, explorer 0.14, Taskmgr 0.07, node 0.06, chrome 0.02 | interfering: skein(18692)
2026-09-30 15:33:59 -07:00 cpu 43.5 % | skein 14.39, chrome[pw] 3.03, Move Mouse 0.53, explorer 0.46, claude 0.1, logioptionsplus_agent 0.08 | interfering: skein(18692)
```
Its light run also failed its throttle check ("at rest afterwards 31 ms > 1.5 × 17.1 ms before").
**Both results were discarded.** The run waited for 120 s without an interfering process or engine
binary; the other worktree's `parity.sh` ran in between (`wasm-pack` at 15:36:36, its Node WASM runs
at about one core until 15:39:26).

### The headed probe: the second run, kept

Before, 15:40:12–15:40:23:
```
12.4
17
6.1
7.6
10.6

Name       Cores
----       -----
explorer    0.22
Move Mouse   0.2
Taskmgr     0.06
node        0.03
ChatGPT     0.02

interfering: none
```
The loop over the run:
```
2026-09-30 15:40:09 -07:00 cpu 8.4 % | Move Mouse 0.28, explorer 0.21, claude 0.11, node 0.06, Taskmgr 0.06, chrome 0.03 | interfering: none
2026-09-30 15:40:23 -07:00 cpu 10 % | Move Mouse 0.21, explorer 0.2, brave 0.1, Taskmgr 0.07, claude 0.05, node 0.05 | interfering: none
2026-09-30 15:40:37 -07:00 cpu 28.6 % | Move Mouse 0.27, explorer 0.24, sqlservr 0.1, Taskmgr 0.08, claude 0.08, node 0.06 | interfering: none
2026-09-30 15:40:52 -07:00 cpu 11 % | chrome[pw] 2.05, Move Mouse 0.26, explorer 0.22, brave 0.09, Taskmgr 0.07, chrome 0.06 | interfering: none
2026-09-30 15:41:06 -07:00 cpu 17.4 % | chrome[pw] 0.88, Move Mouse 0.26, explorer 0.22, brave 0.08, Taskmgr 0.07, claude 0.07 | interfering: none
2026-09-30 15:41:20 -07:00 cpu 10.2 % | chrome[pw] 1.39, Move Mouse 0.26, explorer 0.23, Taskmgr 0.07, claude 0.05, brave 0.05 | interfering: none
2026-09-30 15:41:34 -07:00 cpu 16.2 % | chrome[pw] 0.79, explorer 0.23, Move Mouse 0.21, brave 0.08, Taskmgr 0.07, claude 0.06 | interfering: none
2026-09-30 15:41:48 -07:00 cpu 12.7 % | Move Mouse 0.26, explorer 0.21, sqlservr 0.11, Taskmgr 0.08, brave 0.08, claude 0.07 | interfering: none
2026-09-30 15:42:03 -07:00 cpu 10.5 % | chrome[pw] 3.22, Move Mouse 0.23, explorer 0.19, claude 0.11, Taskmgr 0.08, node 0.06 | interfering: none
2026-09-30 15:42:17 -07:00 cpu 7.9 % | chrome[pw] 0.71, Move Mouse 0.23, explorer 0.19, brave 0.1, claude 0.07, Taskmgr 0.07 | interfering: none
2026-09-30 15:42:31 -07:00 cpu 12.3 % | Move Mouse 0.19, explorer 0.18, claude 0.07, Taskmgr 0.07, chrome 0.04, ChatGPT 0.04 | interfering: none
```
The 28.6 % at 15:40:37 is the probe's own Chromium starting (a process new in that interval is not
in the per-program list). After, 15:42:22–15:42:33:
```
9
9
5.2
7
5.1

Name       Cores
----       -----
Move Mouse  0.24
explorer     0.2
claude      0.09
brave       0.09
Taskmgr     0.07

interfering: none
```
**No interfering process in the window.**

## Step 2: the standing gates

### The Rust and tool gates, 14:50–14:55
Each with its exit status and wall time.

| Command | At | Result |
|---|---|---|
| `cargo fmt --all --check` | 14:50:07 | exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | 14:50:07 | exit 0 |
| `cargo test --workspace` | 14:50:09 | exit 0: the `test result` lines sum to 274 passed, 0 failed, 2 ignored |
| `python tools/check_boundary.py` | 14:51:09 | `information boundary ok` |
| `bash tools/parity/parity.sh` | 14:51:09 | exit 0, 156.238 s; the six lines below |
| `bash tools/metrics/summaries.sh --check`, then `git status --short docs/metrics` | 14:53:46 | exit 0; `git status` printed nothing |
| `cargo build --release -p skein-cli` | 14:54:06 | exit 0 |
| `./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80` | 14:54:06 | exit 0: `"mean": 0.828374652777778`, `"passed": true` (seeds 1–20 as the M1 record) |
| `./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100` | 14:54:29 | exit 0: 100 crossings, 100 successes, 49 handoffs, 49 in time, `"success_fraction": 1.0` |
| `cd tools/terrain && python -m unittest test_build_tile -v` | 14:54:47 | `Ran 14 tests`, `OK` |

`parity.sh`'s result lines:
```
parity ok: Test Ridges, 6000 ticks, final 4ae4f7ecf7ff3b9a3fc152cd705315de71534b6b9007fce6a607c632235dec41
parity ok: Straight Road, 6000 ticks, final dc51b6a653f2a88160e05fb91c89fef5637d903a7f5345479f8c88896c870084
parity ok: Valley Watch (M0) — Valley of Fire, NV, 12000 ticks, final 90eae601015cbb1076fb7eb6b98e30c0589ddbd5ac878e11ca41349a6e382843
parity ok: Ridge Handoff, 4000 ticks, final 0b102f148e4b53920e50cada57769716ff80bc1be20dca498f426ba2778506a1
parity ok: Crossing, 6000 ticks, final 3281802874f1f5097c5229764edc6cf334e6c632330e3e705bb1e3f0d59d4e22
parity ok: Valley Watch — Valley of Fire, NV, 12000 ticks, final 5b1782acef013ef8a2b14b5fcf87d1dfba90af93f7f494d815c708611407dac4
```
The six final digests are the M1 record's.

### The WASM tick: `node tools/perf/wasm-tick.mjs scenarios/valley-watch.json`
Three runs. The one at 15:31 is the note's, under the guard above:
```
{"scenario":"Valley Watch — Valley of Fire, NV","ticks":12000,"meanTickMs":1.4377396333333332,"worstWindowMs":1.9498790000000008,"snapshotBytes":245061,"snapshotMs":1.062880000000223,"loadSnapshotMs":0.8079399999998713}
```
- 14:54:30, in the gates run, before the guard: `"meanTickMs":1.4218798833333333`,
  `"worstWindowMs":1.9784400000000004`, `"snapshotBytes":245061`.
- 15:44:42–15:45:03, after the probe, with snapshots before and after showing no interfering
  process (the 15 s loop had stopped): `"meanTickMs":1.7179121750000002`,
  `"worstWindowMs":2.051769000000022`, `"snapshotBytes":245061`.

M1 recorded 1.241306625 ms on 2026-09-28 (`docs/perf/m1/measurements.md`). The engine is unchanged
(the parity digests above are M1's), so the spread, 1.4218 to 1.7179 ms today, is the machine's.
Every run is within the 3 ms budget.

### The web gates at `984e54e`, 15:43–15:44
```
cd web && npm run lint                 → exit 0
cd web && npm run typecheck            → exit 0
cd web && npm test                     → Test Files  64 passed (64); Tests  534 passed (534)
cd web && npx vitest run src/budgets.test.ts --reporter=verbose --silent=false
fonts: 111888 B
context: 1179648 B
```

### The build and the bundle, 15:26
`cd web && npm run wasm && npm run build` at `984e54e` with the tracked tree clean; the build's
output, trimmed to the lines the note uses:
```
dist/assets/skein_wasm_bg-C3Vp9VcH.wasm                   552.39 kB │ gzip: 219.63 kB
dist/assets/index-BHURClWi.css                             20.47 kB │ gzip:   4.87 kB
dist/assets/ProbePanel-BPbKMFZC.js                         20.51 kB │ gzip:   8.54 kB
dist/assets/index-zJAZgCYO.js                           1,298.34 kB │ gzip: 368.55 kB
```
`grep -l 984e54e dist/assets/*.js` finds the commit in the probe's chunk, and
`grep -c 984e54e-dirty dist/assets/*.js` counts 0 in every file. Then Step 3's command, at gzip's
default level, with the fonts and the WASM:
```
$ for f in dist/assets/index-*.js dist/assets/index-*.css; do printf '%s ' "$f"; gzip -c "$f" | wc -c; done
dist/assets/index-zJAZgCYO.js 364274
dist/assets/index-BHURClWi.css 4853
$ ls -l dist/assets/*.woff2 | awk '{s+=$5} END {print s}'
111888
$ gzip -c dist/assets/*.wasm | wc -c
216323
```
JS and CSS: 364,274 + 4,853 = **369,127 B**, against 405,932 (354,732 + 51,200) or 404,732 in
decimal units (pre-flight L10). The base, M1d's, was 351,673 + 3,059 = 354,732 (build notes §8).

### The smoke suite on one worker, 14:56:50–15:02:24
`cd web && PLAYWRIGHT_JSON_OUTPUT_NAME=… npx playwright test --workers=1 --reporter=list,json`, at
the working tree just before `984e54e` (above: only the `readability.spec.ts` comment differed):
```
Running 57 tests using 1 worker
…
  57 passed (5.6m)
```
The JSON reporter: 333,605 ms in all; the tests sum to 293,571 ms in the `chromium` project (55
smoke tests) and 36,870 ms in `after` (axe 16,489 ms, the probe 20,381 ms). The slowest: 21.1 s
(`smoke.spec.ts:729`), 20.4 s (the probe), 19.5 s (`:351`), 18.8 s (`:1191`), 17.0 s (`:995`),
16.7 s (`:2547`), 16.5 s (axe). Split as `--project=chromium --fully-parallel --shard=i/2` splits it
(28 then 27 smoke tests, in file order), with the `after` specs on the second: 161.0 s and 169.5 s.
At CI's factor of about 5.5 (frames drawn in software), 30.3 min on one runner, or 14.8 and 15.5
min on two.

### Axe: `cd web && npx playwright test e2e/a11y.spec.ts --no-deps`
Its first run, at 14:55 (at `23a3eb1` with Task 10's edits), set the laptop scene's floor:
```
{"scene":"map","checked":18,"unread":33,"violations":0}
{"scene":"jump notice","checked":7,"unread":0,"violations":0}
{"scene":"drone selected","checked":47,"unread":35,"violations":0}
{"scene":"track selected","checked":45,"unread":33,"violations":0}
{"scene":"truth","checked":45,"unread":38,"violations":0}
{"scene":"keys list","checked":76,"unread":38,"violations":0}
{"scene":"replay chip","checked":9,"unread":0,"violations":0}
{"scene":"laptop, card in the list slot","checked":42,"unread":34,"violations":0}
  ✓  1 [after] › e2e\a11y.spec.ts:56:1 › text contrast meets WCAG AA on the running app: … (17.1s)
```
The smoke run above logged the same checked counts and 0 violations. At `984e54e`, 15:27 (with the
probe spec, `--workers=1`), it passed in 17.2 s: its last two scenes read `"checked":9` and
`"checked":42`, with 0 violations. The unread counts vary by one or two between runs (text over the
canvas); the checked counts do not.

### The readability suite: `READABILITY=1 npx playwright test --grep @readability --workers=1`, 15:11–15:24
On the working tree just before `984e54e` (only its own timing comment differed). Its four JSON lines,
trimmed where marked:
```
{"summary":{"scenes":75,"overlaps":0,"outside":0,"underChrome":0,"minGapPx":2,"closePairs":0,"hiddenHigh":0,"smallestFontPx":12,"fewestFriendlyPx":47,"fewestLabels":6},"pinned":{"tick":4200,"track":"T12.28","custody":"10/12 held","breakdown":"1 unheld · 1 untracked", …},"decoder":{"node":"b97e04f9","browser":"b97e04f9"}}
  ✓  1 [chromium] › e2e\readability.spec.ts:250:1 › @readability the reference scenes (7.9m)
{"on":{"cover":true,"from":100,"to":12000,"ticks":120,"ticksWithHidden":0,"totalHidden":0,"hiddenAt":{},"overlaps":0,"closePairs":0,"minGapPx":2,"tiers":["mid"]},"off":{"cover":false,"from":100,"to":12000,"ticks":120,"ticksWithHidden":12,"totalHidden":13, …}}
  ✓  2 [chromium] › e2e\readability.spec.ts:359:1 › @readability hidden alerts over the whole run, with the cover fallback and without (5.0m)
{"limits":{"windowMs":5000,"clocks":21,"others":11},"tiers":[{"tier":"mid", … "byKind":{"clocks":{"changed":2,"most":11},"figures":{"changed":2,"most":2},"labels":{"changed":1,"most":2},"badges":{"changed":6,"most":4}}},{"tier":"near", … "byKind":{"clocks":{"changed":2,"most":14},"figures":{"changed":1,"most":2},"labels":{"changed":13,"most":7},"badges":{"changed":0,"most":0}}}]}
  ✓  3 [chromium] › e2e\readability.spec.ts:470:1 › @readability changing figures update at a limited rate (25.7s)
{"fontsFetchedBytes":88992,"fonts":{"files":["IBMPlexSans-Regular-Latin1-BUjEsRx4.woff2","IBMPlexSans-SemiBold-Latin1-CIhZjzyK.woff2","IBMPlexMono-Regular-Latin1-DYPusg7z.woff2","IBMPlexMono-SemiBold-Latin1-ChfWfxA6.woff2","IBMPlexSans-Regular-Greek-DUFCzuy2.woff2"],"transferBytes":88992,"bodyBytes":87492}}
  ✓  4 [chromium] › e2e\readability.spec.ts:556:1 › @readability the banner at both edges, never covered, and every text drawn in IBM Plex (OD10; design §4.2) (19.0s)
  4 passed (13.7m)
```
From `results.json`, the text nodes whose fonts CDP read, all IBM Plex, and the banner faults (none):
1600 × 900, 67 on the map, 109 with a card, 145 with the keys list; 1366 × 630, 44, 87 and 123. The
fewest friendly-coloured pixels round a drone, by viewport: 47 (1280 × 720), 56 (1366 × 768), 54
(1366 × 630), 56 (1600 × 900) and 48 (1920 × 1080), against a floor of 40.

### The captures: `CAPTURE=1 npx playwright test --grep @capture --workers=1`, 15:03–15:11
On the working tree just before `984e54e`: its code, specs and build equal `984e54e`'s but for the
`readability.spec.ts` comment and the embedded build commit (above).
```
Running 27 tests using 1 worker
…
  27 passed (7.7m)
```
Every M1c, M1d and M1.5a capture passed unchanged: no test needed a fix for the frame.

### A truth name over a yellow line (CD5), 15:12
A scratch script in the session's scratchpad, not committed, repeats `capture.spec.ts`'s "Truth lens
up close" steps: Valley Watch seed 1, tick 3100, 1600 × 900, Truth, zoomed about V1's ghost to
0.522 m per px. It then screenshots each `.label.truth` box at 1:1 and classes its pixels. Two
rounded corners of 2 px each are left out. The pixels are:
- the ink, the brightest pixel;
- the pill over the yellow line, the lightest pixel whose red and green each exceed its blue by 12
  or more, which the blue-grey text never does;
- the pill over plain ground, the median of the dark pixels.

WCAG contrast of the ink against each:
```
V1 (its pill over T15.0's yellow line): ink (138, 147, 158), pill over the line (40, 39, 27): 4.83:1; over plain ground 5.85:1
V6 (beside T15.0, over its line):        ink (138, 147, 158), pill over the line (44, 43, 27): 4.59:1; over plain ground 5.73:1
```
The glyphs' core reaches the token `--truth` (#8a939e) exactly. On the tokens alone (the 85 % pill
over full-strength track yellow) the ratio is 4.60:1. M1d's re-audit measured V1 at 4.47:1.

## Step 3: the desktop probe

### `cd web && PERF=1 npx playwright test --grep @perf --headed`, 15:40:23–15:42:21
Against the `dist` built at `984e54e`, which was not rebuilt. Exit 0:
```
Running 2 tests using 1 worker
  ✓  1 [chromium] › e2e\perf.spec.ts:35:1 › @perf the §8.2 probe on Valley Watch (1.3m)
  ✓  2 [chromium] › e2e\perf.spec.ts:44:1 › @perf frame cost on Valley Watch, frames not held to the display (40.0s)
  2 passed (2.0m)
```
Its two results are committed unedited as [`a-desktop.json`](a-desktop.json) (`measuredAt`
`2026-09-30T22:40:31.833Z`, held to the display) and
[`a-desktop-uncapped.json`](a-desktop-uncapped.json) (`2026-09-30T22:41:47.414Z`, `light`, not held).
Both have `throttle.throttled: false` and `buildCommit` `984e54e`. The table,
`node tools/perf/probe-table.mjs docs/perf/m1-5/a-desktop.json docs/perf/m1-5/a-desktop-uncapped.json`,
is in the release note.

### R5 at the fit: the zoom-out, the fit's clamp and the pan (pre-flight M7)
The camera never shows the canvas past the context ring (R5). The inputs:
- **The canvas,** from the `frameLayout` tests (`layout.test.ts`): 1552 × 744 at 1600 × 900,
  1318 × 612 at 1366 × 768, and 1318 × 490 at 1366 × 630. By the same frame, 1232 × 564 at
  1280 × 720 and 1872 × 924 at 1920 × 1080.
- **The fit** (`fitPose`, `cameraMath.ts`): the 10,230 m tile over the smaller of two spans:
  - the canvas less 48 px across (`FIT_INSET`, 24 px each side);
  - the canvas less 80 px down (56 px for the lens bar's row, 24 px at the bottom).
- **The ring** (`ringSquare`; `contextRing.test.ts` pins it at −10,225 to 20,455 m on both axes):
  30,680 m across, 15,340 m each side of the tile's centre.
- **The farthest zoom-out** (`ringMaxMpp`): 30,680 m over the canvas's longer side.
- **The clamp and the pan:** the fit's metres per px are the smaller of the two, the clamp. The canvas
  is centred east–west on the tile, so the pan each way east–west is (15,340 − half the canvas × the
  fit's m/px) m.

The arithmetic, in Python:
```
1600 x 900: canvas 1552 x 744; fit asks 10230/664 = 15.406626506024097; the ring allows 30680/1552 = 19.7680412371134; zoom-out 1.2830869385575072; pan each way at the fit 3384.4578313253005 m = 219.67546432062557 px
1366 x 768: canvas 1318 x 612; fit asks 10230/532 = 19.229323308270676; the ring allows 30680/1318 = 23.277693474962064; zoom-out 1.2105310780723186; pan each way at the fit 2667.875939849624 m = 138.73998044965788 px
1366 x 630: canvas 1318 x 490; fit asks 10230/410 = 24.951219512195124; the ring allows 30680/1318 = 23.277693474962064; zoom-out 1.0; pan each way at the fit 0.0 m = 0.0 px
1280 x 720: canvas 1232 x 564; fit asks 10230/484 = 21.136363636363637; the ring allows 30680/1232 = 24.9025974025974; zoom-out 1.1781874039938556; pan each way at the fit 2320.0 m = 109.76344086021506 px
1920 x 1080: canvas 1872 x 924; fit asks 10230/844 = 12.12085308056872; the ring allows 30680/1872 = 16.38888888888889; zoom-out 1.352123384381449; pan each way at the fit 3994.8815165876786 m = 329.58748778103626 px
```
Truncated, as the note gives them:
- **The zoom-out:** 1.28 (1600 × 900), 1.21 (1366 × 768), 1 (1366 × 630), 1.17 (1280 × 720) and
  1.35 (1920 × 1080). `contextRing.test.ts` pins the same five rounded to two places, so 1280 × 720
  reads 1.18 there.
- **The clamp at 1366 × 630:** the fit asks 24.95 m per px and gets 23.27.
- **The pan east–west at the fit:** 219 px at 1600 × 900, 138 px at 1366 × 768 and 0 px at
  1366 × 630.
  - The two Task 2 smoke tests the clamp touched are commented with it (`smoke.spec.ts`, "the map
    under the docked card" and "a resize across 1500 px and 720 px").
  - North–south the canvas has more room, and zooming in widens the pan everywhere.

### The ring's edges in 3D (`contextRing.test.ts`)
`cd web && npx vitest run src/scene/contextRing.test.ts --reporter=verbose --silent=false`, 2026-09-30.
Two of its logged lines, each under its test's name:
```
stdout | src/scene/contextRing.test.ts > the context ring (design §4.4 TR6, F13) > on Valley of Fire the ring's edge and the tile's drawn edge part by far less than a skirt: each skirt closes the gap its edge leaves
the ring's edge and the tile's drawn edge part by up to 52.1 m

stdout | src/scene/contextRing.test.ts > the context ring (design §4.4 TR6, F13) > in 3D the ring's lip never hides the boundary: at every post the loop rides LIFT_M over the higher of the tile's ground and the ring's own edge (CD7)
the loop rides the ring's lip at 4312 of 8184 post ends, by 1.1 m (median), 6.9 m (p95), 20.2 m at most
```

### The assets' sizes
```
$ ls -l scenarios/tiles/valley-of-fire/height.u16 scenarios/tiles/valley-of-fire/context.u16
-rw-r--r-- 1 kasel 197611 1179648 Sep 30 10:02 scenarios/tiles/valley-of-fire/context.u16
-rw-r--r-- 1 kasel 197611 2097152 Sep 24 14:18 scenarios/tiles/valley-of-fire/height.u16
```
