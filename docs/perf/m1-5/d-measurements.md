# M1.5d measurements: the close's recorded output

The output of the M1.5d close's commands (the M1.5d plan's Task 11), recorded on the desktop as they ran and copied
here line for line. M1.5d's release note cites this file for every figure that is not a test's. It follows
[M1.5c's record](c-measurements.md) in form, and adds two sections M1.5c's lacked: the headless browser's slowdown
under Windows' execution-speed throttling, and the CI-to-local ratio measured from matched tests.

- **Measured commit:** `92b6f99`, the head of `m1-5d-imagery` (Task 10's fix round `0a5855a`, then the readability
  auditor's prompt). `web/dist` was built from it at 00:04:55 with the tracked tree clean, so both probe results
  record `buildCommit` `92b6f99`, with no `-dirty`. Every browser run below used that one build.
- **When:** 2026-10-07 23:49 to 2026-10-08 02:16, PDT (UTC−07:00).
- **The machine:** the desktop of the M1 release note's "How it was measured": Intel(R) Core(TM) Ultra 7 265KF (20
  cores: 8 performance, 12 efficiency), NVIDIA GeForce RTX 5070, Windows 11 Home 10.0.26200. **The display ran at
  60 Hz** for this close: the probe's frame interval at rest is 16.7 ms (M1.5a to M1.5c measured 359 Hz, 2.79 ms).
- **A quiet machine**, by the guard below: no other agent ran, and no `cargo`, `rustc`, `skein`, `clippy-driver` or
  `wasm-pack` process ran in any timed window. The background was about 1.3 cores of the 20.

**Timings vary between runs.** The times recorded here are the evidence for the times the note quotes. Every other
figure is deterministic, and the same command prints it again exactly: counts, digests, fractions, bytes.

**How the output was run and shown.**
- Git Bash at the repository root unless a command says `cd web`, one command at a time.
- Cargo built into the main checkout's own `target/`, so `summaries.sh` found `./target/release/skein` without a copy.
- Headless browser runs used a scratch Playwright config, not committed: the repository's config with port 5297 in
  place of 5190 (`npm run smoke` alone used the repository's config, on 5190, as the brief asks). The headed probe
  used the same scratch config.
- Long outputs are trimmed to the lines the note uses, and each trim says so.
- Figures are quoted as measured, or truncated, never rounded up.
- **Which tree each run used.**
  - Every gate, the smoke and readability suites, axe, the probe and every timed run, quiet or loaded, 23:49–01:44:
    `92b6f99` with the tracked tree clean.
  - Then this task's test edits: the five-second capture (Step 1, 01:46) and the captures (Step 6, 01:47) ran on the
    edited `capture-m1-5.spec.ts`. The moved tests' runs (Step 5, 02:04–02:10) ran on the committed `smoke.spec.ts`,
    but for one stray comment line removed after them; the final `--list` check (02:16) on the committed file.
  - No app code changed, so every browser run used the one `dist` built at 00:04:55.

## The interference guard (the timed runs)

A PowerShell loop (a script in the session's scratch directory, not committed) logged the machine about every 2 s
from 23:49 to the last run:
- the processor total, one 1-second `\Processor(_Total)\% Processor Time` sample;
- each busy program's cores over the interval, this run's own marked `[own]` (Playwright's browsers, the Node
  processes running Playwright, Vite or the timed script, the loop itself and the QoS watcher);
- "other", the total less this run's own cores;
- any `cargo`, `rustc`, `skein`, `clippy-driver` or `wasm-pack` process (interfering).

**No interfering process appeared in any timed window.** The programs not this run's, named in the samples, held
about 1.3 cores on average in every window, and 2.9 at most: a language server of the controller's session (about
one core throughout), Docker's backend (up to one core), Explorer, a mouse jiggler and the owner's browser. One
sample read 3.9 (01:01:24), but its short interval overstated every process: it read this run's browser at 20.8
cores of 20.

| Window | Run | Samples | "other": mean; most | Named programs not this run's: mean; most |
|---|---|---|---|---|
| 00:01:58–00:03:01 | the WASM tick, three runs | 59 | 9.5 %; 16 % | 1.26; 2.36 cores |
| 00:05:39–00:21:10 | the smoke suite | 845 | 10.3 %; 32 % | 1.25; 2.73 cores |
| 00:21:40–00:43:07 | the readability sweep | 1,184 | 10.8 %; 32 % | 1.32; 2.86 cores |
| 00:43:16–00:43:55 | axe | 34 | 14.4 %; 47 % | 1.33; 2.35 cores |
| 00:44:06–00:47:21 | the headed probe | 177 | 9.4 %; 19 % | 1.27; 2.75 cores |
| 00:48:32–00:59:33 | M1.5c's smoke suite (Step 5's ratio) | 599 | 10.7 %; 69 % | 1.26; 2.69 cores |
| 00:59:50–01:03:51 | the two `(est.)` tests, quiet | 217 | 11.4 %; 64 % | 1.28; 3.94 cores |

**"Other" overstates the background while this run's headless browser is busy.** With its SwiftShader pool on 9 to
15 cores, the processor counter and the processes' own times part by up to about 20 points, and a browser process
that starts and ends between two samples is in neither. The highest readings are those samples: at 00:58:43, 69 %
"other" beside 1.5 named cores, as the `after` project's browser started. The named programs are the reading to
judge by. M1.5b kept a run only with "other" never over 15 %. The headed probe, whose browser draws on the GPU, passed
that line in 8 of its 177 samples, at most 19 %: the language server and Docker's backend at about a core each, and
the owner's browser at 0.62 core at the uncapped run's start (00:46:54).

### "Loaded", as the timeouts constraint uses it

The constraint (plan, "Timeouts under load") sets every opt-in timeout from a loaded run, the slowest of three, × 1.6,
and the smoke budgets from the slowest of three local runs. With the QoS watcher (next section), **a loaded run is
one taken while a second browser runs at the same time**. Here the second browser was M1.5d's whole smoke suite,
looped on port 5298 (one worker) by a scratch script. Its headless browser and the measured one each drew on 7 to 12
cores, and the processor stood near 100 % throughout (the guard, 01:10–01:44). On this machine that load stretched the
two re-timed smoke tests by about 1.2× (below). Two browsers each seeking Valley Watch to tick 3,100 at once
measured 2.3× (M1.5d, 2026-10-06), the heaviest case. Without the watcher, the same load collapsed the headless
browser to 10× and more, so a loaded run before the fix measured the throttling, not the load.

## The headless browser and Windows' execution-speed throttling

**The effect, measured** (M1.5d, 2026-10-06). Headless Chromium drew Valley Watch about ten times slower than it had.
A paused seek to tick 3,100 took 56–86 s, against about 6 s, and the laptop's strip test passed 95 s, against 11–13 s.
The cause has three parts:
1. **Headless Chromium draws in software.** It uses SwiftShader with software compositing (`gpu_compositing:
   disabled_software` on 5 launches of 5), so every frame ends in a pixel read-back. A trace put 37.9 of 38.1 s in
   `GLES2::ReadPixels`, over 154 calls.
2. **A seek is paced by frames:** about 345 animation frames for 3,100 ticks, on either renderer.
3. **Windows confines the windowless browser to the efficiency cores.** It classes the browser as background work
   and lowers its quality of service. SwiftShader's 17 worker threads busy-wait, and on the 12 efficiency cores they
   collapsed to about 250 ms a Valley Watch frame. A per-core sample showed cores 2–5 and 10–17 busy and the
   performance cores (0, 1, 6–9, 18, 19) idle.

**The proof.** The browser's processes were opted out of execution-speed throttling mid-seek: `SetProcessInformation`
with `ProcessPowerThrottling`, the execution-speed bit controlled and off. The seek to 3,100 then ended in 5.98 s,
against 56–86 s, with the load spread over all 20 cores.

**Ruled out, each with evidence:**
- processor throttling: 136–139 % processor performance;
- the power plan: High performance, with the Best performance overlay;
- Windows updates: none at the restart;
- drivers: unchanged since September;
- a remote session: the console session;
- Vulkan layers: none loaded;
- M1.5d's code, by an A/B on the same machine: M1.5c's `5d7f969` 83.8 s, M1.5d Task 5's tree before its rebase 82.8 s
  (rebased as `d37a492`);
- SwiftShader's own throughput: a heavy full-screen shader drew at 23 ms a frame.

**The watcher.** A PowerShell script in the session's scratch directory, not committed, opts the current user's
`chrome-headless-shell` and `chrome` processes out of the throttling. It checks for new ones every 500 ms and changes
no system setting. With it:
- the laptop's strip test took 10.9, 10.2 and 10.7 s;
- the seek to 3,100 took 5.97 s alone, and 13.3 and 14.4 s with two browsers seeking at once.

The watcher (PID 13776) ran through every run below. The lasting fix needs an administrator, so it is the owner's
to apply: `powercfg /powerthrottling disable /path <chrome-headless-shell.exe>`, reversed with `powercfg
/powerthrottling reset /path <…>`.

**Node is throttled the same way.** Run as the brief gives it, from a console in the background, the WASM tick read
1.7531, 1.7569 and 1.7576 ms. With the Node process opted out at its start (the watcher's call, made by a scratch
wrapper) it read 1.3893, 1.3863 and 1.3847 ms, about M1.5c's 1.3719 ms (below). The engine is untouched since M1.5c,
so the 0.37 ms between the medians is the throttling's. Either way the tick is inside its 3 ms.

**Headed runs are not affected.** The §8.2 probe runs headed. Its browser has a window in front, and it draws on the
GPU (ANGLE on Direct3D 11, the probe's `gpu`), so there is no busy-waiting software pool to confine. M1.5c's headed
probe ran on 2026-10-04, before the watcher existed, and held the 16× frame at the display's own interval, p95 2.9 ms
at 359 Hz ([`c-desktop.json`](c-desktop.json)). This close's headed probe ran with the watcher on, which opts the
headed browser out as well. Its frame figures are again the display's own interval, now at 60 Hz, with none
dropped (Step 4).

## Step 3: the standing gates

### The Rust and tool gates, 23:49–00:01
Each with its exit status.

| Command | At | Result |
|---|---|---|
| `git diff --quiet 5d7f969..HEAD -- crates && echo "engine untouched"` | 23:49:19 | `engine untouched` |
| `cargo fmt --all --check` | 23:49:25 | exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | 23:49:26 | exit 0 |
| `cargo test --workspace` | 23:49:32 | exit 0: the `test result` lines sum to 436 passed, 0 failed, 2 ignored (M1.5c's counts) |
| `python tools/check_boundary.py` | 23:51:46 | `information boundary ok` |
| `bash tools/parity/parity.sh` | 23:52:00 | exit 0, 7 min 13 s; the eight lines below |
| `bash tools/metrics/summaries.sh --check`, then `git status --short docs/metrics` | 23:59:13 | exit 0; `git status` printed nothing |
| `node tools/fixtures/alert-logs.mjs --check` | 00:00:22 | `up to date (14 + 19 + 27 + 5 + 7 events)`, 39 s |
| `cargo build --release -p skein-cli && ./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80` | 00:01:01 | exit 0: `"mean": 0.8329614583333333`, `"threshold": 0.8`, `"passed": true` (M1.5c's mean) |
| `cd tools/terrain && python -m unittest test_build_tile` | 00:01:33 | `Ran 38 tests in 2.898s`, `OK` |

`parity.sh`'s result lines, identical to M1.5c's record:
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

### The WASM tick: `node tools/perf/wasm-tick.mjs scenarios/valley-watch.json`
Three runs back to back, 00:01:58–00:03:01, from the Node package `parity.sh` built:
```
{"scenario":"Valley Watch — Valley of Fire, NV","ticks":12000,"meanTickMs":1.7531054583333319,"worstWindowMs":1.9964350000000002,"snapshotBytes":254022,"snapshotMs":1.023909999999887,"loadSnapshotMs":0.8400400000002264,"peakTracks":13,"trailBytes":5808}
{"scenario":"Valley Watch — Valley of Fire, NV","ticks":12000,"meanTickMs":1.7569817083333343,"worstWindowMs":1.9867959999999993,"snapshotBytes":254022,"snapshotMs":1.0949400000001333,"loadSnapshotMs":0.8312700000002223,"peakTracks":13,"trailBytes":5808}
{"scenario":"Valley Watch — Valley of Fire, NV","ticks":12000,"meanTickMs":1.7576225666666665,"worstWindowMs":1.9953500000000008,"snapshotBytes":254022,"snapshotMs":1.0728800000000773,"loadSnapshotMs":0.8844300000000658,"peakTracks":13,"trailBytes":5808}
```
Then three runs with the Node process opted out of execution-speed throttling, 00:03:29–00:04:29 (trimmed to the
figure):
```
"meanTickMs":1.3893050833333325   "meanTickMs":1.3863013000000002   "meanTickMs":1.3847318416666667
```
The medians, 1.7569 ms as run and 1.3863 ms opted out, are both within the 3 ms budget; the second is M1.5c's
1.3719 ms within 1.1 %. The snapshot, 254,022 B, and the trail layer, 5,808 B, are M1.5c's to the byte.

### The web gates at `92b6f99`, 00:04–00:05
```
cd web && npm run wasm        → exit 0 (the package's `skein_wasm_bg.wasm` byte-identical to the one it replaced)
cd web && npm run lint        → exit 0
cd web && npm run typecheck   → exit 0
cd web && npm test            → Test Files  103 passed (103); Tests  1079 passed | 9 skipped (1088)
cd web && npm run build       → exit 0 (both build checks, `one-start-chunk` and `no-whole-three`, pass)
```
`budgets.test.ts`'s logs (`npx vitest run src/budgets.test.ts --silent=false`):
```
fonts: 111888 B
context: 1179648 B
imagery: 1473124 B
```

### The smoke suite on one worker, 00:05:39–00:21:10
`cd web && PLAYWRIGHT_JSON_OUTPUT_NAME=… npm run smoke -- --workers=1 --reporter=list,json`, both projects, on port
5190 (checked free first; Playwright started and stopped the preview server):
```
Running 66 tests using 1 worker
…
  66 passed (15.5m)
```
The JSON reporter: the 64 `chromium` tests sum to 865.0 s, the `after` project to 61.4 s (axe 35.4 s, the probe spec
25.9 s). M1.5c's 63 `chromium` tests and its `after` project summed to 643.9 s on a loaded machine
(`c-measurements.md`); run here quietly tonight at `5d7f969`, its 63 `chromium` tests summed to 606.7 s and its
`after` project to 49.2 s (Step 5). The axe log in this run read 20 scenes in 18 named states, each with 0
violations. The focus audit's log:
```
{"focusAudit":{"layersTruthGroup":"h2:Layers","viewAsNoDrone":"lens-view-as","viewAsDrawing":"lens-view-as","alertVoided":"h2:Alerts","priorityPending":"high-priority","orderBranched":"h2:Orders","laneJump":"Track confirmed T001, T+00:00"}}
```
Task 9's log, plus Task 9's fix round's two paths (View as kept its focus with no drone selected, and while drawing).

### The readability suite: `READABILITY=1 npx playwright test --grep @readability --workers=1`, 00:21:40–00:43:07
Through the scratch config (port 5297):
```
Running 11 tests using 1 worker
  ✓   1 … the reference scenes (6.6m)
  ✓   2 … a jump's named drones at the far tier: … (55.5s)
  ✓   3 … hidden alerts over the whole run, with the cover fallback and without (10.0m)
  ✓   4 … changing figures update at a limited rate (26.2s)
  ✓   5 … the banner at both edges, never covered, and every text drawn in IBM Plex (OD10; design §4.2) (20.2s)
  ✓   6 … a card holds at least three facts per 100 px of its facts grid; … (27.3s)
  ✓   7 … the slot maps as drawn: … (782ms)
  ✓   8 … Imagery and the grid at 1366 × 630: … (43.3s)
  ✓   9 … Imagery and the grid at 1366 × 768: … (43.9s)
  ✓  10 … Imagery and the grid at 1600 × 900: … (45.6s)
  ✓  11 … MIL-STD-1472H, measured (report only; M1.5c carry) (22.8s)
  11 passed (21.4m)
```
From `results.json`:
- **the 75 reference scenes:** `overlaps` 0, `outside` 0, `underChrome` 0, `closePairs` 0, `hiddenHigh` 0, `minGapPx`
  2, `smallestFontPx` 12, **`fewestFriendlyPx` 56** (floor 40), M1.5c's figures;
- **the 27 Imagery scenes**, nine at each of 1366 × 630, 1366 × 768 and 1600 × 900: `overlaps`, `closePairs`,
  `hiddenHigh` and `outsideOrUnder` 0 at each; `fewestFriendlyPx` 76, 78 and 56; `sidesOffInk` 0; the least drone
  edge 6.02, 5.74 and 5.74:1 (gated at 3:1) over 105, 120 and 119 axes; grid figures 78, 84 and 84, none outranking
  another label;
- the one-unheld scene, tick 2,600: `10/12 held`, `1 unheld · 1 untracked`, 27 labels, 0 overlapping (26 at M1.5c);
- the whole-run sweeps, 120 ticks each: hidden alerts 0 with the cover fallback, 1 without (at 7,200); in Truth 0
  hidden, `unaccounted` empty, at most 11 untracked, 2 counted, the lens bar's count box one width, 409.17 px; the
  untracked ghost's outer side 5.38–6.00:1 over 157 axes, its inner band 2.05–2.59:1 (M1.5c's);
- a jump's named drones at the far tier: 9, 9, 10, 10 and 10 labels at 1280 × 720, 1366 × 768, 1366 × 630,
  1600 × 900 and 1920 × 1080, 0 overlapping, the least gaps 3, 6, 9, 16 and 26 px (M1.5c's);
- the banner and IBM Plex: no fault; 106, 160 and 213 text nodes at 1600 × 900 (map, card, keys list), 84, 102 and
  155 at 1366 × 630; fonts fetched 88,992 B;
- a card's facts per 100 px: 5.08 (the drone card) and 3.96 (the track card) at both widths; no symbol under an
  opaque instrument or a control;
- the slot maps: seven live conditions, each sprite inside its slot, 0 px outside.

**The MIL-STD-1472H block** (reported, never gated), from its log: a JSON line, set out here one key a line, with
`heldHollow` trimmed to the ratios and verdicts:
```
visualAngle: 12 px: 14.97′ (cap 11.38′) / 12.63′ (cap 9.6′) / 10.92′ (cap 8.3′); 13 px: 16.22′ (cap 12.33′) / 13.68′ (cap 10.4′) / 11.83′ (cap 8.99′); 15 px: 18.71′ (cap 14.23′) / 15.79′ (cap 12.01′) / 13.65′ (cap 10.38′)
textShort: --truth on --panel 5.68:1; --banner-ink on --banner (the classification marking) 5.48:1; --truth on a label pill over lit terrain 5.81:1; --truth on the lens tag pill over lit terrain 5.81:1
textShortOverAGround: --attention on a label pill over lit terrain: least 5.98:1 over ellipseOutline0; --truth on a label pill over lit terrain: least 4.62:1 over ellipseOutline0; --text at --label-dim-words on a label pill over lit terrain (a dimmed label): least 5.39:1 over ellipseOutline0; --truth on the lens tag pill over lit terrain: least 5.36:1 over roadFull
yuv: friendly 48.5/54.9; trackFresh 84.1/91; trackStale 41.3/47.6; attention 66/71.9; alert 76.3/80.4; truth 36.6/43.5; intent 74.3/81.2; selection 147/153.9; 2525D's light friend (M7's lighter-friendly decision) 93.2/100
luvLeast: truth · intent 25.9
heldHollow: relief: drones 3.22:1, tracks 4.61:1, conforms; imagery: drones 3.24:1, tracks 4.61:1, conforms
figureRates: 3 of 6
```
Task 5's fix round's figures, unchanged. The block reads its Table V from the probe's desktop file: in this run M1.5c's
`c-desktop.json` (key response 7.2 ms of 100, pointing 7.8 of 200, local update 22.7 of 500, host update 207 of
2,000), since `d-desktop.json` was written after it. The loaded run read `d-desktop.json` (the budgets section below).

### Axe: `cd web && npx playwright test e2e/a11y.spec.ts --no-deps`, 00:43:16–00:43:55
Through the scratch config, alone:
```
  ✓  1 [after] › e2e\a11y.spec.ts:131:1 › text contrast meets WCAG AA on the running app: … (35.4s)
  1 passed (37.1s)
```
Every state read 0 violations, as in the smoke run's `after` project above. The timeout, 517 s, holds: 35.4 s here.

## Step 4: the budgets on the desktop (design §7)

### The build and the bundle, 00:04:55
`cd web && npm run build` at `92b6f99` with the tracked tree clean; the build's output, trimmed:
```
dist/assets/sim.worker-DvBpVH4Z.js                         27.74 kB
dist/assets/skein_wasm_bg-YpiWRp9P.wasm                   725.12 kB │ gzip: 282.84 kB
dist/assets/index-Be8tUe1u.css                             34.92 kB │ gzip:   7.06 kB
dist/assets/slotSprites-B875Q0Es.js                         4.65 kB │ gzip:   1.77 kB
dist/assets/ProbePanel-BReJ3cMU.js                         32.44 kB │ gzip:  12.68 kB
dist/assets/index-9dtJbPWN.js                           1,222.14 kB │ gzip: 358.62 kB
```
The loop counts every file `index.html` loads at start; with the `one-start-chunk` check that is the whole start load:
```
$ for f in $(grep -oE 'assets/[^"]+\.(js|css)' dist/index.html | sort -u); do printf '%s ' "$f"; gzip -c "dist/$f" | wc -c; done
assets/index-9dtJbPWN.js 354486
assets/index-Be8tUe1u.css 7031
$ gzip -c src/wasm/pkg/skein_wasm_bg.wasm | wc -c
278044
$ ls -l src/wasm/pkg/skein_wasm_bg.wasm
725123
$ gzip -c dist/assets/sim.worker-*.js | wc -c
9073
```
JS and CSS: 354,486 + 7,031 = **361,517 B**, against 404,732: **43,215 B under**, and 9,313 B over M1.5c's close
(352,204 B), within the plan's projection of about 360–364 KB. `grep -l 92b6f99 dist/assets/*.js` finds the commit in
the probe's chunk, and `-dirty` appears in no file. The WASM, gzipped, is 278,044 B (M1.5c's engine; later rebuilds of
it read 278,037 to 278,119 B), raw 725,123 B: within the 1.5 MB budget.

**The bundle task by task** (JS + CSS gzipped, each from its task's report and the ledger; each change against its base
built alike, so a change can differ by a few bytes from the difference of the totals):

| After | Bytes | Change |
|---|---|---|
| M1.5c's close (`94882e6`) | 352,204 | — |
| Task 1, the imagery assets (`49643cd`, `a47118f`) | 352,284 | 0 (no bundle code; its base `f4b423e` built alike) |
| Task 2, two update rates (`9ac2c70`) and its fix round (`ea7d395`) | 352,423; 352,431 | +137; +8 |
| Task 3, the Imagery drape (`b1be622`) and its fix round (`49fe373`) | 354,592; 354,721 | +2,162; +130 |
| Task 4, the MGRS grid (`8a2c462`) and its fix round (`8a4f483`) | 356,566; 356,624 | +1,844; +58 |
| Task 5, readability over imagery (`e38c832`, `3a68a79`) | 356,627 | 0 (tests only) |
| Task 6, MGRS Go to (`b2095ef`) and its fix round (`edd8837`) | 357,811; 357,870 | +1,183; +59 |
| Task 7, the strip's crowding rule (`ce4addd`) and its fix round (`13ac74f`) | 358,596; 358,616 | +725; +23 |
| Task 8, the small carries (`2c0195e`) | 358,913 | +295 |
| Task 8a, the ground pick (`e96e132`) | 359,365 | +452 |
| Task 8's fix round (`280a93a`) | 359,490 | +125 |
| Task 8a's fix round (`70af5fc`) | 359,523 | +33 |
| Task 9, the hover and the focus audit (`2b0ce75`) and its fix round (`9745afa`) | 360,287; 360,352 | +762; +65 |
| Task 10, frame hygiene and the probe (`9b89583`) and its fix round (`0a5855a`) | 361,226; 361,517 | +876; +291 |
| Task 11, the close (`92b6f99`, this record) | 361,517 | 0 |

### The imagery (Task 1)
Four gray 2048 × 2048 px JPEGs at 2.5 m, JPEG quality **73**, the highest from 95 down whose four total ≤ 1,500,000 B
(`imagery.json`, 3,276 B, records it): `imagery-sw.jpg` 353,403 B, `imagery-se.jpg` 335,422 B, `imagery-nw.jpg`
367,478 B, `imagery-ne.jpg` 416,821 B, **1,473,124 B** in all (≤ 1.6 MB; `budgets.test.ts` above checks each
checksum and the gray frame). The tone `{ lo: 106, hi: 186, gamma: 1.5 }`.

### `cd web && PERF=1 npx playwright test e2e/perf.spec.ts --grep @perf --headed`, 00:44:06–00:47:21
Against the `dist` built at `92b6f99`, through the scratch config. Exit 0:
```
Running 2 tests using 1 worker
  ✓  1 [chromium] › e2e\perf.spec.ts:35:1 › @perf the §8.2 probe on Valley Watch (2.5m)
  ✓  2 [chromium] › e2e\perf.spec.ts:44:1 › @perf frame cost on Valley Watch, frames not held to the display (40.9s)
  2 passed (3.2m)
```
Its two results are committed unedited as [`d-desktop.json`](d-desktop.json) (`measuredAt`
`2026-10-08T07:44:14.889Z`, held to the display) and [`d-desktop-uncapped.json`](d-desktop-uncapped.json) (`light`,
not held). Both have `throttle.throttled: false`, `buildCommit` `92b6f99` and probe `m1-5d-1`. **The cold load is a
cold load:** `load.transferredBytes.fromCache` is 0 in both (each run opens a fresh browser profile). Its load: the
guard row above, no interfering process.

**Design §7's budgets, each against this run:**

| Budget | Target | Measured | Verdict |
|---|---|---|---|
| Frame at 16×, the Tracks list open, a track selected (`track:15.0`), trails on, in Relief and in Imagery | ≤ 16.7 ms | At 60 Hz the held run dropped no frame in either (`droppedFrames` 0; 0), so every frame came within 16.7 ms; its interval p95 16.8 ms / worst 17 ms in both is the display's own (at rest 16.7 ms). The uncapped run, the frame's own cost: p95 0.89 ms / worst 5.29 ms in Relief, 0.9 / 5.7 ms in Imagery | Met |
| Long animation frames during 16× playback | none over 50 ms, in both | 0 over 50 ms in Relief and in Imagery, in both runs | Met |
| Label and panel updates, p95 | ≤ 1 ms; ≤ 2 ms | Labels 0.19 ms (Relief and Imagery; 601 and 602 of as many timed); panel 0.4 ms in Relief, 0.5 ms in Imagery (30 of 30 each) | Met |
| Interaction visible | ≤ 100 ms | Median / worst of 5: select 17 / 19.29 ms; lens 16.5 / 17.19 ms; scrub to its first frame 16.09 / 16.19 ms; command 14.9 / 15.8 ms; list hover 1 / 1.09 ms; card open 6.3 / 6.5 ms; a jump's notice 2.89 / 3.09 ms; `F`, its first frame moved, 12.19 / 14.4 ms | Met |
| INP | ≤ 200 ms | The probe has no Event Timing reading; each interaction above is timed from the input to the paint that shows it, worst 19.29 ms | Met (on the probe's interactions) |
| Fly-to | within 400 ms | `F`'s move lasts `FLY_MS`, 400 ms: its last frame landed 411.4 / 413.69 ms after the key, the 400 ms move plus its first frame's start (12.19 / 14.4 ms) | Met (as M1.5b and M1.5c judged it) |
| A basemap switch after the first; the first Imagery load | ≤ 100 ms; reported | 0.9 / 1.19 ms (median / worst of 5); the first switch, the drape fetched, decoded and drawn, 105.29 ms (107.69 ms in the light run) | Met; reported |
| TTI · LCP · layout shift | ≤ 3 s · ≤ 2.5 s · ≤ 0.1 | 565.29 ms · 188 ms (`div.banner`) · 0.0006 while loading (0.0722 over the visit) | Met |
| Fonts · context · imagery | ≤ 250 KB · ≤ 1.2 MB · ≤ 1.6 MB, the imagery only on a switch | 111,888 B · 1,179,648 B · 1,473,124 B; `load.transferredBytes.imagery` 0 | Met |
| Default cold load | ≤ 5 MB, the worker's fetches included | **3,689,342 B** (3.68 MB): document 1,180, font 61,688, script 372,465, other 300, tile 2,527,491, wasm 725,423, scenario 795; imagery 0; from cache 0; the probe's chunk left out | Met |
| Main bundle, gzipped | ≤ 404,732 B | 361,517 B | Met |
| WASM · engine tick · seek | ≤ 1.5 MB gz · ≤ 3 ms · ≤ 500 ms | 278,044 B · 1.7569 ms as run (1.3863 ms opted out) · seeks within the simulated run 44.09, 82.8, 17.19, 16.39 ms; a scrub landed 149.4 / 183.8 ms; a jump landed 148 / 166.9 ms | Met |
| Laptop · phone | reported only if the owner runs the probe (D8) · best-effort | not run | — |

**No gated budget is missed.** The "other" 300 B in the cold load is the headed browser's own `/favicon.ico` request,
a 404, since the page names no icon (Task 10's note); headless Chromium never makes it. `vite preview` serves the WASM
uncompressed (725,423 B), so a compressing server would send about 0.44 MB less.

**The start-up, re-measured on a quiet machine** (M1.5c's probe ran loaded, and its release note left this to M1.5d):
first frame on screen 248.19 ms, time to interactive 565.29 ms, largest contentful paint 188 ms (the light run: 244 ms,
641.2 ms, 164 ms), against M1.5c's loaded 242.5 ms, 651.09 ms and 380 ms. The context ring arrived at 508.89 ms, built
in 40.6 ms, in a 61 ms long task, with none in the second after. The scene canvas's own start-up figures are M1.5c's
Task 7a's (first frame on screen 182, 189 and 209 ms; the first canvas frame 298, 298 and 334 ms), not re-run.

**Not comparable with M1.5c's** (Task 10's fix round): the load seek and `pace.fromLoad` read about 2 s later (the
seek waits for the cold load's rest), and the full run's interactions start from the card view, not the fit. At 60 Hz
an interaction that waits for the next frame reads up to 16.7 ms; at M1.5c's 359 Hz, up to 2.78 ms. So select, lens
and command read 13–19 ms here against 1–8 ms then, most likely the display rather than the code; the scrub's first
frame read 16.09 ms against M1.5c's 21.3 ms.

The probe's table, as `node tools/perf/probe-table.mjs docs/perf/m1-5/a-desktop.json docs/perf/m1-5/b-desktop.json
docs/perf/m1-5/c-desktop.json docs/perf/m1-5/d-desktop.json` prints it:

| Measure | a-desktop | b-desktop | c-desktop | d-desktop |
|---|---|---|---|---|
| Build commit; probe | 984e54e; m1-5a-1 1 | 048b519; m1-5b-1 1 | 94882e6; m1-5b-1 1 | 92b6f99; m1-5d-1 1 |
| Browser; system; model | Chromium 153.0.8010.12; Windows 10; — | Chromium 153.0.8010.12; Windows 10; — | Chromium 153.0.8010.12; Windows 10; — | Chromium 153.0.8010.12; Windows 10; — |
| GPU; CPU cores; device pixel ratio; viewport | ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 (0x00002F04) Direct3D11 vs_5_0 ps_5_0, D3D11); 20; 1; 1600 × 900 | ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 (0x00002F04) Direct3D11 vs_5_0 ps_5_0, D3D11); 20; 1; 1600 × 900 | ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 (0x00002F04) Direct3D11 vs_5_0 ps_5_0, D3D11); 20; 1; 1600 × 900 | ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 (0x00002F04) Direct3D11 vs_5_0 ps_5_0, D3D11); 20; 1; 1600 × 900 |
| Frame interval at rest, before; after | 2.79 ms; 2.8 ms | 2.79 ms; 2.8 ms | 2.79 ms; 2.8 ms | 16.7 ms; 16.69 ms |
| Throttled (hidden, or slower at rest afterwards) | no | no | no | no |
| 16× playback from tick; the card open | 3000; — | 3000; — | 3000; — | 3000; track:15.0 |
| Engine tick, WASM, 16× playback (mean / p95) | 1.98 ms / 2.26 ms | 1.73 ms / 2.03 ms | 1.86 ms / 2.25 ms | 1.78 ms / 2.06 ms |
| Frame interval, 16× playback, Relief (p95 / worst) | 2.9 ms / 3 ms (held to the display, so never below its refresh: design §7 judged by the dropped frames below at 60 Hz, by the uncapped run otherwise) | 2.9 ms / 5.5 ms (held to the display, so never below its refresh: design §7 judged by the dropped frames below at 60 Hz, by the uncapped run otherwise) | 2.9 ms / 3.09 ms (held to the display, so never below its refresh: design §7 judged by the dropped frames below at 60 Hz, by the uncapped run otherwise) | 16.8 ms / 17 ms (held to the display, so never below its refresh: design §7 judged by the dropped frames below at 60 Hz, by the uncapped run otherwise) |
| Frame interval, 16× playback, Imagery (p95 / worst) | — | — | — | 16.8 ms / 17 ms (held to the display, so never below its refresh: design §7 judged by the dropped frames below at 60 Hz, by the uncapped run otherwise) |
| Dropped frames, 16× playback, Relief; Imagery (share over 1.5 × at rest; at 60 Hz, none dropped is every frame within design §7's 16.7 ms) | 0; — | 0; — | 0; — | 0; 0 |
| Main-thread frame work, 16× playback, Relief (p95 / worst) | 0.3 ms / 0.59 ms | 0.3 ms / 0.6 ms | 0.4 ms / 0.69 ms | 0.5 ms / 0.9 ms |
| Main-thread frame work, 16× playback, Imagery (p95 / worst) | — | — | — | 0.5 ms / 0.8 ms |
| Long animation frames, 16× playback, Relief; Imagery (design §7: none over 50 ms) | —; — | —; — | —; — | 0 over 50 ms; worst —; 0 over 50 ms; worst — |
| Select (median / worst of 5) | 3.59 ms / 4.5 ms | 4.5 ms / 6.6 ms | 5.89 ms / 7.8 ms | 17 ms / 19.29 ms |
| Lens switch (median / worst of 5) | 2.5 ms / 8.29 ms | 4.5 ms / 7.39 ms | 3.6 ms / 7.19 ms | 16.5 ms / 17.19 ms |
| Scrub, first frame shown (median / worst of 5) | 21.9 ms / 22.79 ms | 21.2 ms / 22.29 ms | 21.3 ms / 22.69 ms | 16.09 ms / 16.19 ms |
| Scrub, landed on the tick (median / worst of 5) | 145.5 ms / 219.4 ms | 149.6 ms / 188.9 ms | 152.89 ms / 207 ms | 149.4 ms / 183.8 ms |
| Command (median / worst of 5) | 2.29 ms / 3.7 ms | 2.09 ms / 3.4 ms | 2.39 ms / 3.7 ms | 14.9 ms / 15.8 ms |
| List row hovered, its ring drawn on the map (median / worst of 5) | — | 1.6 ms / 3.19 ms | 1.3 ms / 2.4 ms | 1 ms / 1.09 ms |
| List row clicked, its card shown (median / worst of 5) | — | 6 ms / 7.4 ms | 7.1 ms / 12.19 ms | 6.3 ms / 6.5 ms |
| Jump to the next event, notice shown; landed on its tick (median / worst of 5) | —; — | 3.79 ms / 4.7 ms; 59.89 ms / 78 ms | 3.9 ms / 4.39 ms; 59.3 ms / 76.5 ms | 2.89 ms / 3.09 ms; 148 ms / 166.9 ms |
| Fly to the selection (F), first frame moved; ended (median / worst of 5) | —; — | 4.89 ms / 6.6 ms; 402.8 ms / 405.89 ms | 5.9 ms / 6.6 ms; 404.19 ms / 405.89 ms | 12.19 ms / 14.4 ms; 411.4 ms / 413.69 ms |
| First switch to Imagery: the drape fetched, decoded and drawn (reported apart) | — | — | — | 105.29 ms |
| Basemap switch, the next frame drawn (median / worst of 5; spec §8.2: visible ≤ 100 ms) | — | — | — | 0.9 ms / 1.19 ms |
| Engine state to screen, 1×, first paint after the frame arrives (p50 / p95; least) | 1.79 ms / 3.39 ms; 0.5 ms | 2.1 ms / 3.5 ms; 0.69 ms | 2 ms / 3.59 ms; 0.79 ms | 10.59 ms / 17 ms; 1.19 ms |
| Engine state to screen, 1×, shown whole (p50 / p95) | 91.09 ms / 107.89 ms | 91.59 ms / 108.29 ms | 91.99 ms / 110.09 ms | 100 ms / 121.69 ms |
| First frame on screen; time to interactive | 209 ms; 466.59 ms | 210.5 ms; 471.29 ms | 242.5 ms; 651.09 ms | 248.19 ms; 565.29 ms |
| Context ring at load: arrived; built; the long task that held it; long tasks in the second after; time to interactive at or after it | 278 ms; 39.69 ms; 144 ms; 65 ms; yes | 283.79 ms; 42.2 ms; 144 ms; 68 ms; yes | 591.79 ms; 42.5 ms; 60 ms; none; yes | 508.89 ms; 40.6 ms; 61 ms; none; yes |
| Default cold load, transferred, the worker's fetches included (total; by kind; design §7: ≤ 5 MB) | — | — | — | 3.68 MB (3689342 B); document 1180, font 61688, script 372465, other 300, tile 2527491, wasm 725423, scenario 795; imagery 0; left out ProbePanel-BReJ3cMU.js |
| Largest contentful paint (element) | 164 ms (div.banner) | 140 ms (div.banner) | 380 ms (div.banner) | 188 ms (div.banner) |
| Cumulative layout shift, loading; whole visit | 0.0003; 0.052 | 0.0004; 0.0678 | 0.0004; 0.0734 | 0.0006; 0.0722 |
| Seek ahead in the load window (sent after the first frame) | 212 → 10920: 4 ms shown, 17285.4 ms landed (beyond the simulated ticks) (at 5310.8 ms) | 212 → 10920: 4.7 ms shown, 15716.5 ms landed (beyond the simulated ticks) (at 5310.19 ms) | 224 → 10920: 5.4 ms shown, 16605.7 ms landed (beyond the simulated ticks) (at 5571.69 ms) | 215 → 10920: 31.19 ms shown, 15425.5 ms landed (beyond the simulated ticks) (at 5378.59 ms) |
| Run simulated to its end from the first frame, the probe's seeks included (full probe) | 25665.19 ms | 23823.1 ms | 25121.19 ms | 23662.09 ms |
| Look-ahead covers the run from the first frame, measured with no seek past its reach (light probe) | — | — | — | — |
| Look-ahead pace from the first frame; ESTIMATED cover from there | 311.8 ticks/s over 19 intervals (4871.59 ms); ESTIMATED cover 37965.76 ms from tick 162 | 337.32 ticks/s over 19 intervals (4829.2 ms); ESTIMATED cover 35085.07 ms from tick 165 | 325.82 ticks/s over 20 intervals (5100.9 ms); ESTIMATED cover 36252.6 ms from tick 188 | 347.72 ticks/s over 19 intervals (4955.09 ms); ESTIMATED cover 33960.98 ms from tick 191 |
| Seek ahead right after an input | 1429 → 4440: 10.4 ms shown, 5721.59 ms landed (beyond the simulated ticks) | 1430 → 4440: 12.29 ms shown, 5122.69 ms landed (beyond the simulated ticks) | 1430 → 4440: 13.69 ms shown, 5744.3 ms landed (beyond the simulated ticks) | 1425 → 4440: 26.2 ms shown, 5115 ms landed (beyond the simulated ticks) |
| Run simulated to its end from the last input, the probe's seek after it included (full probe) | 25499.4 ms | 22639.7 ms | 24568.9 ms | 23981.39 ms |
| Look-ahead pace once the input's seek landed; ESTIMATED cover from there | 385.7 ticks/s over 74 intervals (19113.09 ms); ESTIMATED cover 19600.52 ms from tick 4440 | 437.57 ticks/s over 66 intervals (16961.6 ms); ESTIMATED cover 17114.71 ms from tick 4511 | 407.67 ticks/s over 72 intervals (18308.5 ms); ESTIMATED cover 18418.88 ms from tick 4491 | 405.88 ticks/s over 70 intervals (18288.3 ms); ESTIMATED cover 18448.44 ms from tick 4512 |
| Seeks once the look-ahead has reached the end | 4440 → 10920: 4.9 ms shown, 45.9 ms landed; 10920 → 55: 21.59 ms shown, 78 ms landed; 55 → 12000: 19.5 ms shown, 19.5 ms landed; 12000 → 6000: 16.09 ms shown, 16.09 ms landed | 4440 → 10920: 4.9 ms shown, 39.2 ms landed; 10920 → 55: 20.79 ms shown, 69.29 ms landed; 55 → 12000: 21.5 ms shown, 21.5 ms landed; 12000 → 6000: 17.5 ms shown, 17.5 ms landed | 4440 → 10920: 5.69 ms shown, 38.5 ms landed; 10920 → 55: 21.5 ms shown, 71.7 ms landed; 55 → 12000: 20.5 ms shown, 21.29 ms landed; 12000 → 6000: 14.59 ms shown, 14.59 ms landed | 4440 → 10920: 11.19 ms shown, 44.09 ms landed; 10920 → 55: 32.5 ms shown, 82.8 ms landed; 55 → 12000: 16.59 ms shown, 17.19 ms landed; 12000 → 6000: 15.79 ms shown, 16.39 ms landed |
| Worker snapshots at the end (count; bytes of budget) | 121; 27244926 of 67108864 | 121; 28438568 of 67108864 | 121; 28438568 of 67108864 | 121; 28509632 of 67108864 |
| Worker WebAssembly memory, both engines, bytes | 27787264 | 27852800 | 27918336 | 27918336 |
| Store taking a frame, 16× (p95 / worst) | 0.1 ms / 0.3 ms | 0.19 ms / 0.29 ms | 0.19 ms / 0.2 ms | 0.2 ms / 0.2 ms |
| Label layer each frame, 16× (p95 / worst; updates timed of all) | 0.1 ms / 0.4 ms; 3601 of 3601 | 0.1 ms / 0.3 ms; 3600 of 3600 | 0.1 ms / 0.4 ms; 3602 of 3602 | 0.19 ms / 0.4 ms; 601 of 601 |
| Label texts measured in the DOM, 16× (count; total) | 7; 0.89 ms | 7; 1.09 ms | 9; 1.19 ms | 7; 0.99 ms |
| Panel updates, 16× (p95 / worst; updates timed of all; design §7: p95 ≤ 2 ms) | — / —; — of — | — / —; — of — | — / —; — of — | 0.4 ms / 0.4 ms; 30 of 30 |

The uncapped run beside the held one (`node tools/perf/probe-table.mjs docs/perf/m1-5/d-desktop.json
docs/perf/m1-5/d-desktop-uncapped.json`), trimmed to the rows that differ in kind:

| Measure | d-desktop | d-desktop-uncapped |
|---|---|---|
| Build commit; probe | 92b6f99; m1-5d-1 1 | 92b6f99; m1-5d-1 light |
| Frame interval at rest, before; after | 16.7 ms; 16.69 ms | 17.09 ms; 17 ms |
| Engine tick, WASM, 16× playback (mean / p95) | 1.78 ms / 2.06 ms | 1.81 ms / 2.16 ms |
| Frame interval, 16× playback, Relief (p95 / worst) | 16.8 ms / 17 ms (held to the display, so never below its refresh: design §7 judged by the dropped frames below at 60 Hz, by the uncapped run otherwise) | 0.89 ms / 5.29 ms (the frame's own cost: design §7's p95 ≤ 16.7 ms judges it) |
| Frame interval, 16× playback, Imagery (p95 / worst) | 16.8 ms / 17 ms (held to the display, so never below its refresh: design §7 judged by the dropped frames below at 60 Hz, by the uncapped run otherwise) | 0.9 ms / 5.7 ms (the frame's own cost: design §7's p95 ≤ 16.7 ms judges it) |
| Dropped frames, 16× playback, Relief; Imagery (share over 1.5 × at rest; at 60 Hz, none dropped is every frame within design §7's 16.7 ms) | 0; 0 | — (not held to the display) |
| Main-thread frame work, 16× playback, Relief (p95 / worst) | 0.5 ms / 0.9 ms | 0.3 ms / 4.39 ms |
| Main-thread frame work, 16× playback, Imagery (p95 / worst) | 0.5 ms / 0.8 ms | 0.3 ms / 0.69 ms |
| Long animation frames, 16× playback, Relief; Imagery (design §7: none over 50 ms) | 0 over 50 ms; worst —; 0 over 50 ms; worst — | 0 over 50 ms; worst —; 0 over 50 ms; worst — |
| First switch to Imagery: the drape fetched, decoded and drawn (reported apart) | 105.29 ms | 107.69 ms |
| First frame on screen; time to interactive | 248.19 ms; 565.29 ms | 244 ms; 641.2 ms |
| Context ring at load: arrived; built; the long task that held it; long tasks in the second after; time to interactive at or after it | 508.89 ms; 40.6 ms; 61 ms; none; yes | 588 ms; 36.9 ms; 57 ms; none; yes |
| Default cold load, transferred, the worker's fetches included (total; by kind; design §7: ≤ 5 MB) | 3.68 MB (3689342 B); document 1180, font 61688, script 372465, other 300, tile 2527491, wasm 725423, scenario 795; imagery 0; left out ProbePanel-BReJ3cMU.js | 3.68 MB (3689342 B); document 1180, font 61688, script 372465, other 300, tile 2527491, wasm 725423, scenario 795; imagery 0; left out ProbePanel-BReJ3cMU.js |
| Largest contentful paint (element) | 188 ms (div.banner) | 164 ms (div.banner) |
| Cumulative layout shift, loading; whole visit | 0.0006; 0.0722 | 0.0006; 0.0169 |
| Label layer each frame, 16× (p95 / worst; updates timed of all) | 0.19 ms / 0.4 ms; 601 of 601 | 0.09 ms / 0.6 ms; 22305 of 22305 |
| Panel updates, 16× (p95 / worst; updates timed of all; design §7: p95 ≤ 2 ms) | 0.4 ms / 0.4 ms; 30 of 30 | 0.4 ms / 0.6 ms; 90 of 90 |

### A still page asks for no animation frame (Task 10)
A scratch script (not committed) opened Valley Watch seed 1 at 1600 × 900 headless on the `92b6f99` build, paused at
T+05:10, waited for the canvas to be still, and counted `requestAnimationFrame` calls (an init script wraps it) and the
canvas's own frames over 10 s, 01:04:05–01:04:37:
```
{"state":"paused at T+05:10, the pointer resting on the map","windowMs":10000,"rafCalls":0,"canvasFrames":0}
{"state":"paused at T+05:10, the pointer on the banner, off the map","windowMs":10000,"rafCalls":0,"canvasFrames":0}
```
**0 animation frames asked for in 10 s, either way** (Task 10's base asked for 300 in 2.5 s, two 60 Hz loops; the smoke
test `paused and still` gates `rafs` ≤ 4 in its window).

### The strip's widths under R2 (Task 7)
The smoke run's log (above, 00:05:39), Valley Watch seed 1 at tick 2,600 replayed from 2,610:
```
the laptop's strip: 99 px to spare at 1366 × 630, 99 px at 1366 × 768; the bell: Alerts: nothing flagged
the strip at 1500 × 900 in replay: 0 px to spare; the exercise cut by 42 px; the bell 24 px, Alerts: nothing flagged
the strip under R2 in its reference state, the exercise first cut below 1542.1 px: 1366: the exercise 74.9 px, whole, 98.7 px spare; 1366: the exercise 74.9 px, whole, 98.7 px spare; 1600: the exercise 183.7 px, whole, 57.9 px spare; 1500: the exercise 141.6 px, cut by 42 px, 0.0 px spare; 1500: the exercise 183.7 px, whole, 19.5 px spare; 1500: the exercise 141.6 px, cut by 42 px, 0.0 px spare; 1540: the exercise 181.6 px, cut by 2 px, 0.0 px spare; 1544: the exercise 183.7 px, whole, 1.9 px spare; 1499: the exercise 74.9 px, whole, 231.7 px spare
```
Task 7's measured parts (its report, Chromium, the reference state): brand 51.1, the mission-time group 354.9 (compact
DTG) or 409.5, the custody summary 271.6, the fleet 262.7, the bell 24.0 (it counts nothing there: custody's 10 s
on-delay), Keys 28.0, padding 32 and seven gaps of 24, so the parts that never yield take 1,192.4 px below 1500 px and
1,247.0 px at 1500 and over. The message rate is 87.5 px plus its 24 px gap; the exercise 183.7 px in full, 74.9 px as
`Valley Watch`. The exercise first truncates below 1,542.1 px live (R2's 1,581 px assumed a counting bell 38.4 px
wider). The compact strip is short of the exercise's 80 px floor below 1,267.3 px as measured, 1,305.6 px with R2's
bell (a design question for Task 12, at 1280 px).

## The budgets re-timed (the carry to Task 11)

### The two `(est.)` smoke budgets
`smoke.spec.ts` still marked two budgets as estimates, both taken from a reviewer's single run under load: the three
lenses' (`ciTimeout(52_900)`) and the cards' (`ciTimeout(38_100)`). No other smoke budget was marked. Each test ran
three times on one worker, with the watcher, through the scratch config:
- **quiet**, 00:59:50–01:03:51, `-g "the three lenses: picture|the cards: a track is named" --repeat-each=3`; the
  guard row above;
- **loaded**, 01:10:22–01:15:09, the same command, with the second browser running M1.5d's smoke suite on port 5298
  throughout. The processor averaged 86.2 % and reached 100 %; no interfering process.

| Test (`smoke.spec.ts`) | Quiet | In the full suite, quiet | Loaded | The budget, before → after |
|---|---|---|---|---|
| the three lenses (`:1225`) | 47.6, 47.9, 46.9 s | 46.3 s | 57.2, 51.9, **59.9 s** (59,999 ms) | `ciTimeout(52_900)`, 465 s → `ciTimeout(60_000)`, 528 s |
| the cards (`:5930`) | 31.5, 31.2, 30.8 s | 32.4 s | **39.4 s** (39,488 ms), 34.5, 37.4 s | `ciTimeout(38_100)`, 335 s → `ciTimeout(39_500)`, 347.6 s |

Each budget is now the slowest loaded run, taken up to 60 s and 39.5 s, × 5.5 × 1.6 (`ciTimeout`); each test's comment
records both sets of runs, and no `(est.)` is left in `smoke.spec.ts`. The load stretched these two tests by about
1.2× (59.9 against 47.9 s, 39.4 against 32.4 s). The second browser's own passes of the whole smoke suite, both
green, took 17.0 and 16.9 min against 15.5 min quiet.

**`onCi` doubles every smoke budget on CI** (`smoke.spec.ts`, `const onCi = (ms) => (process.env.CI ? 2 * ms : ms)`),
for the runners' run-to-run variation (PR #6). So on CI the three lenses get 1,056 s, not 528 s, and the cards
695.2 s. With the CI ratio measured at 3.21 (4.19 and 3.65 for these two tests), `ciTimeout`'s 5.5 already holds a
margin, and `onCi` doubles it: on CI these two budgets are 4.1× and 4.8× each test's projected CI time from its slowest
loaded run at its own ratio (2.0× and 2.4× before the doubling). A pre-M1.5d convention, left as it is here.

### The readability sweep, quiet and loaded (opt-in budgets: the slowest loaded run × 1.6)
The loaded sweep, 01:15:33–01:44:13, `READABILITY=1 npx playwright test --grep @readability --workers=1` through the
scratch config, with the second browser running throughout. The processor averaged 81.3 % and reached 100 %; no
interfering process:
```
  11 passed (28.6m)
```
against `11 passed (21.4m)` quiet. Its `results.json` repeats the quiet run's figures in every scene: the 75 reference
scenes and the 27 Imagery scenes the same counts, the same least drone edges, and the same 1472H block. Only the
rates' most changes in a window read 4 of the 6 allowed, against 3 quiet. One loaded run was taken, so the budgets are
checked against it, not set from it:

| Test (`readability.spec.ts`) | Quiet | Loaded | Loaded × 1.6 | Its budget |
|---|---|---|---|---|
| the reference scenes (`:335`) | 398.3 s | 588.5 s | 941.7 s | 2,000 s |
| a jump's named drones at the far tier (`:463`) | 55.5 s | 72.3 s | 115.7 s | 600 s |
| hidden alerts over the whole run (`:665`) | 600.0 s | 709.8 s | 1,135.8 s | 1,900 s |
| figures at a limited rate (`:845`) | 26.2 s | 31.4 s | 50.3 s | 180 s |
| the banner and IBM Plex (`:931`) | 20.2 s | 41.1 s | 65.8 s | 300 s |
| a card's facts per 100 px (`:1007`, its comment's 30 s an estimate) | 27.2 s | 30.8 s | 49.3 s | 300 s |
| the slot maps (`:1056`) | 0.7 s | 0.8 s | 1.2 s | 120 s |
| Imagery and the grid at 1366 × 630 (`:1173`) | 43.2 s | 52.9 s | 84.6 s | 143 s |
| Imagery and the grid at 1366 × 768 | 43.9 s | 71.2 s | 113.9 s | 143 s |
| Imagery and the grid at 1600 × 900 | 45.6 s | 87.4 s | **139.9 s** | 143 s |
| MIL-STD-1472H (`:1320`) | 22.7 s | 28.4 s | 45.5 s | 106 s |

Every budget holds. The Imagery tests' 143 s is the closest, 3.0 s over 87.4 s × 1.6: Task 5's fix round set it from
88.9 s, a loaded run of the same kind. Axe's 517 s (`a11y.spec.ts`, a CI cap from a loaded run before the watcher)
compares with 35.4 s quiet here; the plan's rule for it is the smoke suite's, `× 5.5 × 1.6` on its loaded time, which
these runs did not re-take.

**The 1472H block's Table V, from this close's probe:** the loaded run read `d-desktop.json`, written by then, so its
Table V is M1.5d's (`docs/perf/m1-5/d-desktop.json (probe at 92b6f99; the desktop)`):
```
key response 17.2 ms of 100; pointing 19.3 ms of 200; local update 16.2 ms of 500; host update 183.8 ms of 2000; error feedback null ms of 200
```
Each row conforms. The worst figures behind them: the lens key 17.19 ms, select 19.29 ms, the scrub's first frame 16.19
ms and a scrub landed 183.8 ms (the probe reads 17.199, 19.299 and 16.199 ms; the block rounds them as it prints). Error
feedback is still not timed by the probe.

## Step 5: CI's shards

### The baseline: M1.5c's PR, measured
GitHub Actions run 37270956185, M1.5c's PR (#9) at `2165e46` (merged as `5d7f969`), with the matrix still in force:
four web runners, `--grep-invert @heavy --fully-parallel --shard=1/3` to `3/3`, and `--grep @heavy`. Each shard's
list reporter logged each test's time; above 60 s it prints tenths of a minute (`1.5m`), so those read to ±3 s.

| Job | Its tests, summed on CI | The job, start to end |
|---|---|---|
| web, shard 1 of 4 | 21 tests, 644.1 s | 12.5 min (12 min 28 s) |
| web, shard 2 of 4 | 20 tests, 317.3 s; the unit checks; the `after` project (axe `1.2m`, the probe spec 35.9 s) | 9.4 min (9 min 26 s) |
| web, shard 3 of 4 | 20 tests, 716.8 s | 13.7 min (13 min 40 s) |
| web, shard 4 of 4 | `@heavy`: lists and instruments `2.7m`, the camera at its limits `1.8m`: 270.0 s | 5.9 min (5 min 55 s) |

The minutes are the run page's, rounded to tenths (the exact durations beside them). Each runner's setup, the job less
its tests, was taken from those rounded minutes: 105.9, 105.2 and 84.0 s on shards 1, 3 and 4, and 138.8 s on shard 2
with the unit checks (its `after` project's 107.9 s apart). From the exact durations they read 103.9, 103.2, 85.0 and
140.8 s, within 2 s, so a projection below that adds them can move by 0.1 min. The PR's earlier run, 37265109517 at
`ef5af08` (before one fix to the alerts test), took 12.9, 7.9, 13.9 and 7.3 min (`c-measurements.md`). The `@heavy`
shard, its two tests the same in both runs, took 7.3 and 5.9 min: a runner's own variation of 1.4 min.

### The CI-to-local ratio, from matched tests
**The same tests, timed here:** M1.5c's suite, checked out at `5d7f969` in a scratch worktree. Its `node_modules` and
WASM package were the main checkout's: the package files are unchanged since `5d7f969`, and so is the engine. It ran
quietly on one worker, with the watcher, on port 5297, 00:48:32–00:59:33:
```
Running 65 tests using 1 worker
…
  65 passed (11.0m)
```

| Shard (the PR's) | On CI | Here | CI ÷ here |
|---|---|---|---|
| 1 | 644.1 s | 165.7 s | 3.88 |
| 2 | 317.3 s | 128.7 s | 2.46 |
| 3 | 716.8 s | 171.1 s | 4.18 |
| 4 (`@heavy`) | 270.0 s | 141.0 s | 1.91 |
| **All 63** | **1,948.2 s** | **606.7 s** | **3.21** |
| `after`: axe; the probe spec | 72 s; 35.9 s | 28.5 s; 20.6 s | 2.52; 1.73 |

Test by test, the ratio's median is 3.41 (3.76 over the 19 tests taking 10 s or more here), from 0.96 to 7.14. **It is
neither the 5.5 of the earlier projections nor the 2 read off the `@heavy` pair.** The 5.5 came from loaded local runs
in the throttling's era, so it counted the load and the throttling again. The 2 came from lists and instruments alone
(162 s on CI, against 77.2 s on this desktop at M1.5c's close and 82.7 s tonight), whose pair has the lowest ratio of
all. The ratio belongs to the test, not the runner:
- tests that mostly wait on frames drawn in software run 4–7× slower on CI: the lens bar 6.22, a neutral notice 6.59,
  the rates' fold 7.14, the wheel 6.76;
- tests that mostly wait on the wall clock run 1.3–2× slower: the red toast 1.82, alerts 1.57, trails after seeks 1.39;
- shard 3 read 13.7 and 13.9 min in the PR's two runs, so its high ratio is its tests', not one slow runner's.

### M1.5d's shards, projected
Two readings. The first takes each M1.5d test's time here (the smoke run above, quiet) × its own ratio on the PR (the
same test at `5d7f969`), and the focus audit, new, × 3.21. The second takes every test × 3.21. Each runner's setup is
added as on the PR, and on shard 2 the `after` project at its two ratios (axe 35.4 s → 89.4 s, the probe spec 25.9 s →
45.0 s). **Projected, not measured.** The line numbers in this table are `92b6f99`'s, the file the smoke run measured.

| Shard (the matrix and `smoke.spec.ts` at `92b6f99`) | Its tests | Here | Each test at its own ratio | All at 3.21 |
|---|---|---|---|---|
| 1 | 21 tests, `smoke.spec.ts:292` to `:2112` | 201.5 s | 14.9 min | 12.5 min |
| 2 | 20 tests, `:2149` to `:3681`; the unit checks; the `after` project | 154.2 s + 61.4 s | 10.6 min | 12.8 min |
| 3 | 20 tests, `:3750` to `:6860` | 298.0 s | **22.9 min** | **17.7 min** |
| 4 | `@heavy`: lists and instruments 136.0 s, the focus audit 15.7 s, the camera at its limits 59.4 s | 211.2 s | 8.5 min | 12.7 min |

**Shard 3 passes about 15 min on both readings.** M1.5d's lengthened tests sit in its span:
- the cursor readout, 5.3 → 43.2 s here, +181 s on CI at its 4.76;
- the context ring, 6.8 → 27.6 s, +115 s at 5.53;
- paused and still, 28.8 → 58.5 s, +86 s at 2.91;
- the wheel, 13.3 → 20.3 s, +47 s at 6.76;
- and the cards, the laptop, the laptop's strip and the rates' fold.

The `@heavy` shard reads 8.5 min at its tests' own ratios, the controller's estimate of 9–10 min. Its 12.7 min at
3.21 is the reading that does not fit its tests.

### The rebalance within four runners
By the first reading the suite needs 2,856.5 s of tests on CI (2,777.7 s by the second). Setup, the unit checks and
the `after` project add 568.3 s. That is 57.0 min (55.7) for four runners that hold 60 at 15 min each: about 14.2 min
a runner, were the split perfect.

A search (scratch scripts) covered every plan of up to six edits of the kinds the brief allows: tag a test `@heavy`,
untag one, or move up to two tests' blocks to a shard boundary in `smoke.spec.ts`. Each plan was projected both ways.
**The fewest edits that bring every shard under 15 min on both readings are six**, and the best such plan leaves its
worst shard at 14.8 min. It is applied (`smoke.spec.ts`; `ci.yml`'s matrix is unchanged, since the tags and the
file's order make the parts):
- **tagged `@heavy`:** the cursor readout, the context ring's load, and play-click-pause;
- **untagged:** the camera at its limits;
- **moved to just before the frame-at-a-tick test** (shard 2's span): the wheel test and the laptop.

Each of the six carries a comment saying why. No test's code changed.

| Shard (as committed) | Its tests | Each test at its own ratio | All at 3.21 |
|---|---|---|---|
| 1 | 20 tests, `smoke.spec.ts:292` to `:2033` | 14.8 min | 12.3 min |
| 2 | 20 tests, `:2116` (the wheel), `:2154` (the laptop), then `:2307` to `:3745`; the unit checks; the `after` project | 13.6 min | 14.4 min |
| 3 | 19 tests, `:3779` to `:5930`, and the camera at its limits (`:6918`) | 14.6 min | 14.7 min |
| 4 | `@heavy`: the cursor readout (`:4599`), the context ring (`:5070`), play-click-pause (`:5757`), lists and instruments (`:6177`), the focus audit (`:6751`) | 13.9 min | 14.1 min |

**Its margin on the worst shard is 0.2 min.** The same `@heavy` shard took 7.3 and 5.9 min in M1.5c's PR's two runs,
so a real shard can pass 15 min on some runs. **Flagged for the owner at M1.5d's PR**, where the shards are measured
(the owner's ruling of 2026-10-04).

**For the owner, a fifth web runner** (`--shard=i/4` of the untagged tests, beside `@heavy`) needs a rebalance too.
Split as `92b6f99`'s file stood, the fourth of four held the file's heavy end: 21.0 min (16.5 at 3.21). A five-edit
plan from that file does fit:
- tag the cursor readout and the wheel test `@heavy`;
- untag the camera at its limits;
- move the context ring's load before the watch-area-and-priority test, and paused-and-still before the
  look-ahead-while-hidden test.

Its five shards project to 11.0, 12.6, 10.2, 12.5 and 12.4 min at each test's own ratio, and 9.4, 11.6, 11.3, 12.2
and 12.9 min at 3.21: each at least 2 min under 15.

### Every test in exactly one shard, and the moved tests run
On the committed `smoke.spec.ts`, 02:16:19:
```
$ L() { npx playwright test --list "$@" | grep '›' | sed 's/^ *//'; }
$ L > list-all.txt
$ L --project=chromium --grep-invert @heavy --fully-parallel --shard=1/3 --workers=1 > list-s1.txt
$ L --project=chromium --grep-invert @heavy --fully-parallel --shard=2/3 --workers=1 > list-s2.txt
$ L --project=after --no-deps --workers=1 > list-s2-after.txt
$ L --project=chromium --grep-invert @heavy --fully-parallel --shard=3/3 --workers=1 > list-s3.txt
$ L --project=chromium --grep @heavy --workers=1 > list-s4.txt
$ wc -l list-*.txt
   66 list-all.txt
   20 list-s1.txt
    2 list-s2-after.txt
   20 list-s2.txt
   19 list-s3.txt
    5 list-s4.txt
duplicates across shards: 0
in the full list but in no shard: 0
in a shard but not in the full list: 0
```
The shards hold the plan's parts, test for test. CI's shard 4 command, then the three tests moved out of `@heavy` or
across the span, each once (quiet, the scratch config):
```
$ npx playwright test --project=chromium --grep @heavy --workers=1        # 02:04:35–02:08:37
  5 passed (4.0m)
$ npx playwright test --project=chromium --workers=1 -g "a wheel draws until the map settles|the laptop: the card takes|the camera at its limits"
  3 passed (1.9m)
```

## Step 1: the five-second answers, read before the visit (design §1 criterion 2; OD26)

`capture-m1-5.spec.ts` gains `@capture d-five-seconds`: Valley Watch seed 1 at 1600 × 900, at T+01:00 (tick 600) and
T+05:10 (tick 3,100), each opened through `openAt` (paused, `?epoch=2026-09-30T13:59:50Z`) and still before its shot.
From each screen it reads three things. Custody is the strip's figure and its breakdown. The trouble is the first row
of the Tracks list's Needs attention group, or "nothing flagged". Where the swarm works is the areas the Areas list
counts three or more drones inside. The test is the brief's, plus two lines: it makes the output folder, and it waits
for the Areas list's first row before reading the rows. `CAPTURE=1 npx playwright test e2e/capture-m1-5.spec.ts --grep
d-five-seconds --workers=1`, through the scratch config, 01:46:27–01:46:46:
```
{"0100":{"custody":"5/12 held · 7 untracked","trouble":"nothing flagged","swarm":["Highway corridor","North road"]},"0510":{"custody":"11/12 held · 1 untracked","trouble":"nothing flagged","swarm":["Highway corridor","North road","Northwest spur"]}}
  ✓  1 [chromium] › e2e\capture-m1-5.spec.ts:599:1 › @capture d-five-seconds: … (15.7s)
  1 passed (18.3s)
```
The JSON is committed as [`d-five-seconds.json`](d-five-seconds.json), a copy of `web/captures/m1-5/d-five-seconds.json`:

| | T+01:00 | T+05:10 |
|---|---|---|
| Custody | `5/12 held · 7 untracked` | `11/12 held · 1 untracked` |
| Which one is in trouble | nothing flagged | nothing flagged |
| Where the swarm works (three or more drones inside) | Highway corridor, North road | Highway corridor, North road, Northwest spur |

Against OD26's expected answers: custody `5/12 held` at T+01:00 and `11/12 held` at T+05:10, each with its breakdown,
as `a-five-seconds-1600` showed at M1.5c (`11/12 held · 1 untracked`).

**The T+05:10 cross-check.** `c-alerts.json`'s `queueAt0510` reads
`{"world":"valley-watch","seed":1,"tick":3100,"clock":"T+05:10","counted":0,"worst":null,"nothingFlagged":true,"active":[]}`:
counted 0, no entry. The screen says "nothing flagged". **They agree.** The one landed way they could differ, a track
stale by its age in Needs attention before its queue entry opens, does not arise: the Tracks list holds Held 11 alone,
with no Needs attention group. At T+01:00 the queue is not in `c-alerts.json`, and the screen reads Held 5 alone.

**The second reading is the controller's** (the brief: a second reader confirms each answer against its screenshot
before the file is committed): `web/captures/m1-5/d-five-seconds-0100.png` and `d-five-seconds-0510.png`, with the JSON
above.

## Step 6: the captures

### `CAPTURE=1 npx playwright test --grep @capture --workers=1`, 01:47:15–02:00:28
Through the scratch config, against the `dist` built at `92b6f99`. The brief's `npm run build` was not repeated: the
specs changed since that build, the app did not, and a rebuild would only have stamped `92b6f99-dirty`:
```
Running 45 tests using 1 worker
…
  45 passed (13.2m)
```
- **M1.5d's five** (`capture-m1-5.spec.ts`), each Valley Watch seed 1 at T+05:10, 1600 × 900 unless named, at the fixed
  session start, still before its shot: `d-imagery-1600` (12.5 s), `d-imagery-1366` (12.6 s), `d-imagery-selected`
  (35.8 s), `d-grid` (22.6 s) and `d-five-seconds` (16.0 s; its JSON identical to Step 1's).
- **M1.5c's seven, M1.5a's and M1.5b's fourteen, M1d's twelve and M1c's seven** passed as they stand. No capture
  needed a fix for M1.5d's chrome, so no capture spec changed beyond Step 1's test.

M1.5c's run took 40 captures in 10.7 min; this one took 45 in 13.2 min.

### Looked at
The four `d-*` captures, the two five-second shots and the retaken `a-five-seconds-*` were opened and looked at:
- **`d-imagery-1600`:** the gray drape under every symbol, with roads and washes, and no hue in the ground. Contours
  are off (Imagery's default). The friendly arches are blue and the held quatrefoils yellow, each on its halo. The
  labels are on their pills, the areas and the boundary drawn, and the strip reads `11/12 held · 1 untracked`.
- **`d-imagery-1366`:** the same drape at 1366 × 768, in the compact strip: `Valley Watch`, `301405Z` and the rates
  folded into one `4×` menu. The far tier's group labels read `2 CUSTODY · 5 SEARCHING`, and the 2 km scale bar.
- **`d-imagery-selected`:** T001 selected, zoomed 3× (the 500 m scale bar). Its white selection ring, its trail behind
  it and its custody link to D1 show over the drape. Its card reads `Held by D1 since T+00:01`, at `11S QA 2654 3417`.
- **`d-grid`:** Relief with the MGRS grid at 1 km, its lines across the contours. Its two-digit figures run `20`–`26`
  along the top and `32`–`37` down the left, clear of the symbols' labels. The P1 area `Junction watch` is labeled
  there; at the fit its label gives way.
- **`d-five-seconds-0100`:** `5/12 held · 7 untracked`. The Tracks list shows Held 5 and no Needs attention, with the
  note `At least 7 declared vehicles have no track`. The fleet is gathered where the Highway corridor meets the North
  road, and the bell counts nothing.
- **`d-five-seconds-0510`:** `11/12 held · 1 untracked`. Held 11, no Needs attention, the bell counting nothing. Group
  labels (`4 SEARCHING`, `9 SEARCHING`) over the spread fleet.
- **`a-five-seconds-1600`:** as M1.5c's, `11/12 held · 1 untracked` with Held 11 and the note; the strip's DTG
  `301405Z SEP 26`.
- **`a-five-seconds-1366` and `-1366x630`:** D1's card in the list slot, with `Tracks` to go back. Its footprint ring
  is drawn, the rest is dimmed, and the compact strip is shown. At 630 px the Zoom out button is faded, spent at the
  fit (Task 8).

## The readability re-audit at `aededa9`

A fresh readability auditor re-checked Task 12d's tip, `aededa9`, on 2026-10-09, judging every rule afresh. It worked in a
detached worktree through port 5298, the QoS watcher running: `npm ci`, `npm run wasm`, `npm run build`, then
`READABILITY=1 npx playwright test --grep @readability --workers=1` (11 passed, 24.5 min), `CAPTURE=1 npx playwright test
--grep @capture --workers=1` (51 passed, 18.6 min) and `npx playwright test e2e/a11y.spec.ts --no-deps` (1 passed, 38.1 s),
with a scratch probe of the camera moves and the figures' rates. Its figures were read from that run's
`web/captures/readability/results.json` and `rates.json` and from the captures, which `@readability` and `@capture`
regenerate on any machine and which are never committed (`.gitignore:8`). The auditor's report stays outside the
repository, as the visitors' do; these are its measurements:

| Figure | Value | How it was read |
|---|---|---|
| Ground chroma at 3×, p50 | 17 in each Imagery scene, against Relief's 20 | capture pixels, e.g. `imagery-3100-1600x900-map-3x.png` against `valley-watch-3100-1600x900-map-3x.png` |
| The drape drawn | `imageryOn` 1 in all 27 Imagery scenes | `results.json` |
| Least `friendlyPx`; least drone edge over the drape | 56 (tick 3,100, 1600 × 900, the map; the gate 40); 5.7432… at 1366 × 768 and 1600 × 900, 6.0250… at 1366 × 630, `sidesOffInk` 0 | `results.json` |
| Label counts | 75 reference scenes: `overlaps`, `closePairs`, `hiddenHigh`, `outside` and `underChrome` 0, least `minGapPx` 2; the 27 Imagery scenes the same; the run sweep with the cover 0 ticks of 120 with a hidden label, without it 1 (tick 7,200); Truth 0 hidden, `unaccounted {}` | `results.json` |
| The yielding scale bar's words against their faded pill | 10.39:1 (`valley-watch-4200-1280x720`, `-11000-1366x630`, `-6000-1366x630` and `-4200-1920x1080`, each `-map-3x.png`), 10.35:1 (`-6000-1366x768`, `-11000-1600x900`); undimmed 13.47:1 (`-3100-1600x900-map-3x.png`) | capture pixels: the glyph core against the pill above and below the words |
| The compass's N while yielding | 9.95:1 and 10.02:1 | capture pixels |
| N1: a glyph pixel with a drone's stroke behind it | 3.81:1 measured (`valley-watch-11000-1366x630-map-3x.png`, the arch under "5"; `valley-watch-4200-1280x720-map-3x.png`, the arch under "m"); 3.78:1 computed, text ink over the friendly ink under the pill at 0.4 × 0.86 | capture pixels; `contrast.ts`'s formula |
| The area figures' rate | at most 3 changes in 5 s at 16×, label and Areas row agreeing on all 24 frames sampled | the auditor's probe |
| Figures' rates, a 5,000 ms window (limits 21 for clocks, 6 for the rest) | mid tier: clocks 10, figures 3, labels 3 (each area label 3), badges 2; near tier: clocks 10, labels 4 | `rates.json` |
| Camera moves | headless at 1600 × 900, map→3D 379.2 ms and 3D→map 392.1 ms from the first moving frame to still, frames drawn in software every 187.8–242 ms; under emulated reduced motion, no moving frame | the auditor's probe (`06-motion-rate.json`); the lengths themselves are `flight.ts`'s, each held at most 400 ms by value in `flight.test.ts` |
| Lines | profiles read 2 px: area outlines, the exercise boundary, the Highway corridor leader, the 4× leader and ellipse | capture pixels |
| Type | `minFontPx` 12 in all 75 reference and 27 Imagery scenes; `bannerAndFonts.outside` `[]` in all 6 states; five Plex files fetched, 88,992 B | `results.json` |
| Axe | 22 states, 0 violations | the a11y spec |
| N2: Junction watch | no label at the fit at tick 11,000, with 5 drones inside, at 1600 × 900, 1280 × 720 and 1366 × 630; labeled at 1366 × 768 and 1920 × 1080 and in every 3× and 3D view; at 1600 × 900, labeled at the fit at ticks 3,100, 4,200 and 6,000 | the captures, e.g. `valley-watch-11000-1600x900-map.png` |
| N3 | the draft outline and its vertex handle cross the words of a `4 SEARCHING` badge while a watch area is drawn | `m1c/valley-watch-3100-draw.png` and its two companions |
| D6 | the `GS` label stands while its symbol is under the opaque list panel | `m1-5/b-footprint.png`, `d-footprint-imagery.png` |
| N4 | the capture's `d-five-seconds.json` adds `named` and `fits`; this folder's key holds the answers alone, the same answers | the capture's JSON against `d-five-seconds.json` |

## The gates at Tasks 12d, 12e and 12f's tips

From the three tasks' reports, each gate run once on its tip (the browser suites on one worker, through port 5297, the QoS
watcher on):

| Gate | Task 12d's tip, `aededa9` (its fix round) | Task 12e's tip, `c0f3028` | Task 12f's tip, `b3e7964` |
|---|---|---|---|
| The engine untouched (`git diff --quiet 5d7f969 … -- crates`) | exit 0 | exit 0 | exit 0 |
| tsc · lint | clean | clean | clean |
| `npx vitest run` | 105 files, 1,131 passed, 9 skipped | 105 files, 1,135 passed, 9 skipped | 105 files, 1,139 passed, 9 skipped |
| Smoke (and a11y) | 68 passed (16.1 min); a11y 1 passed (38.4 s), 27 readings, 0 violations | smoke and a11y together, 70 passed (17.7 min) | smoke and a11y together, 70 passed (17.8 min) |
| `@readability` | 11 passed (21.5 min) | 11 passed (21.9 min) | 11 passed (21.9 min) |
| `@capture` | the five-seconds and `c-layers` specs, 5 passed (1.8 min); the whole suite 51 passed (16.4 min) at `b908a05`, whose last commit changed tests only | the five-seconds and `c-layers` specs, 6 passed (2.0 min) | the same, 6 passed (2.1 min) |
| Bundle (the start-load loop) | 365,931 B (358,823 + 7,108): +582 B on `b908a05`, +1,098 B on `ee47927` | 366,098 B (358,990 + 7,108): +167 B | 366,196 B (359,088 + 7,108): +98 B |

`@readability` read every count 0 at each tip, and `fewestFriendlyPx` 56 to 78 at Tasks 12e and 12f.

## Figures from Tasks 12c to 12f

Each figure the notes quote from a task's runs, with its run. Where a smoke test logs it, the line is quoted from Task
13's quiet run at `aac56d4` (below, "The smoke suite, quiet, with the new budgets"). The drag and jump rows are history
since PR #10's CI fix (below), which runs the drag windows at a 4 s figure clock and holds the clock across the jump; the
fix's own runs follow them.

| Figure | Quoted in | Its run |
|---|---|---|
| The grid's corner collision and split axis | the release note's limits | Task 12c's fix round, its `@readability` Imagery grid scenes and their captures: at 1366 × 768 northing 39 runs about 30 px under the tile's north edge, through the eastings' row, its left place meeting easting 18 and its right easting 27; at 1366 × 768, T+10:00, eastings 18–21 stand at the top and 22–27 at the bottom |
| Valley Watch (radio)'s first cut, 1,531.7 px, and its 193.6 px at 1500 px | design §3.2 | the laptop's strip smoke test logs `Valley Watch (radio) in the same replay: cut to 193.6 px at 1500 px, first cut below 1531.7 px` |
| Two clocks before one owner: 18 of 56 frames apart at 4× | the study note §9 | Task 12d's review, its probe sampling label and row every animation frame for 12 s at 4× |
| Before one owner: 10 of 73, 46 of 210, 20 of 195 and 14 of 222 labels apart from their rows | the study note §14 | Task 12d's fix round, the swarm test's four windows run against `b908a05`'s build, its red |
| One figure, one clock, since | the release note, the study note | the swarm test logs `one figure, one clock: {"playing":{"frames":15,"compared":74,"differ":[],…},"seek":{"frames":42,"compared":210,"differ":[],…},"view":{"frames":42,"compared":210,"differ":[],…},"viewSeek":{"frames":45,"compared":225,"differ":[],…},"send":{"frames":39,"compared":234,"differ":[],…}}` |
| A paused card: the drone card changing twice within about 0.5 s (+230 and +461 ms), the track card under View as once (+438 ms); a second NIS figure in the DOM, painted in none of 12 pauses | the release note's limits; design §4.7 | Task 12d's review, its probes sampling across a pause on every animation frame and every 50 ms |
| A dragged timeline lands its seeks: 119 of 120 | the build notes §4 | Task 12e, a 120-step slider drag (each step about 0.7 s on that machine, so a count, not a rate) |
| A drag in the Picture at the shipped 1 s clock, before PR #10's CI fix: landings about 455 ms apart, area figure changes 1,139 and 1,148 ms apart | the release note, the build notes, the study note §13, each as history | the swarm test logs `picture: a drag's landings and area figure changes, ms: {"landed":[233,684,1139,1594,2055,2512,2970,3431],"changes":[687,1826,2974]}`; Task 12f's own run read 1,132 and 1,137 ms |
| … with every landing read at once: gaps 232 to 461 ms | the same | Task 12f's mutant M12 (Task 12d's behavior), its run of the same window |
| A drag under View as at the shipped 1 s clock, before PR #10's CI fix: area figure changes 1,000 and 1,165 ms apart | the release note | the swarm test logs `under View as D3: a drag's landings and area figure changes, ms: {"landed":[449,917,1391,1396,2168,2862],"changes":[931,1931,3096]}`; the fix round's last four runs read `[918,2081,3263]`, `[915,3069,4249]`, `[935,2101,3268]` and `[921,2087,3238]` |
| … before the fix: gaps 224 to 694 ms | the same | the fix round's red run against `b3e7964`'s build: `227,690,451,232,224,694,228` |
| The lists under View as: rows 1 frame (Drones) and 2 frames (Tracks) after the answer, never an empty read | the release note; design §4.8 | the lists test logs `the lists under View as, from the switch: {"drones":{"frames":3,"answerToRows":1,"read":["\|0","1\|1"],"early":[],…},"tracks":{"frames":4,"answerToRows":2,"read":["\|0","11\|11"],"early":[],…}}` |
| … before: an empty read first, the Tracks rows 19 frames late | the same | Task 12f's red run of the lists test against `c0f3028`'s build |
| After a switch to View as, the area figures up to about 1.2 s later | the release note's limits; the build notes | the rule worked through: the switch's reading starts the figure clock, and the answer, which lands about 230–460 ms on (Task 12e measured 265 and 459 ms), is read at the next figure tick, a second after the switch and a drawn frame |
| The jump's premise, before PR #10's CI fix: 233 ms | the release note's fix round | the jump test's annotation `the landing's first frame came 233 ms after the jump's first frame (FIGURE_MS 1000)`; the fix round read 233 ms at the first jump in each run |
| Since PR #10's CI fix: the drags at a 4 s clock, the Picture's changes 4,107, 4,102 and 4,124 ms apart; the jump with the clock held, 233 ms, no tick struck | the release note, the build notes, the study note §13 | the swarm test logs `picture: a drag's landings and area figure changes, the figure clock at 4000 ms, ms: …` and the jump test annotates `the landing's first frame came 233 ms after the jump's first frame, the figure clock held`; below, "PR #10's CI fix", for each run |
| The review of Tasks 12e and 12f: ten mutants, five surviving; the fix round's 14, each killed by a test (N8 surviving the e2e and dying by the unit test) | the release note | the review's and the fix round's mutant tables |
| Under View as, a held watch area's outline and label vanishing at each landing for 230–470 ms | the release note's limits | the final whole-branch review's probe at `ade607b`: a 600 m watch area sent around D3, View as D3, twelve paused seeks between ticks 150 and 550; 12 of 12 landings blanked it in the conclusive run (9 of 12 and 2 of 10 in two earlier runs, with the area on the corridor's outline) |

## The final review and its code round

A fresh review of the whole branch at `ade607b` (2026-10-09) found it needing fixes: no Critical finding, two Important
(I-1, I-2) and seven Minor (m-1 to m-7). I-1, m-4 and m-5 were fixed in code by the round below; I-2, m-1, m-3, m-6 and
m-7 in the documents; m-2, the jump test's premise on CI, was stated as a risk, which PR #10's first CI run met (below,
"PR #10's CI fix"). A check of the documents against their sources, 112 rows covering about 300 figures and claims,
found five Important findings (the re-audit's, the tips' and Tasks 12c to 12f's figures uncited, CI's projection not
under the owner's ruling, the budgets' CI values halved) and sixteen Minor; each is fixed in these documents, the three
sections above among them.

| Finding | The fix | Its test | Measured |
|---|---|---|---|
| I-1: under View as, a watch area that left with the viewed drone's answer and came back was read off the clock on its return | `2bba4b1`: `AreaFigures.kept` holds each area's figure as of the last reading, by `areaKey`, apart from the published list, and a figure made for a new area between readings is kept with them; each reading replaces it, so a switch still clears to none yet, and a genuinely new area is still read at once | `areaFigures.test.ts`, `under View as a watch area that leaves with the answer…`; red on `ade607b`'s source: `expected [ [ 2, 3 ], +0 ] to deeply equal [ [ 1, 1 ], +0 ]` | The review's probe, run unchanged on the fix as a scratch spec (Valley Watch seed 1, View as D3, twelve seeks between ticks 150 and 550): `Probe watch` changed 6 times, gaps 1,136, 2,314, 1,149, 1,139 and 2,327 ms, at the same moments as Highway corridor's and North road's (`[2334, 3470, 5784, 6933, 8072, 10399]` ms for all three); on `ade607b`, 12 times, 716–954 ms apart. The label still leaves at each landing and comes back with the answer (m-6) |
| m-4: paused, the canvas stayed blank after a WebGL context restore until the next input | `4c482a4`: `RenderPacer` listens for `webglcontextrestored` on the canvas and asks a frame; the listener is removed on unmount | `RenderPacer.test.ts` (new): the restore asks one frame; red on `ade607b`'s pacer, 1 call where 2 were expected | The review's probe, run unchanged as a scratch spec: before the loss against after the restore with no frame asked, a mean per-channel difference of 0.00 (25.86 on `ade607b`); after one asked frame 0.00; Relief against Imagery 17.17 |
| m-5: the drape's loading cue and its failure toast followed the load, not the operator's choice | `ad38c8c`: the pure `imageryLoading(s)` (`imageryState` `loading` and Imagery chosen) drives the cue, and the failure toast is raised only while Imagery is chosen; the Basemap caption still reports a background load on Relief | `store.test.ts`, `the drape's load speaks only while Imagery is the chosen basemap…`; `53a7486`: the cue's selector, read from `StageChrome.tsx`'s source | — |

Mutants: 10, each applied to the committed file, its tests run and the file restored, and each killed: MA, MB, MB2 and MC
(I-1: the keep from the published list, a new area given none yet, a new area's made figure not kept, a reading merged
into `kept`), MD and MD2 (m-4: the listener not installed, never removed), ME1 to ME4 (m-5: the cue without its basemap
clause and inverted, the toast whatever the basemap and inverted). The cue's selector reverted to
`s.imageryState === 'loading'` survived the suite; it dies by `53a7486`'s test (1 failed of 72).

## PR #10's CI fix

PR #10's first CI run, `38026205082` (head `6937293`), passed the engine jobs and web shards 1 and 4, and failed one smoke
test on each of shards 2 and 3, each on its own timing premise (below, "CI's shards, measured on PR #10"):
- shard 3, the swarm test (`smoke.spec.ts:4947`): `picture: gaps between landings: 1450,1457`;
- shard 2, the jump test (`smoke.spec.ts:2471`): `premise: … 3 jumps, 1650, 1617, 1617 ms`.

**The cause.** Each premise was a wall-clock race between a seek's landing and the label layer's 1 s figure clock
(`FIGURE_MS`), and the runner's speed decided it. A seek lands when the worker's frame reaches the main thread, and the main
thread waits on frames drawn in software, each ending in a pixel read-back; on CI's 2 vCPUs a frame takes about a second,
so landings came 1.45–1.65 s apart, past `FIGURE_MS`. The jump test needed the landing's first frame within `FIGURE_MS` of
the jump's first, so that the landing's frame was no figure tick (a tick makes every text again and would hide a missing
rename); on CI a tick always came first, and its three tries repeated the same cost (the final review's m-2). The swarm
test's drag windows needed landings closer than `FIGURE_MS`; on CI each landing came more than a second after the last
reading and was read at once, rightly (changes 1,450 ms apart), but the window could no longer show the rule, and Task
12f's M12 (every landing read at once) would pass there. No product assertion failed.

**The reproduction at CI's speed.** The whole run started under one efficiency core (`start /affinity`), and the browser's
GPU process, where the software renderer draws and which launches outside the inherited mask, given the same core by a
scratch enforcer while the run lasted: frames 1,412 ms, the jump's landing 1,533–1,550 ms after its first frame (CI
1,617–1,650), the drags' landings 1,351–1,368 ms apart (CI 1,450–1,457); both premises failed with CI's messages. With the
renderer confined to two cores and the GPU process free, nothing slowed; with the GPU process confined too, the frame went
from under 300 ms to 669 ms and the jump's gap from 233 to 683 ms.

**The hook** (`70af062`). The label layer's figure clock, `figureClock = { ms: FIGURE_MS, ticks: 0 }`
(`web/src/ui/figureClock.ts`), exposed in `main.tsx` as `window.__skeinFigureClock` under a "Test use only" comment, as the
other `window.__skein*` hooks are (`__skeinImagery`, the label layer's switches): a writable module object that holds the
shipped value, read by the code directly. Its period times the labels' text refresh (`collectLabels`), the frame the layer
owes itself for it (`labelFrameDue`), the furniture read that rides it (`readsFurniture`) and the area figures' quiet period
after a reading (`readDue`); each refresh counts a tick. No app code writes it: it ships unset, its period `FIGURE_MS`, and
unset the layer behaves as before. Like the other hooks it is in the production build; gating the `window.__skein*` hooks
out of production builds is M7's ([roadmap](../../roadmap.md)). A test holds the clock with `Infinity`, never a large finite
period: the owed frame's timer fires at once past about 24.8 days.

**The tests** (`82b3772`):
- **The jump test** holds the clock from just before the click to the end of its frames, then puts it back and asks a
  frame. No frame in the window can be a figure tick on any runner, so only the landing can rename a track. The premise is
  now deterministic and self-checking: no tick struck in the window (`ticks` 0); one jump, no retry loop. The gap is kept as
  an annotation: `the landing's first frame came 233 ms after the jump's first frame, the figure clock held` here.
- **The swarm test's two drag windows** run with the clock at `DRAG_CLOCK_MS`, 4 s (`4 * FIGURE_MS`), set at the
  window's start and put back at its end, and assert landings closer than the period, at least two changes, and changes
  at least the period less 50 ms apart. 4 s is 2.8× CI's 1.45 s landings. The Picture drag's seeks now go 10 s apart
  from T+00:40 to T+04:40 and back: at 30 s steps round T+01:00 to T+05:00, nine landings to a round, about 4.1 s here,
  the 4 s ticks kept reading the same moment. The windows prove the rule at a 4 s period, not at the shipped 1 s; the 1
  s value is held by `rates.ts` (`readability.test.ts`'s cadence scan), the clock's use of it by the unit tests (unset
  is `FIGURE_MS`, and every cadence test runs on it), and the shipped period's browser behavior by the other smoke
  tests that wait on `FIGURE_MS`.
- **Unit tests for the hook:** `LabelLayer.test.ts` (unset, lengthened, held) and `areaFigures.test.ts` (the quiet period is
  the clock's).

| The two tests, three runs each (`--repeat-each=3`, one worker) | The jump test | The swarm test |
|---|---|---|
| Normal speed, quiet | 35.248, 36.904 and 37.531 s; the landing 233 ms after the jump's first frame, no tick struck | 59.503, 59.766 and 59.407 s; the Picture drags' landings about 455 ms apart, changes 4,107, 4,102 and 4,124 ms apart; the View-as drags' changes 4,004, 4,006; 4,002, 4,004; 4,006, 4,004 ms apart |
| CI's speed (one efficiency core, the GPU process with it; `6 passed (16.8m)`) | 181.4, 175.6 and 176.8 s; frames 1,484, 1,386 and 1,468 ms; no tick struck | 157.7, 157.1 and 153.8 s; the Picture drags' landings 1,331 to 2,731 ms apart, changes 4,064, 4,038 and 4,073 ms apart; the View-as drags' changes 8,100, 8,040; 4,083, 8,079; 8,096, 4,086 ms apart (some ticks fall on frames without the viewed drone's answer: slower than the clock, never faster) |

**Mutants**, each applied alone, the app built, the test run, the file restored:
- Task 12e's M5 (the driver passes no landing to `collectLabels`): killed at both speeds, the jump test reading
  `21.64 labelled T012, listed T015` on all 84 animation frames sampled (3 at CI's speed).
- Task 12f's M12 (every landing read at once): killed at both speeds, `picture: gaps between area figure changes:
  249,225,456,455,…` here and `1388,1362,1368,1412` at CI's speed, gaps that before the fix passed the old ≥ 950 ms bound
  at that speed.
- The hook's own, H1 to H6, each killed by the unit tests; H1 also in the browser, the jump test failing its new premise
  (`Expected: 0, Received: 1`).

**The swarm test's budget**, re-timed by the loaded rule (the test grew from 45.5 s at `6937293` to about 59.6 s; above,
"Loaded"): the measured runs on port 5297, one worker, while a second browser ran M1.5d's whole smoke suite on port 5299,
the QoS watcher on, two batches of three: 67.605, 66.634 and 64.066 s, then 82.555, 63.881 and 65.040 s. The slowest, taken
as 82.6 s: `ciTimeout(82_600)`, 82.6 s × 5.5 × 1.6 = 726.88 s (1,453.76 s on CI under `onCi`), up from `ciTimeout(54_900)`
(483 s; 966 s on CI); the spec's comment rounds it to 727 s. The jump test's stands at `ciTimeout(49_600)`: its time did not
grow (35.2–37.5 s, against 36.6 s in Task 13's suite).

### Round 2: run 2's failures

PR #10's second run, `38033224893` (head `82b3772`), passed the jump test (shard 2) and failed three other smoke tests
that run 1 had passed, on a runner about 1.5× slower than run 1's on the same jobs (below, "CI's shards, measured on PR
#10"): the time chip (`smoke.spec.ts:4458`, the glyph poll); the cards test (`:7040`, `the position changed in the
window`, 0); and the context ring's Imagery test (`:6055`, `failed` read where `loading` was expected, `@heavy`).

**Could the figure clock reach them?** No. No smoke test shares a page (no `beforeAll`, serial mode, shared context or
`test.use`): every test has its own page in a fresh context, and the hook's state dies with it. Within a test the jump test
and the swarm test's drags each put the clock back, the three failing tests never touch it, and the cards' figures do not
read it at all (they come from the drone query's answer, sampled by `useSampled` at `FIGURE_HZ`).

**The slow setting.** Round 1's one efficiency core with the browser's GPU process, plus a CPU load of its own on that
core (a scratch loop, busy 3 ms then idle about 7, at AboveNormal priority, holding about 16 % of the core), and `CI=1`,
so budgets double and `expect` waits 15 s, as on CI: 1.11× and 1.20× run 2 on the two tests timed with it. All three tests
failed there with run 2's messages. Behind the cards: at T+05:10, D7's card open, 20 s at 16×, the drone's answers
reached the page at 3,877, 5,813, 7,714, 9,627 … ms (about every 1.9 s), the card's Position changed 2–17 ms after each,
and a 1 s timer in the page fired only every 1.9 s, one canvas frame drawn between each: the main thread draws a frame in
software, then reads what waited.

**The causes and the fixes** (`fa64ec9`, `smoke.spec.ts` alone, no source change). Each is round 1's kind, a premise that
a runner's speed decides:
- **The time chip** played the run's last 20 ticks, half a second at 4×, then read the two glyphs in separate round trips;
  on the slow runner the run had ended before the first read. Now a mutation observer set up before `play()`, in the same
  `page.evaluate`, reads both glyphs, the control's name, the rate chip's title and the store's `playing` in the commit that
  shows the play: `{ label: 'Pause', glyphs: [pause, play], title: 'Playing', playing: true }`.
- **The context ring's Imagery test** read `imageryState` in a round trip after B while a 1.5 s per-file bound ran. Now a
  store subscription installed before the press records each state, and the record must read exactly
  `['loading', 'failed']`. At that speed the header's fetch, done only between frames drawn in software, also outlasted
  1.5 s, so the shortened bound is `STALL_BOUND_MS` = 8 s (the default 30 s), with two premises asserted: the stalled tile
  was asked for, and `failed` came at least the bound after `loading`.
- **The cards** test's rule is that the drone card's figures change no faster than its own clock (`useSampled` at
  `FIGURE_HZ`), however fast its query lands; on a slow runner a 5 s window can hold no answer, and a 1 s clock has nothing
  to hold back. Now the card is mounted again with its clock at `CARD_CLOCK_MS` = 8 s (the test maps the page's
  `setInterval` for exactly the sampler's 1 s period while the card mounts, asserts it took, and restores it before the run
  plays); the window runs twice the period and on until the position has changed twice, four periods at most. Premises:
  still playing, the answers outnumber the clock's reads (`elapsed / period + 1`), the position changed at least twice; the
  rule: Position, Speed and Altitude change at most that many times. A test-side mapping, not a product hook, since
  `LIST_HZ` equals `FIGURE_HZ` and a period keyed on the rate would slow the lists too.

**The sweep at CI's speed.** The whole default suite at the slow setting, one worker, the three fixes in: 1.4 h (5,038 s),
66 passed, 2 failed, 2 did not run (the `after` project, which depends on chromium passing). The three fixed tests passed:
the time chip 10.3 s, the context ring 145.5 s, the cards 189.8 s. It found two more:
- **Seek equals live** (`:2332`): `expect(live.length).toBeGreaterThan(20)` received 14, counting the frames playback posts
  in a fixed 3 s at 16×. Now the window runs 3 s and on until more than 20 frames have come, 20 s at most, with the premise
  that the run had not ended (24 frames over 5,994 ms at the slow setting).
- **The red toast** (`:3667`): step (b) received `[false, true, false, true]`, the toast closed before its growth, after
  round trips longer than its 8 s. Now steps (a) and (b) act in the page 5 s after the raise by the page's clock and read
  the toast in the commit that shows the change, asserting it was still up; from step (c), which tests words and focus, not
  the timer, the toast's `setTimeout` for `TOAST_MS` runs an hour (premise: exactly 4 such timers). The rule's bounds are
  unchanged: closed 7.9 to 9.5 s after the raise an acknowledgment left, at least 12.8 s after the first raise and 7.9 to
  9.5 s after the growth.

Both fixed, at the slow setting, with the `after` project: 4 passed in 7.2 min (seek equals live 9.6 s, the probe 43.3 s).
At normal speed, in the full smoke run at `fa64ec9`: the time chip 1.9 s, the context ring 35.4 s, the cards 43.5 s (31
answers over 16,022 ms, each figure changed twice, 3 reads at most), seek equals live 3.4 s (169 frames over 3,044 ms), the
red toast 45.2 s (closed 8,001 ms after a raise acknowledged at 5,000 ms, 13,002 ms after one grown at 5,000 ms, 8,002 ms
after the growth).

**Mutants**, one per fixed test, each applied alone, built, the test run at normal speed, the file restored; each killed:

| Test | Mutant (the rule it breaks) | Result |
|---|---|---|
| The time chip | `Hud.tsx`: playing shows the pause glyph | the glyphs read `[pause, pause]` in the commit that shows the play |
| The context ring (Imagery) | `store.ts`, `setBasemap`: a load never says it is loading | the record read `[]`, expected `['loading', 'failed']` |
| The cards | `DronePanel.tsx`: the card resamples on every answer, its clock bypassed | `Position changes over 16330 ms at 16×`, 30, at most 3 |
| Seek equals live | `timeline.ts`: the preview's frame also answers the seek | landed `400`, expected `481` |
| The red toast | `AlertToast.tsx`: a growth no longer restarts the 8 s | `closed 8002 ms after the first raise, 3002 after the growth` |

**Budgets**, re-timed by the loaded rule (above, "Loaded"; two batches of three on port 5297, one worker, while a second
browser ran the smoke suite on port 5299, the QoS watcher on):

| Test | Six loaded runs, s | Slowest | Budget (× 5.5 × 1.6; `onCi` doubles it on CI) |
|---|---|---|---|
| The context ring | 40.9, 39.3, 40.4, 40.3, 35.5, 39.4 | 40.877 s | `ciTimeout(28_900)` → `ciTimeout(40_900)`, 359.92 s (719.84 s on CI) |
| The cards | 52.6, 48.3, 45.4, 52.8, 50.1, 45.9 | 52.755 s | `ciTimeout(39_500)` → `ciTimeout(52_800)`, 464.64 s (929.28 s on CI) |
| The red toast | 52.0, 50.2, 47.5, 49.7, 53.8, 53.4 | 53.811 s | `ciTimeout(63_000)` kept: under 63 s |

The time chip is shorter than before and seek equals live unchanged at normal speed (3.4 s on the default 60 s), so
neither was re-timed. Round 3 raised the cards' budget again (below). On CI the shards grow by about the cards' and the
stalled file's added waits (some 11 s and 6.5 s of real time, in shards 3 and 4), not by their budgets.

**Limits and two notes, not changed:**
- The mutants were run at normal speed only; each fixed test also passed at the slow setting, so that the mutants die there
  too is inferred, not measured.
- The red toast keeps two absolute upper bounds (closed at most 9.5 s after the raise an acknowledgment left, and after the
  growth), which a busy main thread could stretch; at the slow setting the latest close was 8,334 ms, 1,166 ms inside.
- The three lenses' Truth-count window (`Truth's count over 5000 ms at 16×`) saw 0 changes in 14 of 16 runs; it asserts
  upper bounds only (at most 6 changes, none closer than `FIGURE_MS` − 50 ms, no write unchanged), so it passes on any
  runner but proves its rule only in a run where the count changes.
- The Plex test's fixed `test.setTimeout(60_000)` is not doubled by `onCi`: 24.3 s on CI run 2 (40 %), 52.5 s at the slow
  setting (87 %).

### Round 3: run 3's failure

PR #10's third run, `38044576932` (head `fa64ec9`), passed every test fixed in rounds 1 and 2 and failed one, the cards
test, on shard 3 (`smoke.spec.ts:7192`): `premise: the answers outnumber the card clock's reads (3)`, expected more than
3, received 3. Its log: `cards: the drone card's facts changed over 17577 ms at 16×, its clock at 8000 ms (3 reads at
most), 3 answers landed: {"Position":2,"Altitude":2,"Speed":2,"From GS":2,"Last report":1}`.

**The cause.** CI's runner landed the drone's answers about 5.9 s apart, where round 2's slow setting landed them about
2.6 s apart, so the 8 s clock had answers to hold back there and not on CI. Shard 3's other tests took in run 3 what they
took in run 2 (the map under the docked card 28.2 s, the lens bar 26.1 s), so CI is not slower overall than that setting:
the answers are paced by the query's round trip (`QueryPoller`: one query out at a time, polled at `QUERY_HZ`, answered by
the worker between its loops, delivered by the page between its frames), which a runner's mix of threads sets, not its
speed alone. A period fixed in advance can be outrun.

**The reproduction.** Round 2's setting with a heavier load, two loads on the same efficiency core, each busy 5 ms then
idle 5 ms (the heavy setting): the test at `fa64ec9` failed with CI's message, `the drone card's facts changed over 21353
ms at 16×, its clock at 8000 ms (3 reads at most), 3 answers landed`, its answers about 7.1 s apart. One such load was not
enough (6 answers in 16.7 s; passed).

**The fix** (`540e00b`, `smoke.spec.ts` alone): the test plays the card's clock itself. While the card mounts again, the
page's `setInterval` gives the sampler's 1 s interval an hour and hands the test its handler, exactly one (a premise), and
is put back. At 4×, three times, the test waits until 3 new answers about the drone have landed (60 s at most) and then
calls the clock once; 3 more answers then land with no read. The answers outnumber the reads by construction, on any
runner whose answers land within 20 s of each other, and the test fails loudly beyond that. Premises: each of the four
waits had its 3 answers, and the run still playing; the positive control, the position changed at least twice. The rule:
Position, Speed and Altitude change at most once per read, 3 over 12 answers or more. At 4×, not 16×: from T+05:10 Valley
Watch has 55 s of wall time left at 16× and 222 s at 4×, and twelve answers 7 s apart take 84 s.

| Setting | Runs | The window's log | The test |
|---|---|---|---|
| Normal speed | 1 + 3 | 12 answers in 6.6–7.4 s, one every 550–617 ms; Position 3, Speed 3, Altitude 2–3 changes | 33.9, 35.6, 34.4 s (3 of 3) |
| Round 2's slow setting | 3 | 12 answers in 38.7–48.3 s, one every 3.2–4.0 s; Position 3 each, Speed 1–3, Altitude 2–3 | 228.7, 212.3, 222.4 s (3 of 3) |
| The heavy setting | 1 | 12 answers in 99.8 s, one every 8,313 ms (waits 31.8, 23.7, 24.1, 20.2 s); Position 3 | 412.3 s |

**The mutant** (the card resamples on every answer, `DronePanel.tsx`'s answers key with the answer's tick) dies at both
speeds tried: `Position changes over 12 answers and 3 reads of the card's clock`: 7 at normal speed (Speed 7, Altitude 5),
13 over 13 answers at round 2's slow setting (Speed 12, Altitude 9).

**The budget**, by the loaded rule (two batches of three on port 5297 while a second browser ran the smoke suite on port
5299, the QoS watcher on): 43.7, 42.9, 63.9, 42.5, 46.3 and 40.7 s, the window 8.2 to 9.3 s in each (one answer every 681
to 771 ms). Quiet, the test is shorter than round 2's (33.9 to 35.6 s against 43.5 s), but the slowest loaded run, 63.9 s,
is over round 2's 52.8 s, so the budget follows it: `ciTimeout(52_800)` → `ciTimeout(63_900)`, 63.9 s × 5.5 × 1.6 =
562.32 s (1,124.64 s on CI); the outlier's extra time fell outside its window. On CI the test grows by the window, about
12 answers × 5.9 s, some 71 s against run 3's 17.6 s, so shard 3 by about a minute.

**Gates:** typecheck and lint clean; `npx vitest run` 106 files, 1,153 passed, 9 skipped. No full smoke run: the change is
the one test's window, no smoke test shares a page or state (above, "Round 2"), and the page's `setInterval` is put back
before the window and the held interval cleared when the card unmounts. A test-only change: no build or bundle figure.

### Round 4: run 4's failure

PR #10's fourth run, `38048585103` (head `540e00b`), passed shards 1, 3 and 4, shard 3 whole for the first time, the
cards test holding, and failed shard 2 on a test no run had failed, M1.5a's long-seek status test, "a seek far past the
frame drawn says where it is, clear of the other chrome, until it lands" (`smoke.spec.ts:2773`): at `:2805`
`expect(seen.during).toMatch(…)` received null, in 1.6 s.

**The cause, the opposite shape of rounds 2 and 3:** there the page waited on a slow worker; here a fast worker beat a slow
page. A far seek's status shows at once (the target more than `SETTLE_STATUS_TICKS`, 500, past the frame drawn, React
committing it in a microtask) and goes as the exact frame is drawn. The test sought Test Ridges to its end with
`lookahead=0` (the whole run to simulate, about 270 ms here), waited two animation frames (`painted()`) and then read the
pill; a runner drawing a frame in about a second lands that seek inside the two frames, and the pill comes and goes
unread.

**The reproduction:** CPU throttling through the browser's DevTools protocol at rate 4 on every page, by a scratch hook
taken out before the commit (a main-thread loop ran 4.5× slower at rate 4): the test at `540e00b` failed 2 of 6 with CI's
failure, `Received has value: null`.

**The fix** (`7ab8d2c`, `smoke.spec.ts` alone): the pill is read in the commit that mounts it, from a mutation observer set
before the seek: its first text, the live region's words in the same commit, its `aria-hidden` and roles, and its box and
overlaps with the furniture at that moment. Premise: it showed. The test also asserts the far-seek rule's "at once", the
first mutation before a zero-delay timer set just after the seek call. Rate 4: 6 of 6; normal speed: 3 of 3. Its mutant
(the far-seek clause removed, so a far seek waits its 250 ms like a near one) dies at both speeds.

**Two sweeps of the whole default suite:**
- **Throttled at rate 4** (`CI=1`, one worker): 70 passed in 21.4 min, against 18.4 min at normal speed. The throttle slows
  script, not drawing (a frame is drawn in the GPU process, which it does not slow): the tests that are mostly script ran
  2 to 2.5× slower, the median test 1.21×.
- **Slow frames, a fast worker** (the run's GPU processes alone on one efficiency core under two loads, the page's main
  thread and the worker on every core, plus rate 4): CI's shape, frames of 260 to 525 ms on Test Ridges and a seek landing
  within two of them. 59 passed, 9 failed, 2 not run (the `after` project) in 2.0 h, about 2.5× slower than CI on the
  frame-heavy tests. Four failures were races, each fixed: the red toast's absolute bound (`closed 14338 ms after its
  raise`), the swarm test's fixed 4 s drag clock (landings 3.6 to 7.3 s apart), the drape cue's `pauseAt` (`Cannot
  fast-forward to the past`) and the lists' Space pairs (the tick they left was the runner's). Five were budgets, each
  judged against CI's own times and left: the event strip's pixel poll (CI 1.2 min for the whole test), the wheel test
  (CI 1.7 min), the tactical map (CI 16.4 s), the Plex test (CI 24.3 s) and the banner (CI 44.1 s).

**The races, fixed:**
- **The red toast's upper bounds:** beside each raise the page sets a timer of its own for `TOAST_MS`, and the close must
  come no later than it fires, so the page's lateness delays both alike; the lower bounds stay (7.9 s; 12.8 s from the
  first raise), as timers never fire early. At the GPU setting: closed 14,374 and 14,300 ms after the raise, before the
  page's own 8 s, 2 of 2. Its mutant (the toast's timer at `TOAST_MS + 1500`) dies at both speeds.
- **The swarm test's drag clock:** its period is measured first, four seeks each sent once the one before landed, and set
  to at least 4 s and at least three times the slowest landing gap (here 444 to 451 ms, so 4 s; at the GPU setting 3.6 to
  7.2 s, so 22 s). Each figure change is stamped with its frame's own time (`document.timeline.currentTime`), not when the
  observer ran after the frame's render: at round 2's slow setting two changes had read 10,701 ms apart at an 11 s clock,
  and now 11,016 and 11,000 ms, 10,999 and 11,000 ms (2 of 2); here 4,000 ms exactly.
- **The drape cue's paused clock:** paused a minute past the page's own clock as read, not a second past the test
  process's.
- **The lists' scene:** back to T+05:10, the seek's landing waited for, after the last Space pair.

**A static audit** of every assertion in `smoke.spec.ts` and `a11y.spec.ts` that samples a state at a moment where
something comes and goes, and of every read of transient chrome: 37 sites, 14 fixed and 23 judged fine.
- **Fixed:** the far seek (CI run 4); a later tick after a fixed 1.2 s of play, and a mark back under the pointer 100 ms
  after a drag, now polled; the reference scenes' labels and the label click's target after fixed waits, now
  `framesSettled` (a quiet stretch scaled to the runner's frame); the alerts focus after a wait in the test's process, now
  on the page's clock; three refusal or failure notices of 4 s, now held (`holdNotices`, in 17 tests in all); and the five
  from the GPU sweep (the red toast, the swarm's period and its stamps, the drape cue, the lists).
- **Fine:** a counter or an observer records the state (a held Space's toggles, the handoff's pulse); the state lasts
  (the alerts panel after a landing, the notice line's box); the order is by frames, not time (the chevron, the focus after
  Escape, a spent zoom button, a fly's footprint the test drives); a negative check with nothing pending (the event strip,
  a pending order while paused, no frame in 1.5 s at three trail sites); or the notice or toast is held.
- **Still vacuous:** the three lenses' Truth-count window, fine on any runner (upper bounds only) but seeing a change in
  only 2 of 16 runs logged; left to the owner (above, "Round 2").

**Budgets**, by the loaded rule (two batches of three of the four tests whose time or timing changed, on port 5297, while
a second browser ran the smoke suite on port 5299, the QoS watcher on):

| Test | Six loaded runs, s | Slowest | Budget (× 5.5 × 1.6; `onCi` doubles it on CI) |
|---|---|---|---|
| The reference scenes | 37.1, 36.6, 35.4, 37.4, 37.5, 32.0 | 37.5 s | 25.1 s × 5.5 × 1.6 = 220.88 s → `ciTimeout(37_500)`, 330 s (660 s on CI) |
| A click on a label | 16.8, 17.6, 13.8, 15.3, 16.4, 12.0 | 17.6 s | 16.0 s × 5.5 × 1.6 = 140.8 s → `ciTimeout(17_600)`, 154.88 s (309.76 s on CI) |
| The red toast | 51.3, 48.6, 49.4, 53.9, 49.9, 47.1 | 53.9 s | `ciTimeout(63_000)` kept |
| The swarm | 64.7, 64.8, 63.9, 63.0, 62.6, 67.2 | 67.2 s | `ciTimeout(82_600)` kept |

Quiet, the reference scenes went from 16.3 to 31.9 s (`framesSettled` per scene) and the label click from 9.5 to 11.5 s.

**Gates:** typecheck and lint clean; `npx vitest run` 106 files, 1,153 passed, 9 skipped (a test-only change); smoke and
a11y in full at normal speed, 70 passed (18.7 min), axe 0 violations in all 27 readings (seek equals live 169 frames over
3,068 ms; the red toast closed 8,001 ms after a raise and after a growth; the swarm's landings 231 to 445 ms apart, its
clock 4 s); the 13 changed tests 3 of 3 each at rate 4 (39 passed, 22.4 min), and the swarm test 3 of 3 again there after
its stamp fix. Both mutants, the far seek's and the toast's, killed at normal speed and at rate 4.

**Noted, not changed:** at the first test of one run at the GPU setting, `window.__skeinStore` read undefined in the
setup's first wait, 212 ms in. It did not repeat in two reruns, and the store is set synchronously at module load
(`main.tsx:22`); the fixer rebuilt `dist/` during that run, the likeliest cause.

## The final figures at `7ab8d2c`

The final tip, `7ab8d2c`: Tasks 12a to 12f, the fix round of the review of Tasks 12e and 12f (`aac56d4`), the final
review's code round (`2bba4b1`, `4c482a4`, `ad38c8c`; `53a7486` adds one unit test), the owner's rulings recorded
(`6937293`, documents only) and PR #10's CI fix (`70af062`, `82b3772`; round 2, `fa64ec9`; round 3, `540e00b`; round 4,
`7ab8d2c`; each round from the second `smoke.spec.ts` alone). The release note's "On the final code" cites this section
(M1.5d Task 13). Neither the code round nor the CI fix changed placement: the code round left `LabelLayer.tsx`
untouched (`git diff --quiet ade607b 53a7486 -- web/e2e web/src/scene/LabelLayer.tsx` exits 0), and the CI fix only
reads the layer's period from the hook, `FIGURE_MS` unless a test sets it. So `@readability`, two of the three loaded
re-times, the quiet smoke run and the CI projection below stand as taken at `aac56d4`, and the captures as taken at
`ad38c8c`.

### The gates at `7ab8d2c` (round 4's, run once)

| Gate | Result |
|---|---|
| `git diff --quiet 5d7f969 7ab8d2c -- crates` | Exit 0 (run again here); `git diff fa64ec9 7ab8d2c -- web/src` empty |
| `npm run typecheck` · `npm run lint` | Clean |
| `npx vitest run` | 106 files, 1,153 passed, 9 skipped |
| Smoke and a11y in full (the default projects, one worker) | 70 passed (18.7 min); axe 0 violations in all 27 readings |
| The changed tests at rate 4 | All 13, 3 of 3 each (above, "Round 4") |
| The bundle | No source file changed since `fa64ec9`: the same code as its 366,695 B (below), whose figure moves by a byte with the commit |

### The gates at `540e00b` (round 3's, run once)

| Gate | Result |
|---|---|
| `git diff --quiet 5d7f969 540e00b -- crates` | Exit 0 (run again here); `git diff fa64ec9 540e00b -- web/src` empty |
| `npm run typecheck` · `npm run lint` | Clean |
| `npx vitest run` | 106 files, 1,153 passed, 9 skipped |
| The cards test | 3 of 3 at normal speed, 3 of 3 at round 2's slow setting, 1 of 1 at the heavy setting (above, "Round 3") |
| Smoke and a11y in full | Not run on round 3, a single test's change: as last run in full at `fa64ec9` (below), 70 passed (18.4 min) |
| The bundle | No source file changed since `fa64ec9`: it stands at 366,695 B (below) |

### The gates at `fa64ec9` (round 2's, run once)

| Gate | Result |
|---|---|
| `git diff --quiet 5d7f969 fa64ec9 -- crates` | Exit 0 (run again here); `git diff 82b3772 fa64ec9 -- web/src` empty |
| `npm run typecheck` · `npm run lint` | Clean |
| `npx vitest run` | 106 files, 1,153 passed, 9 skipped (as round 1: no source file changed) |
| Smoke and a11y in full (the default projects, one worker) | 70 passed (18.4 min); axe 0 violations in all 27 readings. Round 2's five tests as above, "Round 2" |
| The CI-speed sweep | 66 passed, 2 failed and fixed, 2 not run and then passed at that setting (above, "Round 2") |
| `@readability`, `@capture` | Not run: no source file changed since `82b3772`; as at `aac56d4` and `ad38c8c` (below) |

### The build and the bundle at `fa64ec9`
The start-load loop over round 2's build: `index-Coe7BpSf.js` 359,587 B and `index-D2FVzlZi.css` 7,108 B, **366,695 B**,
38,037 B under the 404,732 B ceiling (OD31). Round 2 changed no source file. The build embeds `__BUILD_COMMIT__`
(`vite.config.ts`: the short HEAD, with `-dirty` when tracked files differ) in the lazy `ProbePanel` chunk, which the
entry names by its content hash, so the entry's hash and its gzipped size (±1 B, the string's compression) change with
each commit and with a dirty tree: round 1's 366,696 B (`index-C68DKBV0.js`), round 2's 366,695 B and round 4's
366,694 B (`540e00b-dirty`, `index-DKPozk55.js`) are the same code. Two builds in a row match; builds at different
commits do not.

### The gates at `82b3772` (the CI fix's, run once)

| Gate | Result |
|---|---|
| `git diff --quiet 5d7f969 82b3772 -- crates` | Exit 0 (run again here) |
| `npm run typecheck` · `npm run lint` | Clean |
| `npx vitest run` | 106 files, 1,153 passed, 9 skipped: 1,149 before, and the hook's four new tests |
| Smoke and a11y in full (the default projects, one worker) | 70 passed (18.4 min); axe 0 violations in all 27 readings. Among them the jump test 35.1 s and the swarm test 60.1 s, its drags' changes 4,073 ms apart in the Picture, 4,004 and 4,003 ms under View as |
| `@readability`, `@capture` | Not run on the CI fix, which changed no placement and no capture spec: as at `aac56d4` and `ad38c8c` (below) |

### The build and the bundle at `82b3772`
The start-load loop over the CI fix's build: `index-C68DKBV0.js` 359,588 B and `index-D2FVzlZi.css` 7,108 B, **366,696 B**:
+42 B on `ad38c8c`'s 366,654 B (the hook's module and its `window` line), 38,036 B under the 404,732 B ceiling (OD31),
+5,179 B over the measured close (`92b6f99`, 361,517 B) and +14,492 B over M1.5c's close (352,204 B).

### The gates on the final review's code round (run once)

| Gate | Result |
|---|---|
| `git diff --quiet 5d7f969 53a7486 -- crates` | Exit 0 (run again here) |
| `npm run typecheck` · `npm run lint` | Clean, at `ad38c8c` and at `53a7486` |
| `npx vitest run` | 106 files, 1,149 passed, 9 skipped, at `53a7486`; 1,148 at `ad38c8c` (105 files and 1,145 at `ade607b`): the new `RenderPacer.test.ts`, and the I-1, m-4, m-5 and selector tests |
| Smoke and a11y in full (the default projects, one worker) | 70 passed (18.5 min) at `ad38c8c`, the smoke file 17.4 min; axe 0 violations in all 27 readings, 22 named states and 5 structure checks |
| `@readability` | Not run on the code round: it changed no placement code, and area labels rank by the frame's live count. As at `aac56d4` (below): 11 passed (21.8 min), every count 0 |
| `@capture`, the five-seconds and `c-layers` specs (one worker) | 6 passed (2.1 min) at `ad38c8c`; `d-five-seconds`' custody, trouble and swarm equal this folder's `d-five-seconds.json` at both ticks. At T+05:10 the 1600 × 900 shot named four areas (`Highway corridor · P2 · 35`, `North road · P2 · 8`, `Northwest spur · P2 · 4`, `Northeast basin · P2 · 0`), Junction watch's label not placed; the other three fits named all five at both ticks. Four more runs of `d-five-seconds` (`--repeat-each=4`, 4 passed, 4.3 min) each named all five at T+05:10, with `Junction watch · P1 · 2`: 4 of 5 runs at this tip. At T+01:00 the 1600 × 900 shot left Junction watch unnamed in all five runs (named at the three other fits) |

Junction watch's place at that fit is the label placement's timing (below, at `aac56d4`); the capture reports it and
gates nothing on it (OD42 1).

### The build and the bundle at `ad38c8c`
`npm run build` at `ad38c8c` (the code round's), then the start-load loop: `assets/index-D2idl-bi.js` 359,546 B and
`assets/index-D2FVzlZi.css` 7,108 B, **366,654 B**: +104 B on `aac56d4`'s 366,550 B (the JS gained 104 B, the CSS
unchanged), 38,078 B under the 404,732 B ceiling (OD31), +5,137 B over the measured close (`92b6f99`, 361,517 B) and
+14,450 B over M1.5c's close (352,204 B). The entry names the lazy `ProbePanel` chunk by a hash of its content, and that
chunk embeds the build commit, so a later test- or docs-only commit can move the bundle by a byte: the final review read
366,551 B at `ade607b`, two commits after `aac56d4`'s 366,550 B that changed tests and documents only. `53a7486` changes
a unit test only.

### The gates on `aac56d4` (the fix round's, run once on that tree)

| Gate | Result |
|---|---|
| `git diff --quiet 5d7f969 aac56d4 -- crates` | Exit 0 (run again here) |
| `npm run typecheck` · `npm run lint` | Clean |
| `npx vitest run` | 105 files, 1,145 passed, 9 skipped |
| Smoke and a11y in full (the default projects, one worker) | 70 passed (18.3 min): the 68 smoke tests (`grep -cE "^test\(" web/e2e/smoke.spec.ts`), axe and the probe spec; axe 0 violations in all 27 readings, 22 named states and 5 structure checks (counted from `a11y.spec.ts`, unchanged since `ee47927`) |
| `@readability` in full (one worker) | 11 passed (21.8 min): across the 115 scene records in `results.json`, `overlaps`, `closePairs`, `hiddenHigh`, `outside`, `underChrome` and `outsideOrUnder` all 0, `fewestFriendlyPx` 56 to 78 |
| `@capture`, the five-seconds and `c-layers` specs (one worker) | 6 passed (2.0 min); `d-five-seconds`' custody, trouble and swarm equal this folder's `d-five-seconds.json` at both ticks; at T+05:10 the 1600 × 900 shot names all five areas: `Highway corridor · P2 · 35`, `North road · P2 · 8`, `Northwest spur · P2 · 4`, `Northeast basin · P2 · 0`, `Junction watch · P1 · 2` |

In the fix round's first capture pass (on `c0b45c5`) that shot named four, Junction watch unplaced. Ten runs of each
build, alternating: `b3e7964` named five in 9 of 10, `aac56d4` in 10 of 10. Junction watch's place at that fit is the
label placement's timing, older than the fix round; the capture reports it and gates nothing on it (OD42 1). At the
final tip it named five in 4 of 5 runs (above).

### The build and the bundle at `aac56d4`
`npm run build` in the Task 13 worktree at `aac56d4` (its app code; the one change under `web/`, `smoke.spec.ts`'s comments
and budgets, reaches no build), then the start-load loop:
```
$ cd web && for f in $(grep -oE 'assets/[^"]+\.(js|css)' dist/index.html | sort -u); do printf '%s ' "$f"; gzip -c "dist/$f" | wc -c; done
assets/index-D2FVzlZi.css 7108
assets/index-wIujy0HT.js 359442
```
**366,550 B** (JS 359,442 + CSS 7,108), as the fix round read it: 38,182 B under the 404,732 B ceiling (OD31); +354 B
over `b3e7964` (366,196 B), +5,033 B over the measured close (`92b6f99`, 361,517 B) and +14,346 B over M1.5c's close
(352,204 B).

### Three smoke budgets re-timed under load
By the loaded rule (above, "Loaded"): the measured runs on port 5297, one worker, while a second browser ran M1.5d's whole
smoke suite on port 5299 (one worker, the default projects: 70 passed in 21.1 min, under the load it shared), the QoS
watcher running throughout. Two batches of three runs each (`--repeat-each=3`): the first read by the list reporter,
which prints tenths of a minute above 60 s; the second by the JSON reporter too, to the millisecond. Each budget is the
slowest of the six, × 5.5 × 1.6 (`ciTimeout`).

| Test (`smoke.spec.ts`) | First batch, s | Second batch, s | Slowest | Budget (× 5.5 × 1.6; `onCi` doubles it on CI) | Quiet, before |
|---|---|---|---|---|---|
| `] to a handoff pauses …` (the jump test) | 45.6, 47.3, 43.9 | 49.589, 41.790, 43.446 | 49.6 s | `ciTimeout(49_600)`, 436 s (872 s on CI) | 38.2 s (336 s) |
| `the red toast: …` | 54.3, 1.0m, 56.9 | 57.821, 54.580, 47.661 | under 63 s, taken as 63 s | `ciTimeout(63_000)`, 554 s (1,108 s on CI) | 46.6 s (410 s) |
| `where the swarm works is named …` | 53.4, 52.6, 54.9 | 51.225, 50.917, 47.780 | 54.9 s | `ciTimeout(54_900)`, 483 s (966 s on CI) | 47.1 s (414 s) |

The load stretched the three by about 1.2 to 1.4× over their quiet runs below. Since PR #10's CI fix the swarm test's
budget is `ciTimeout(82_600)` (above, "PR #10's CI fix"), and since its round 2 the context ring's `ciTimeout(40_900)`
(the red toast's kept) and since its round 3 the cards' `ciTimeout(63_900)`, and since its round 4 the reference scenes'
`ciTimeout(37_500)` and the label click's `ciTimeout(17_600)`, the red toast's and the swarm's kept (above, "Round 2",
"Round 3" and "Round 4"). The lists
test was not re-timed: it stands at 169.8 s (1,494 s; 2,988 s on CI), from its quiet runs of 150.5, 151.0 and 150.2 s
(the fix round's).

### The smoke suite, quiet, with the new budgets
Then, the machine quiet but for the watcher, the default projects on port 5297, one worker: **70 passed (18.5 min)**, the
chromium tests summing 1,043.6 s, axe 37.5 s and the probe spec 26.0 s. Among them: the jump test 36.6 s, the red toast
test 47.4 s, the swarm test 46.1 s, and lists and instruments 149.3 s.

### CI's shards, projected again
As in Step 5 ("M1.5d's shards, projected"): each test's time in the quiet run above × its own ratio on M1.5c's PR (CI ÷
local, the same test at `5d7f969`, matched by its title), and the tests M1.5c did not have (the strip at 1280, the swarm
test, the area-neighbor test, the drape's cue, the focus audit) × 3.21; then each runner's setup as on the PR, and on
shard 2 the `after` project at its two ratios (axe 37.5 s → 94.5 s, the probe spec 26.0 s → 45.1 s). The shards are the
matrix's, listed with `--list` on the committed file (`--grep-invert @heavy --fully-parallel --shard=i/3`, and
`--grep @heavy`). **Projected, not measured.**

| Shard | Its tests | Here | Each test at its own ratio | All at 3.21 |
|---|---|---|---|---|
| 1 | 21 tests, `smoke.spec.ts:295` to `:2135` | 230.1 s | **17.9 min** | 14.0 min |
| 2 | 21 tests, `:2173` to `:3976`; the unit checks; the `after` project | 197.4 s + 63.5 s | 13.1 min | 15.2 min |
| 3 | 20 tests, `:4027` to `:7969` (the camera at its limits last) | 301.0 s | **17.9 min** | **17.8 min** |
| 4 | `@heavy`: the area-neighbor test, the cursor readout, the context ring, play-click-pause, lists and instruments, the focus audit | 315.1 s | **18.0 min** | **18.2 min** |

**The worst shard projects to 18.0 min** (shard 4, at each test's own ratio; 18.2 min at 3.21), and three of the four
project past about 15 min, against Task 11's 14.8, 13.6, 14.6 and 13.9 min. Since that projection came Task 12's four new
smoke tests (the strip at 1280, the swarm test, now 46.1 s, the area-neighbor test in `@heavy`, the drape's cue) and the
grown ones: the jump test from 19.8 s (its budget comment's slowest quiet run, Task 10's fix round) to 36.6 s; the red
toast from 43.2 s (its comment's slowest of M1.5c Task 10's fix round) to 47.4 s; lists and instruments from 136.0 s (Step
5's table) to 149.3 s.

**These shards were projected; PR #10 measures them (below, "CI's shards, measured on PR #10").** Under the owner's ruling
(2026-10-04), a fifth web runner is added only if a real shard exceeds about 15 min, and that is the owner's call. It
would need the tags rebalanced, since the `@heavy` tests share one runner, which a fifth `--shard` part would not
relieve, and project to 18.0 min on it; spread perfectly, five runners carry about 13.7 min each (13.4 at 3.21). M1.5c's
PR is the precedent: its shards projected past 15 min (16.5, 18.3, 17.4 and 13.9 min) and measured 12.9, 7.9, 13.9 and
7.3 min in its first run.

**The jump test's premise on CI**, as Task 13 judged it: the test asserted that the landing's first drawn frame came
within `FIGURE_MS` of the jump's first frame (Task 12e+12f fix round, m6), and after three jumps that missed it, failed with
the gaps. Here the gap was 233 ms; at CI's 3.21× it would have read about 750 ms, but the gap is one worker seek (1.3–2× on
CI) plus at least one frame drawn in software (4–7×), so the risk was judged moderate. PR #10's first run missed it at
1,617–1,650 ms, and the CI fix replaced the premise with a held clock (above, "PR #10's CI fix").

### CI's shards, measured on PR #10

Each job's time as the run reports it.

| Job | Run 1, `38026205082` (head `6937293`) | Run 2, `38033224893` (head `82b3772`) | Run 3, `38044576932` (head `fa64ec9`) | Run 4, `38048585103` (head `540e00b`) | Run 5, `38069881529` (head `7ab8d2c`) |
|---|---|---|---|---|---|
| rust | 7 min 5 s | 8 min 25 s | 8 min 21 s | 8 min 22 s | 8 min 24 s |
| custody | 6 min 0 s | 7 min 29 s | 8 min 55 s | 9 min 13 s | 7 min 54 s |
| contact | 4 min 4 s | 6 min 13 s | 6 min 15 s | 6 min 23 s | 5 min 38 s |
| parity | 14 min 24 s | 13 min 52 s | 13 min 20 s | 16 min 26 s | 17 min 1 s |
| web, shard 1 of 4 | 15 min 43 s | 15 min 41 s | 15 min 48 s | 16 min 16 s | 16 min 43 s |
| web, shard 2 of 4 | 14 min 3 s; the jump test failed | 10 min 43 s | 10 min 51 s | 10 min 59 s; the long-seek status test (`:2805`) failed | 15 min 50 s |
| web, shard 3 of 4 | 12 min 13 s; the swarm test failed | 19 min 53 s; the time chip (`:4458`) and the cards test (`:7040`) failed | 18 min 9 s; the cards test (`:7192`) failed | 12 min 53 s | 19 min 4 s |
| web, shard 4 of 4 (`@heavy`) | 12 min 24 s | 17 min 44 s; the context ring's Imagery test (`:6055`) failed | 14 min 34 s | 11 min 34 s | 18 min 27 s |

A shard that held a failing test is not a whole measure. In run 1 those were shards 2 and 3: the swarm test stopped
after 45.3 s, at its first drag window, where it takes about 60 s here whole since the CI fix, and the jump test made
three jumps, where it now makes one. Shards 1 and 4, every test passing, took 15 min 43 s and 12 min 24 s, against 17.9
and 18.0 min projected. In run 2 they were shards 3 and 4, each with a test failing on a premise that round 2 replaced;
shards 1 and 2, every test passing, took 15 min 41 s and 10 min 43 s. Run 2's runner was about 1.5× slower than run 1's
on the same jobs (contact 4 min 4 s → 6 min 13 s; shard 4 12 min 24 s → 17 min 44 s). In run 3 it
was shard 3 alone, the cards test failing on round 2's premise; shards 1, 2 and 4, every test passing, took 15 min 48 s,
10 min 51 s and 14 min 34 s. In run 4 it was shard 2 alone, the long-seek status test failing; shards 1, 3 and 4, every
test passing, took 16 min 16 s, 12 min 53 s (shard 3 whole for the first time) and 11 min 34 s. Run 5 passed: every job
green and all four shards whole, at 16 min 43 s, 15 min 50 s, 19 min 4 s and 18 min 27 s.

**Run 4 against run 5, by the list reporter's per-test times** in each shard's log. The sum of the test times by shard:

| Shard | Run 4, min | Run 5, min |
|---|---|---|
| 1 | 14.5 | 14.9 |
| 2 | 8.4 | 13.0 |
| 3 | 11.4 | 17.5 |
| 4 (`@heavy`) | 10.2 | 16.8 |

Tests round 4 left untouched grew 50 to 75 % in run 5's shards 2 to 4: the camera at its limits 120 → 192 s, paused and
still 96 → 168 s, the cursor readout 66 → 126 s, and the area-neighbor test (`an area's label never stands in a
neighbour`) 108 → 162 s. Round 4's own tests grew too, lists and instruments 270 → 450 s; shard 1's barely moved. The
reading: each shard runs on a runner VM of its own, and its time follows that VM, up to about 1.5× across these five
runs.

**Against the owner's ruling** (2026-10-04: a fifth web runner only if a real shard exceeds about 15 min, the owner's
call), each shard's whole passes: shard 1 at 15 min 43 s, 15 min 41 s, 15 min 48 s, 16 min 16 s and 16 min 43 s; shard 2
at 10 min 43 s, 10 min 51 s and 15 min 50 s; shard 3 at 12 min 53 s and 19 min 4 s; shard 4 at 12 min 24 s, 14 min 34 s,
11 min 34 s and 18 min 27 s. Every shard has passed whole above about 15 min at least once, shard 1 in every run, so
the ruling's condition is met. A fifth runner would need the tags rebalanced, since the `@heavy` shard alone reached
18 min 27 s. The owner decided (2026-10-11): M1.5d merges on four
shards, and a small CI-only PR right after the merge adds the fifth web runner, rebalances the `@heavy` tests and
measures itself on its own PR.
