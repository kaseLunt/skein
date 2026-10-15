# M1.5c measurements: the close-out's recorded output

The output of the M1.5c close-out's commands (the M1.5c plan's Task 16), recorded on the desktop
when they ran and copied here line for line. The
[M1.5c release note](../../releases/m1-5c.md) cites this file for every figure that is not a test's
or [`c-alerts.json`](c-alerts.json)'s. It follows [M1.5b's record](b-measurements.md) in form.

- **Measured commit:** `94882e6`, the close-out's test commits on `m1-5c-alerts` at `2a7fbbd` (Task
  14's last). The desktop probe ran against `web/dist` built from it with the tracked tree clean
  (the close-out's uncommitted documents stashed for the build), so its result records `buildCommit`
  `94882e6`, with no `-dirty`.
- **When:** 2026-10-03, from 23:11 PDT (UTC−07:00) on.
- **The machine:** the desktop of the M1 release note's "How it was measured": Intel(R) Core(TM)
  Ultra 7 265KF (20 cores), NVIDIA GeForce RTX 5070, Windows 11 Home 10.0.26200, the display at
  359 Hz.
- **A loaded machine.** Other sessions ran on the desktop throughout: another session's Node process
  held about one core, the owner's game about a third of one, and editors and language servers the
  rest of the background. No `cargo`, `rustc`, `wasm-pack` or foreign headless browser ran during a
  timed run (the guard below). Timings are as measured under that load, and the browser suites' times
  feed the CI projections as measured.

**Timings vary between runs.** The times recorded here are the evidence for the times the note
quotes. Every other figure is deterministic, and the same command prints it again exactly: counts,
digests, fractions, bytes.

**How the output was run and shown.**
- Git Bash at the repository root unless a command says `cd web`, one command at a time. Cargo built
  into one shared scratch target directory (`CARGO_TARGET_DIR`), and the release CLI was copied into
  `./target/release/` for the scripts that call it there.
- Long outputs are trimmed to the lines the note uses, and each trim says so.
- **Which tree each run used.**
  - The Rust and tool gates, 23:11–23:23: the close-out's two test commits on `a869e23` (then
    `m1-5c-alerts`' head). The rebase onto `2a7fbbd` that followed changes `web/src` only (tests and
    comments; `c-alerts.json` byte-identical), so these gates stand for `94882e6`.
  - Everything from the WASM build on, 23:23 onward: `94882e6`.

## The interference guard (the timed runs)

A PowerShell loop (a script in the session's scratch directory, not committed) logged the processor
about every 2 s: the total, the busiest programs and their cores, and any `cargo`, `rustc`, `skein`,
`clippy-driver`, `wasm-pack` or headless Chromium process.
- **The WASM tick, 23:24:43–23:25:33**, three runs back to back: 54 samples, the processor at
  13.2 % on average and 16.9 % at most (the timed Node process one core of the 20, 5 %; another
  session's Node process about one more); no interfering process.
- **The browser suites, 23:26–00:03** (the smoke suite, the readability sweep, the captures): the
  processor at 57.2, 67.9 and 71.6 % on average over their windows, most of it this run's own
  headless Chromium drawing frames in software; the share not this run's Chromium at 9.8, 12.7 and
  13.5 % on average (about 32 % at its brief peaks); no `cargo`, `rustc`, `wasm-pack` or foreign
  headless browser in any sample.
- **The headed probe and the Alerts-panel frames, 00:03–00:07:** below.

## Step 1: axe on every new surface

`a11y.spec.ts` gains five states after the thirteen it had: the Layers panel in Truth, the Orders
panel (a watch area at the station and a refused input), the red toast (raised through
`showAlertToast`, its entry keyed `lost:1:1@1`, Task 8's `key@onset` form), the Alerts panel (an
active loss, an acknowledged entry, a cleared one) and the laptop's card in the slot the Alerts panel
held (1366 × 768). Its first run, `npx playwright test e2e/a11y.spec.ts --no-deps --workers=1`, with
the new floors at 0, logged (trimmed to the new states):
```
{"scene":"Layers panel in Truth","checked":29,"unread":39,"violations":0,"muted":32}
{"scene":"Orders panel: a watch area at the station, a refused input","checked":9,"unread":0,"violations":0,"muted":5}
{"scene":"red toast","checked":1,"unread":0,"violations":0,"muted":0}
{"scene":"Alerts panel: an active loss, an acknowledged entry, a cleared one","checked":32,"unread":0,"violations":0,"muted":27}
{"scene":"laptop, card in the slot the Alerts panel held","checked":34,"unread":0,"violations":0,"muted":17}
```
The floors, each ten under its first count as the file asks: 19, 22 and 24 for the Layers panel, the
Alerts panel and the laptop card. The Orders panel's 9 and the toast's 1 leave nothing ten under: the
Orders floor is 5, as the replay chip's 9 has (it still asks for a card's words beyond the panel's
head), and the toast's is its one text (its two buttons are icons, and `reads` asks for the toast
itself).

**The Alerts panel's scene.** The plan's scene, Test Ridges seed 1 at its first loss plus 30 s (tick
1,550), holds no cleared row since staleness took custody's 10 s on-delay (Task 14's fix round): its
rows are active or ended. A scan (a scratch vitest file, deleted) read `alertsAt` every 10 ticks of
seeds 1–20 of Cut Off, Valley Watch, Valley Watch (radio) and Test Ridges for a tick holding an
active loss, another active entry and a cleared one at once:
- Valley Watch and Valley Watch (radio): no loss in any of the 40 runs, so never;
- Cut Off: losses on seeds 1, 9, 10, 13, 17 and 18, never beside another active entry and a cleared
  one;
- Test Ridges: such ticks on seeds 4, 6, 12, 16 and 18; seed 16's first loss (T004, dropped at 2,604)
  plus 30 s, tick 2,904, is one: T004 lost and active, T005, T003, T001 and T002 unheld and active,
  T001's staleness cleared. The axe scene and the `c-alerts` capture use it, acknowledging T005's
  unheld entry with its row's control.

**The timeout**, for eighteen states: three runs alone took 27.6, 27.3 and 28.3 s (23.3 s at M1.5b
for thirteen), so 28.3 s × 5.5 × 1.6 = 249 s, inside `test.setTimeout(300_000)`.

**The new states read their surfaces** (red first, each on a scratch build, `app.css` restored after):
one rule appended to the stylesheet, then the spec run.

| Mutant | The spec |
|---|---|
| A1: `.order-card .detail { color: #2a3440; }` | fails |
| A2: `.alert-row.acknowledged .alert-name { color: #2a3440; }` | fails |
| A3: `.layer-row .layer-caption { color: #2a3440; }` | fails |
| A4: `.alert-toast .alert-toast-text { color: #4a1010; }` | fails |
| A5: `.alert-row .muted { color: #5a6672; }` (above AA's 4.5:1, under 1472H's 6:1) | fails: four rows' words in the Alerts panel's state |
| A6: `.layer-row .layer-caption { color: #6f7d8b; }` | fails |

Each styled element shows only in a new state, so each failure is that state's.

## Step 2: the standing gates

### The Rust and tool gates, 23:11–23:23
Each with its exit status.

| Command | At | Result |
|---|---|---|
| `cargo fmt --all --check` | 23:11:08 | exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | 23:11:08 | exit 0 |
| `cargo test --workspace` | 23:12:16 | exit 0: the `test result` lines sum to 436 passed, 0 failed, 2 ignored (engine library 190 passed, 1 ignored) |
| the drop test alone, `cargo test -p skein-engine the_patrol_world_drops -- --nocapture` | 23:11:18 | `drops 1, likely duplicates 0` (Test Ridges seed 1, 3,000 ticks): the plan's two counts |
| `python tools/check_boundary.py` | 23:11:24 | `information boundary ok` |
| `bash tools/parity/parity.sh` | 23:14:52 | exit 0, 6 min 26 s; the eight lines below |
| `bash tools/metrics/summaries.sh --check`, then `git status --short docs/metrics` | 23:21:18 | exit 0; `git status` printed nothing |
| `node tools/fixtures/alert-logs.mjs --check` | 23:22:14 | `up to date (14 + 19 + 27 + 5 + 7 events)`, 32 s |
| `./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80` | 23:22:46 | exit 0: `"mean": 0.8329614583333333`, `"threshold": 0.8`, `"passed": true` |
| `./target/release/skein check-contact --scenario scenarios/cut-off.json --seeds 20` | 23:23:07 | exit 0: on all 20 seeds `"silent_after_s": 4.9` and `"heard_again_s": 0.9`; `"passed": true` |
| `./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100` | 23:23:22 | exit 0: `"crossings": 100`, `"successes": 100`, `"handoffs": 0`, `"success_fraction": 1.0` |

The first `cargo test`, at 23:11:12, failed seven `skein-cli` integration tests: their binaries,
cached in the shared target directory from another checkout's identical sources, still named that
checkout's `CARGO_MANIFEST_DIR`, since deleted. The four files that read it at compile time were
touched (`crates/skein-cli/tests/cli.rs`, `crates/skein-engine/src/sim.rs`,
`crates/skein-engine/tests/{custody_quality,drop_record}.rs`; no content changed), and the run above
rebuilt them against this tree and passed. A tooling note for anyone on a shared target.

`parity.sh`'s result lines, identical to M1.5b's record (no state moved):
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
The custody mean is M2a's keep-station figure, as at M1.5b: M1.5c moved no state.

### The WASM tick: `node tools/perf/wasm-tick.mjs scenarios/valley-watch.json`
Under the guard, 23:24:43–23:25:33, three runs back to back, from the Node package `parity.sh` built:
```
{"scenario":"Valley Watch — Valley of Fire, NV","ticks":12000,"meanTickMs":1.3719356333333341,"worstWindowMs":1.9164559999999995,"snapshotBytes":254022,"snapshotMs":0.8897500000002765,"loadSnapshotMs":0.7195499999997992,"peakTracks":13,"trailBytes":5808}
{"scenario":"Valley Watch — Valley of Fire, NV","ticks":12000,"meanTickMs":1.3613848583333334,"worstWindowMs":2.01047,"snapshotBytes":254022,"snapshotMs":0.8376500000000305,"loadSnapshotMs":0.6601900000001478,"peakTracks":13,"trailBytes":5808}
{"scenario":"Valley Watch — Valley of Fire, NV","ticks":12000,"meanTickMs":1.3913240916666667,"worstWindowMs":2.0232820000000005,"snapshotBytes":254022,"snapshotMs":0.851140000000305,"loadSnapshotMs":0.6549200000001292,"peakTracks":13,"trailBytes":5808}
```
The median of the three, 1.3719 ms, is the note's: within the 3 ms budget (M1.5b's 1.3752 ms). The
snapshot, 254,022 B, and the trail layer, 5,808 B, are M1.5b's to the byte: the transition events
hold no state.

### The web gates at `94882e6`, 23:23–23:24
```
cd web && npm run wasm        → exit 0
cd web && npm run lint        → exit 0
cd web && npm run typecheck   → exit 0
cd web && npm test            → Test Files  94 passed (94); Tests  949 passed | 9 skipped (958)
cd web && npm run build       → exit 0 (both build checks, `one-start-chunk` and `no-whole-three`, pass)
```
The nine skipped are the alert count's opt-in run (`ALERTS=1`).

### The smoke suite on one worker, 23:25:54–23:36:40
`cd web && PLAYWRIGHT_JSON_OUTPUT_NAME=… npx playwright test --workers=1 --reporter=list,json`, both
projects, against the build of 23:24:
```
Running 65 tests using 1 worker
…
  65 passed (10.8m)
```
The JSON reporter: the 63 `chromium` tests and the `after` project sum to 643.9 s. M1.5c's new and
lengthened tests, each under its own local budget (`ciTimeout`):

| Test (`smoke.spec.ts`) | Here | Its budget |
|---|---|---|
| the red toast (`:3063`) | 39.6 s | 43.2 s |
| paused and still (`:4278`) | 28.8 s | 30.6 s |
| the laptop (`:5290`) | 28.1 s | 28.2 s |
| the cards (`:4589`) | 21.9 s | 23.8 s |
| the three lenses (`:1171`) | 21.8 s | 24.7 s |
| one clock and the Zulu DTG (`:1745`) | 20.3 s | 21.7 s |
| the jump to a handoff (`:2061`) | 19.1 s | 20.0 s |
| the watch area and high priority (`:1424`) | 18.3 s | 22.1 s |
| alerts (`:2575`) | 12.4 s | 16.0 s |
| trails survive seeks (`:1953`) | 12.1 s | 12.5 s |
| the laptop's strip (`:3820`) | 9.9 s | 10.8 s |

The `after` project: axe 26.8 s, the probe spec 20.1 s. The axe log in this run matched the counts
above on every state.

### CI's shards
Each shard's time is its tests' sum here × 5.5 (CI's factor for frames drawn in software) plus the
runner's setup, 1.6 min, or 2.4 with the unit checks (M1.5b's figures), from the JSON reporter's
times above and each shard's `--list`:
```
$ L() { npx playwright test --list "$@" | grep '›' | sed 's/^ *//'; }
$ L --project=chromium --grep-invert @heavy --fully-parallel --shard=1/3 --workers=1   # and 2/3, 3/3
$ L --project=after --no-deps --workers=1
$ L --project=chromium --grep @heavy --workers=1
```

| Shard | Its tests | Here | On CI at × 5.5, with setup |
|---|---|---|---|
| 1 | `--shard=1/3`: 21 tests, `smoke.spec.ts:238` to `:1916` | 163.0 s | 14.9 + 1.6 = 16.5 min |
| 2 | `--shard=2/3`: 20 tests, `:1953` to `:3422` (the alerts test, the red toast); the unit checks; the `after` project (axe 26.8 s, the probe 20.1 s) | 127.2 + 47.0 = 174.2 s | 15.9 + 2.4 = 18.3 min |
| 3 | `--shard=3/3`: 20 tests, `:3491` to `:5290` (paused and still, the cards, the laptop) | 172.4 s | 15.8 + 1.6 = 17.4 min |
| 4 | `--grep @heavy`: lists and instruments 77.2 s, the camera at its limits 57.1 s | 134.3 s | 12.3 + 1.6 = 13.9 min |

Every test runs exactly once: the lists hold 65 tests, none twice and none missing against the full
`--list` and the JSON report.

**No rebalance across these four runners reaches about 15 min.** At 15 min a runner holds
(15 − 1.6) × 60 / 5.5 = 146.2 s of tests here, and the one with the unit checks 137.5 s: 576.1 s in
all, against 643.9 s of tests. The best order of the untagged tests over three runners would leave
each about 17.4 min. **A fifth web runner is the owner's decision** (runner minutes): the untagged
tests split in four, `--shard=i/4` by the same lists, would take

| Shard | Its tests | Here | On CI |
|---|---|---|---|
| 1 of 4 | 16 tests, `:238` to `:1424` | 129.0 s | 13.4 min |
| 2 of 4 | 15 tests, `:1616` to `:2468`; the unit checks; the `after` project | 72.6 + 47.0 = 119.6 s | 13.3 min |
| 3 of 4 | 15 tests, `:2481` to `:3718` | 106.6 s | 11.3 min |
| 4 of 4 | 15 tests, `:3759` to `:5290` | 154.5 s | 15.7 min |
| @heavy | as above | 134.3 s | 13.9 min |

The fourth of four would want one test of about 10 s moved into the third's span. The close-out
changed no shard: `ci.yml`'s matrix is as M1.5b left it, and its comment gives these figures.

#### CI's own shard times, measured on M1.5c's PR (2026-10-04)
By the owner's ruling the shards were measured on the PR before any change of runners. GitHub Actions run
37265109517 (PR #9, at `ef5af08`), each job from its start to its end:

| Job | On CI |
|---|---|
| web, shard 1 of 4 | 12.9 min |
| web, shard 2 of 4 | 7.9 min (all 20 tests ran; one failed, the alerts test's pulse lifetime, fixed at `96c9d80`) |
| web, shard 3 of 4 | 13.9 min |
| web, shard 4 of 4 (@heavy) | 7.3 min |
| rust | 8.7 min |
| parity | 10.2 min |
| gate (custody), gate (contact) | 7.7 min, 6.4 min |

**Every web shard is under about 15 min, so no fifth web runner is needed** and the matrix stays at four. The
projection above ran high: its one-worker times were taken with other sessions loading the desktop, and the CI
factor of 5.5 then counted that load a second time.

### The readability suite: `READABILITY=1 npx playwright test --grep @readability --workers=1`, 23:36:52–23:52:06
Against the build of 23:24, the spec at a fixed session start (`&epoch=2026-09-30T13:59:50Z` in
`open`, so two sweeps' screenshots and figures compare). The seven tests, trimmed:
```
  ✓  1 [chromium] › e2e\readability.spec.ts:317:1 the reference scenes  … (6.2m)
  ✓  2 [chromium] › e2e\readability.spec.ts:444:1 a jump's named drones at the far tier: their forced labels a … (53.3s)
  ✓  3 [chromium] › e2e\readability.spec.ts:572:1 hidden alerts over the whole run, with the cover fallback an … (7.0m)
  ✓  4 [chromium] › e2e\readability.spec.ts:751:1 changing figures update at a limited rate  … (25.7s)
  ✓  5 [chromium] › e2e\readability.spec.ts:837:1 the banner at both edges, never covered, and every text draw … (18.8s)
  ✓  6 [chromium] › e2e\readability.spec.ts:913:1 a card holds at least three facts per 100 px of its facts gr … (22.2s)
  ✓  7 [chromium] › e2e\readability.spec.ts:962:1 the slot maps as drawn: each live condition changes its spri … (902ms)
  7 passed (15.2m)
```
From `results.json` (`scenesMeasuredAt` `2026-10-04T06:43:05.367Z`):
- the 75 reference scenes: `overlaps` 0, `outside` 0, `underChrome` 0, `closePairs` 0, `hiddenHigh`
  0, `minGapPx` 2, `smallestFontPx` 12, **`fewestFriendlyPx` 56** (floor 40); by viewport 78
  (1280 × 720), 78 (1366 × 768), 77 (1366 × 630), 56 (1600 × 900, tick 3,100, the map, D46) and 78
  (1920 × 1080); the drones set aside under the furniture, recorded and never gated, 18;
- the one-unheld scene, tick 2,600: `10/12 held`, `1 unheld · 1 untracked`, 26 labels, 0 overlapping;
- the whole-run sweeps, 120 ticks each: hidden alerts 0 with the cover fallback, 1 without (at
  7,200, so the switch still bites); in Truth 0 hidden and every untracked vehicle labeled or counted
  (`unaccounted` empty; at most 11 untracked, 2 counted), the lens bar's count box one width,
  409.17 px; the untracked ghost's outer side 5.38–6.00:1 over 157 axes, its inner band 2.05–2.59:1;
- a jump's named drones at the far tier: 9, 9, 10, 10 and 10 labels by viewport, 0 overlapping, the
  least gaps 3, 6, 9, 16 and 26 px;
- the banner and IBM Plex: no fault; 105, 159 and 210 text nodes at 1600 × 900 (map, card, keys
  list), 83, 101 and 152 at 1366 × 630; fonts fetched 88,992 B;
- a card's facts per 100 px: 5.08 (the drone card) and 3.96 (the track card) at both widths; no
  symbol under an opaque instrument or a control in the four card scenes;
- the slot maps as drawn: seven live conditions, each sprite inside its slot, 0 px outside.

**The budgets, re-timed for a loaded machine.** This suite took 15.2 min with other sessions on the
desktop; at its heaviest load (about 99 %, M1.5c Task 11) it took 41.6 min, 2.74× as long. Each
test's time here × 2.74 × 1.6 (the margin the budgets keep): the reference scenes 27.2 min, inside
their 33.3 min; the jump's labels 3.9 min, inside 10 min; **the hidden-alerts sweep 30.7 min, past
its 22.5 min, so its timeout goes to 1,900 s**; the rates 1.9 min, inside 3 min; the banner 1.4 min
and the cards 1.6 min, inside 5 min; the slot maps 0.1 min, inside 2 min. The spec ran with its old
budgets; the new one is larger only, so nothing ran under a budget it did not have.

## Step 3: the desktop

### The build and the bundle, 23:24
`cd web && npm run build` at `94882e6` with the tracked tree clean; the build's output, trimmed to the
lines the note uses:
```
dist/assets/sim.worker-CHf1mKpv.js                         27.46 kB
dist/assets/skein_wasm_bg-BuGsqaHn.wasm                   725.23 kB │ gzip: 282.91 kB
dist/assets/index-BYTVmaFy.css                             33.14 kB │ gzip:   6.85 kB
dist/assets/slotSprites-tUtk2eLx.js                         4.64 kB │ gzip:   1.76 kB
dist/assets/ProbePanel-Cdc_OzYa.js                         24.16 kB │ gzip:   9.71 kB
dist/assets/index-BqTHl6UN.js                           1,198.41 kB │ gzip: 349.53 kB
```
Vite's "gzip" column uses another setting; the budget is `gzip -c` at its default level. **The loop
counts every file `index.html` loads at start**, not only `index-*` (Task 4's carry: a lazy import
that reached three.js would be undercounted by name). With the `one-start-chunk` build check, the
entry chunk imports no other chunk at start, so these are the whole start load:
```
$ for f in $(grep -oE 'assets/[^"]+\.(js|css)' dist/index.html | sort -u); do printf '%s ' "$f"; gzip -c "dist/$f" | wc -c; done
assets/index-BYTVmaFy.css 6816
assets/index-BqTHl6UN.js 345388
$ gzip -c src/wasm/pkg/skein_wasm_bg.wasm | wc -c
278119
$ ls -l src/wasm/pkg/skein_wasm_bg.wasm
725232
$ gzip -c dist/assets/sim.worker-*.js | wc -c
8976
```
JS and CSS: 345,388 + 6,816 = **352,204 B**, against 404,732: 52,528 B under. The lazy chunks
(`slotSprites`, reached only by a test hook, and `ProbePanel`, by `?probe=`) and the worker's script
(8,976 B gzipped, loaded by the worker, not the page) are not the main bundle. `grep -l 94882e6
dist/assets/*.js` finds the commit in the probe's chunk, and `-dirty` appears in no file. The WASM,
gzipped, is 278,119 B against M1.5b's 273,621 B: the transition events and their records (Task 1
measured 278,037 B; later rebuilds of the same engine read 278,044 and 278,119 B). Raw, 725,232 B,
within the 1.5 MB budget.

**The bundle task by task** (JS + CSS gzipped, each from its task's report and the ledger; the loop
read `index-*` until Task 4, every start chunk after, which the `one-start-chunk` check makes the
same files):

| After | Bytes | Change |
|---|---|---|
| M1.5b (`0594532`), M1.5c's base | 388,681 | — |
| Task 1, the transition events | 388,850 | +169 |
| Task 2, two-level age | 389,006 | +156 |
| Task 3, the 2525D frames | 389,343 | +337 |
| Task 4, the slot maps | 389,498 | +155 |
| Task 5, the Zulu DTG and the muted token | 390,200 | +702 |
| Task 6, the alert derivation | 391,762 | +1,562 |
| Task 7, the Alerts panel, the bell and the badge | 396,199 | +4,437 |
| Task 7a, the scene's own canvas | 343,032 | −53,167 |
| Task 8, alerts on the map and the red toast | 344,543 | +1,511 |
| Task 9, orders | 346,499 | +1,956 |
| Task 10, the lanes | 347,871 | +1,372 |
| Task 11, Truth salience | 348,196 | +325 |
| Task 12, the dead-reckoning tail | 348,782 | +586 |
| Task 13, Layers and the glossary | 352,265 | +3,483 |
| Task 14, the alert count and the staleness on-delay | 352,204 | −61 |
| Task 16, the close-out (tests and documents) | 352,204 at `94882e6` | 0 |

The checkpoint after Task 8 (the plan's): 344,543 B, and a projection for Tasks 9–16 of +6,818,
+8,286 or +10,645 B (low, middle, high) from a scratch bundle analysis; the close-out's +7,661 B
fell between the low and the middle, so no remedy was needed. Task 7a's own canvas had made the room:
before it, Task 7 left 8,533 B under the ceiling.

### `cd web && PERF=1 npx playwright test e2e/perf.spec.ts --grep @perf --headed`, 00:03:55–00:06:24
On 2026-10-04, against the `dist` built at `94882e6`; the command names the spec file, so a scratch
spec beside it (below) stayed out of this run. Exit 0:
```
Running 2 tests using 1 worker
  ✓  1 [chromium] › e2e\perf.spec.ts:35:1 › @perf the §8.2 probe on Valley Watch (1.8m)
  ✓  2 [chromium] › e2e\perf.spec.ts:44:1 › @perf frame cost on Valley Watch, frames not held to the display (37.3s)
  2 passed (2.5m)
```
Its two results are committed unedited as [`c-desktop.json`](c-desktop.json) (`measuredAt`
`2026-10-04T07:04:02.561Z`, held to the display) and
[`c-desktop-uncapped.json`](c-desktop-uncapped.json) (`light`, not held). Both have
`throttle.throttled: false` and `buildCommit` `94882e6`.

**Its load.** The guard saw no interfering process, the processor at 19.3 % on average (37.8 % at
most), and the share not this run's Chromium at 12.7 % on average and 20.8 % at most: other
sessions' programs, about one core of Node among them, with this run's own Node runner and the guard. **M1.5b's guard kept a run only with that
share never over 15 %; this one went past it, so its load-time figures are those of a loaded machine.**
The frame figures hold with a wide margin; first frame, time to interactive and largest contentful
paint are the figures load moves most, and M1.5d's close re-measures the start-up on a quiet machine.

**The samples behind the medians**, from the results (ms, rounded to 0.1 here), against M1.5b's
[`b-desktop.json`](b-desktop.json):

| Interaction (five each) | M1.5b | M1.5c |
|---|---|---|
| Select (a map click to its card) | 6.6, 4.5, 4.5, 4.2, 4.4 | 7.8, 5.7, 6.1, 5.9, 5.8 |
| Lens switch | 5.3, 2.7, 2.8, 7.4, 4.5 | 7.2, 3.6, 3.6, 3.5, 4.2 |
| Command | 3.4, 1.6, 2.8, 1.3, 2.1 | 3.7, 2.4, 1.7, 2.6, 1.8 |
| List row hovered, its ring drawn | 1.5, 3.2, 1.6, 2.4, 1.1 | 0.9, 1.0, 1.5, 1.3, 2.4 |
| List row clicked, its card shown | 7.4, 5.5, 6.0, 7.0, 5.5 | 8.2, 12.2, 7.1, 6.2, 5.4 |
| `]`, its notice shown | 3.2, 3.8, 4.7, 3.9, 3.2 | 4.4, 2.1, 3.3, 4.1, 3.9 |
| `]`, landed on its tick | 59.9, 34.3, 78.0, 67.6, 10.4 | 59.3, 41.6, 75.7, 76.5, 12.0 |
| `F` (Center on), its first frame moved | 4.9, 5.0, 4.7, 6.6, 4.1 | 5.9, 6.6, 5.1, 6.4, 4.0 |
| `F` (Center on), its last frame | 401.0, 404.2, 401.2, 405.9, 402.8 | 404.9, 405.9, 404.2, 402.9, 403.3 |

**Against M1.5b** (each within its budget; the causes are hypotheses, none profiled):
- **frame at 16×, held to the display:** p95 2.9 ms as before, worst 5.5 → 3.09 ms; main-thread
  frame work p95 0.3 → 0.4 ms; no dropped frame;
- **load, the context ring later by design:** the ring arrived at 591.79 ms (283.79 at M1.5b) and
  time to interactive, which waits for its 60 ms task, at 651.09 ms (471.29); Task 7a builds the
  scene's canvas in a task after the first paint, and the ring's build follows it, as its fix round
  measured and the controller accepted (the ring's long task is now 60 ms against 144);
- **first frame on screen** 210.5 → 242.5 ms and **largest contentful paint** 140 → 380 ms (the
  banner), most likely the machine's load at the page's start; the light run in the same session
  read 228.19 and 156 ms;
- **select** 4.5 → 5.89 ms (median of five) and **card open** 6 → 7.1 ms (worst 12.19): the cards'
  M1.5c chips and captions and the alert's focus rules are likely; **the lens switch** improved,
  4.5 → 3.6 ms;
- **layout shift over the visit** 0.0678 → 0.0734 (while loading 0.0004, the budgeted figure, as
  before);
- the worker's snapshots unchanged, 28,438,568 B: no state moved.

The probe's table, as `node tools/perf/probe-table.mjs docs/perf/m1-5/b-desktop.json
docs/perf/m1-5/c-desktop.json docs/perf/m1-5/c-desktop-uncapped.json` prints it (the third column is
the light run, frames not held to the display):

| Measure | b-desktop | c-desktop | c-desktop-uncapped |
|---|---|---|---|
| Build commit; probe | 048b519; m1-5b-1 1 | 94882e6; m1-5b-1 1 | 94882e6; m1-5b-1 light |
| Browser; system; model | Chromium 153.0.8010.12; Windows 10; — | Chromium 153.0.8010.12; Windows 10; — | Chromium 153.0.8010.12; Windows 10; — |
| GPU; CPU cores; device pixel ratio; viewport | ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 (0x00002F04) Direct3D11 vs_5_0 ps_5_0, D3D11); 20; 1; 1600 × 900 | ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 (0x00002F04) Direct3D11 vs_5_0 ps_5_0, D3D11); 20; 1; 1600 × 900 | ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 (0x00002F04) Direct3D11 vs_5_0 ps_5_0, D3D11); 20; 1; 1600 × 900 |
| Frame interval at rest, before; after | 2.79 ms; 2.8 ms | 2.79 ms; 2.8 ms | 17 ms; 17 ms |
| Throttled (hidden, or slower at rest afterwards) | no | no | no |
| 16× playback from tick | 3000 | 3000 | 3000 |
| Engine tick, WASM, 16× playback (mean / p95) | 1.73 ms / 2.03 ms | 1.86 ms / 2.25 ms | 1.85 ms / 2.3 ms |
| Frame interval, 16× playback (p95 / worst) | 2.9 ms / 5.5 ms | 2.9 ms / 3.09 ms | 1 ms / 9.1 ms |
| Dropped frames, 16× playback (share over 1.5 × at rest) | 0 | 0 | — (not held to the display) |
| Main-thread frame work, 16× playback (p95 / worst) | 0.3 ms / 0.6 ms | 0.4 ms / 0.69 ms | 0.3 ms / 0.89 ms |
| Select (median / worst of 5) | 4.5 ms / 6.6 ms | 5.89 ms / 7.8 ms | — |
| Lens switch (median / worst of 5) | 4.5 ms / 7.39 ms | 3.6 ms / 7.19 ms | — |
| Scrub, first frame shown (median / worst of 5) | 21.2 ms / 22.29 ms | 21.3 ms / 22.69 ms | — |
| Scrub, landed on the tick (median / worst of 5) | 149.6 ms / 188.9 ms | 152.89 ms / 207 ms | — |
| Command (median / worst of 5) | 2.09 ms / 3.4 ms | 2.39 ms / 3.7 ms | — |
| List row hovered, its ring drawn on the map (median / worst of 5) | 1.6 ms / 3.19 ms | 1.3 ms / 2.4 ms | — |
| List row clicked, its card shown (median / worst of 5) | 6 ms / 7.4 ms | 7.1 ms / 12.19 ms | — |
| Jump to the next event, notice shown; landed on its tick (median / worst of 5) | 3.79 ms / 4.7 ms; 59.89 ms / 78 ms | 3.9 ms / 4.39 ms; 59.3 ms / 76.5 ms | —; — |
| Fly to the selection (F), first frame moved; ended (median / worst of 5) | 4.89 ms / 6.6 ms; 402.8 ms / 405.89 ms | 5.9 ms / 6.6 ms; 404.19 ms / 405.89 ms | —; — |
| Engine state to screen, 1×, first paint after the frame arrives (p50 / p95; least) | 2.1 ms / 3.5 ms; 0.69 ms | 2 ms / 3.59 ms; 0.79 ms | — / —; — |
| Engine state to screen, 1×, shown whole (p50 / p95) | 91.59 ms / 108.29 ms | 91.99 ms / 110.09 ms | — / — |
| First frame on screen; time to interactive | 210.5 ms; 471.29 ms | 242.5 ms; 651.09 ms | 228.19 ms; 554.6 ms |
| Context ring at load: arrived; built; the long task that held it; long tasks in the second after; time to interactive at or after it | 283.79 ms; 42.2 ms; 144 ms; 68 ms; yes | 591.79 ms; 42.5 ms; 60 ms; none; yes | 500.1 ms; 38.79 ms; 55 ms; none; yes |
| Largest contentful paint (element) | 140 ms (div.banner) | 380 ms (div.banner) | 156 ms (div.banner) |
| Cumulative layout shift, loading; whole visit | 0.0004; 0.0678 | 0.0004; 0.0734 | 0.0006; 0.0075 |
| Seek ahead in the load window (sent after the first frame) | 212 → 10920: 4.7 ms shown, 15716.5 ms landed (beyond the simulated ticks) (at 5310.19 ms) | 224 → 10920: 5.4 ms shown, 16605.7 ms landed (beyond the simulated ticks) (at 5571.69 ms) | — |
| Run simulated to its end from the first frame, the probe's seeks included (full probe) | 23823.1 ms | 25121.19 ms | — |
| Look-ahead covers the run from the first frame, measured with no seek past its reach (light probe) | — | — | 34509.69 ms |
| Look-ahead pace from the first frame; ESTIMATED cover from there | 337.32 ticks/s over 19 intervals (4829.2 ms); ESTIMATED cover 35085.07 ms from tick 165 | 325.82 ticks/s over 20 intervals (5100.9 ms); ESTIMATED cover 36252.6 ms from tick 188 | 346.87 ticks/s over 131 intervals (33658 ms); ESTIMATED cover 34038.54 ms from tick 193 |
| Seek ahead right after an input | 1430 → 4440: 12.29 ms shown, 5122.69 ms landed (beyond the simulated ticks) | 1430 → 4440: 13.69 ms shown, 5744.3 ms landed (beyond the simulated ticks) | — |
| Run simulated to its end from the last input, the probe's seek after it included (full probe) | 22639.7 ms | 24568.9 ms | — |
| Look-ahead pace once the input's seek landed; ESTIMATED cover from there | 437.57 ticks/s over 66 intervals (16961.6 ms); ESTIMATED cover 17114.71 ms from tick 4511 | 407.67 ticks/s over 72 intervals (18308.5 ms); ESTIMATED cover 18418.88 ms from tick 4491 | — |
| Seeks once the look-ahead has reached the end | 4440 → 10920: 4.9 ms shown, 39.2 ms landed; 10920 → 55: 20.79 ms shown, 69.29 ms landed; 55 → 12000: 21.5 ms shown, 21.5 ms landed; 12000 → 6000: 17.5 ms shown, 17.5 ms landed | 4440 → 10920: 5.69 ms shown, 38.5 ms landed; 10920 → 55: 21.5 ms shown, 71.7 ms landed; 55 → 12000: 20.5 ms shown, 21.29 ms landed; 12000 → 6000: 14.59 ms shown, 14.59 ms landed | — |
| Worker snapshots at the end (count; bytes of budget) | 121; 28438568 of 67108864 | 121; 28438568 of 67108864 | 121; 28355908 of 67108864 |
| Worker WebAssembly memory, both engines, bytes | 27852800 | 27918336 | 27590656 |
| Store taking a frame, 16× (p95 / worst) | 0.19 ms / 0.29 ms | 0.19 ms / 0.2 ms | 0.19 ms / 0.29 ms |
| Label layer each frame, 16× (p95 / worst; updates timed of all) | 0.1 ms / 0.3 ms; 3600 of 3600 | 0.1 ms / 0.4 ms; 3602 of 3602 | 0.1 ms / 0.5 ms; 19869 of 19869 |
| Label texts measured in the DOM, 16× (count; total) | 7; 1.09 ms | 9; 1.19 ms | 16; 1.8 ms |

### The frame at 16× with the Alerts panel open, 00:06:30–00:07:42
The probe plays at 16× with a custodian's card open and the Tracks list in the slot; it has no
step with the Alerts panel open. So a scratch Playwright spec (headed, deleted after the run) loaded
Valley Watch seed 1 at 1600 × 900, waited for the context ring, and six times seeked to tick 3,000,
selected the first custodian, put the Tracks list or the Alerts panel in the slot (alternately, from
the rail), played at 160 ticks a second and read the animation frames' intervals for 10 s, as the
probe's 16× playback does:
```
{"panel":"tracks","count":3599,"p50":2.7999999999992724,"p95":2.899999999999636,"worst":5.5}
{"panel":"alerts","count":3599,"p50":2.7999999999992724,"p95":2.900000000001455,"worst":3.100000000002183}
{"panel":"tracks","count":3599,"p50":2.7999999999992724,"p95":2.900000000001455,"worst":4.900000000001455}
{"panel":"alerts","count":3599,"p50":2.7999999999956344,"p95":2.900000000001455,"worst":3}
{"panel":"tracks","count":3600,"p50":2.7999999999956344,"p95":2.900000000001455,"worst":3}
{"panel":"alerts","count":3600,"p50":2.7999999999956344,"p95":2.900000000001455,"worst":3}
```
**With the Alerts panel open, the frame p95 at 16× is 2.9 ms** (≤ 16.7), the display's own interval
(359 Hz), as with the Tracks list; worst 3.1 ms. The share of the processor not this run's Chromium
averaged 14.2 % (22.2 % at most), no interfering process.

## The figures the plan asks the record to keep

- **`fewestFriendlyPx`** (Task 3): 56, at tick 3,100, 1600 × 900, the map, D46, since the friend-air
  arch became narrower and open at its base (75 at M1.5b); floor 40. This close-out's suite read 56 again (Step 2).
- **The drop test's two counts** (Task 1): `drops 1, likely duplicates 0` on Test Ridges seed 1 over
  3,000 ticks (above). No surveyed run drops a track beside a neighbor there; the likely duplicate's
  record is pinned on Valley Watch seed 8 (`crates/skein-engine/tests/drop_record.rs`: tick 1,666,
  T007 last measured at 1,369, beside T005 at 56.68 m).
- **`skein bench` per tick, before and after the transition events** (Task 1;
  `skein bench --scenario scenarios/valley-watch-radio.json --warm-up 3000 --ticks 300 --drones 200`,
  alternating builds on a quiet machine): `mean_tick_us` 9,620.7, 9,488.3, 9,474.3, 9,495.1, 9,607.4
  and 9,370.4 at `0d65f40` (median about 9,491.7), and 9,396.9, 9,265.3 and 9,441.5 at `004a977`
  (median 9,396.9): no rise, under the 10 % reporting trigger; the final digest the same.
- **The trails' colors at 256 tracks** (Task 2; Node, vitest, on this desktop): the committed check
  (`Trails.test.ts`, 256 tracks at 256 ages, two segments each, a selection) built in 0.267–0.271 ms
  before the two-level ink, the cache thrashing, and 0.149–0.165 ms after, with 0 evictions over 100
  builds (pinned). A scratch probe with every track's whole 60 s (15,360 segments): 2.78–2.86 ms a
  build before, 0.68–0.71 ms after.
- **The two trail ratios** (Task 2; recorded, not gated): a stale trail at its 0.15 floor on lit
  terrain, 1.19:1; a stale trail's newest part against a fresh trail's mid-fade (30 s), 1.02:1. The
  dotted tail (Task 12) inherits the first.
- **`sceneStats.drSegments`** (Task 12; Test Ridges seed 1, T001, paused seeks; dotted and solid sum
  to the trail's 240 segments at every stale tick):

  | Tick | T001 | `drSegments` | `trailSegments` |
  |---|---|---|---|
  | 1,048 | fresh (9.9 s) | 0 | 240 |
  | 1,049 | stale, 10.0 s (the step) | 10 | 230 |
  | 1,050 | 10.1 s | 11 | 229 |
  | 1,100 | 15.1 s | 16 | 224 |
  | 1,150 | 20.1 s | 21 | 219 |
  | 1,249 | 30.0 s | 30 | 210 |
  | 1,250 | dropped | 0 | 180 |

- **Contrast recorded, not gated:** the untracked ghost's inner band against its own 30 % fill
  2.05–2.59:1 by canvas readback, its outer side 5.38–6.00:1 (gated at 3:1; Task 11); the dotted
  tail's stale ink 1.19:1 at its floor (above). Gated or checked elsewhere: the stale ink `#a78d31`
  3.16:1 on lit terrain; the severity tokens as marks, `--alert` 5.79 and 5.25:1, `--attention` 7.35
  and 6.66:1 on the panel and the raised panel; `--muted` 6.94 and 6.29:1 (Tasks 2, 5, 7).
- **Start-up after Task 7a** (its fix round's light probe, three interleaved runs per build on the
  GPU, Valley Watch seed 1 at 1600 × 900): first frame on screen 205, 192 and 186 ms with r3f's
  `Canvas`, 182, 189 and 209 ms with the scene's own canvas built after the first paint; the first
  canvas frame 487, 410 and 396 ms before, 298, 298 and 334 ms after, about 120 ms sooner; layout
  shift 0.0006 as before; the context ring's build began at 334, 333 and 368 ms against 313, 267 and
  259 ms, later as designed (after the first frame) and ungated. The §8.2 probe's "first frame on
  screen" is the page's first paint after an engine frame; it reports neither the canvas's first
  frame, which now comes about 120 ms sooner, nor the context (Task 7a read both beside it).
- **The alert count** (Task 14): [`c-alerts.json`](c-alerts.json) as at `a40ac7a` (the file now holds M2a's counted report, see [`docs/releases/m2a-ui.md`](../../releases/m2a-ui.md)), seeds 1–20 of every world at full
  length; the custody worlds gated, every one inside ISA-18.2's lines:

  | World | Annunciated | Per 10 min | Busiest window | Gate |
  |---|---|---|---|---|
  | Valley Watch | 17 | 0.425 | 4 | pass |
  | Valley Watch (radio) | 23 | 0.575 | 6 | pass |
  | Cut Off | 38 | 1.583 | 5 | pass |
  | Ridge Handoff | 0 | 0 | 0 | pass |
  | Crossing | 0 | 0 | 0 | pass |
  | Valley Watch (M0), reported | — | 13.375 | 28 | — |
  | Test Ridges, reported | — | 8.6 | 15 | — |
  | Straight Road, reported | — | 2.25 | 10 | — |

  The T+05:10 queue (`queueAt0510`, Valley Watch seed 1, tick 3,100, nothing acknowledged):
  `{"world":"valley-watch","seed":1,"tick":3100,"clock":"T+05:10","counted":0,"worst":null,"nothingFlagged":true,"active":[]}`.

## Step 4: the captures

### `CAPTURE=1 npx playwright test --grep @capture --workers=1`, 23:52:10–00:03:17
Against the build of 23:24:
```
Running 40 tests using 1 worker
…
  40 passed (10.7m)
```
- **M1.5c's seven** (`capture-m1-5.spec.ts`), each at 1600 × 900, `&epoch=2026-09-30T13:59:50Z`, still
  before its shot: `c-alerts` (2.4 s), `c-lost-track` (4.0 s), `c-orders` (10.5 s), `c-layers`
  (10.0 s), `c-handover-4x` (27.0 s), `c-truth-ghosts` (10.0 s), `c-lanes` (13.4 s).
- **M1.5a's and M1.5b's fourteen**, retaken through `openAt`, which now passes the same `?epoch=`, so
  their strip reads `301405Z SEP 26` at T+05:10; none needed a fix for the new chrome.
- **M1d's twelve and M1c's seven** passed. M1d's strip hover (`close-out: the jump notice and the
  hover tip take turns`) now walks the Tracks lane, at its `laneBox`, where confirmations draw: the
  strip's middle is the Custody lane since Task 10.

The `c-alerts` and `c-lost-track` scene is Test Ridges seed 16 at tick 2,904 (Step 1 gives why);
`c-orders` sends a watch area (`Station watch`, P1) and a high priority on the first custodian's track
at T+05:10, plays until neither pends, and lands again at tick 3,105, both `AT STATION`;
`c-handover-4x` checks that T010's row reads `handing over · D11` before zooming.

### The traits, scored against the captures (design Appendix A)
Each capture was opened and looked at, with `a-five-seconds-1600` retaken; magnified crops of the
badge and the lost square were made in scratch to read them.

| Trait | M1.5c's claim | Score | Capture | What it shows |
|---|---|---|---|---|
| L4 Disposition first; symbol status follows 2525 | Met: 2525D frames with SIDCs and a frame-matches test, solid for present, age at constant hue | **Met** | `c-handover-4x`, `a-five-seconds-1600` | Friend arches in blue, open at the base; unknown quatrefoils in yellow, filled when held; every frame solid. D11's arch filled, the handover badge (two arrows) at its north-west, labeled `HANDOVER · 250 M AGL`, its pairing line to T010 beside D13's. At T+05:10, `11/12 held · 1 untracked`, 11 held tracks |
| L9 Tasks with a visible lifecycle | Partial: `SENT` → `AT STATION`, `REFUSED`, `ENDED`; receipts are M2b's, acceptance M3's | **Partial**, as claimed | `c-orders` | Two cards, `High priority · T001` and `Watch area · Station watch · P1`, each `AT STATION · sent T+05:10`; the area outlined on the map, `T001` labeled `HIGH` |
| L11 Alerts in their own channel with a severity discipline | Met: three tiers by shape and token, ISA-18.2 states and rates | **Met** | `c-alerts`, `c-lost-track` | The Alerts panel: T004's loss a filled red square, unheld and stale entries amber triangles, T005's acknowledged entry a hollow triangle with muted words, `CLEARED` and `ENDED` chips; the bell red with 4 and the rail's badge. Zoomed: the hollow red square, haloed, labeled `T004` / `LOST · LAST MEASURED T+03:50` in text ink |
| L12 Layers managed in a panel that is the legend | Met (Imagery joins at M1.5d) | **Met** | `c-layers` | Basemap (contours every 50 m, roads, the terrain beyond the area, the boundary) with its sources, then Picture: each symbol and line with the map's own swatch and a caption in 2525's terms, checkboxes only where hiding is safe |
| L14 Dense, calm, dark chrome; hue only for status | Met: muted at 6:1, red for a loss alone | **Met** | `c-alerts`, `c-lanes` | Dark blue-gray chrome; red only for the loss, in the panel, on the map, the bell, the rail's badge and the Tracks lane's square; amber for attention; muted secondary words. The lanes: confirmations in yellow, handoffs in blue, each in its own lane |

**Design §4.13, checked against every capture:** the palette is Skein's dark blue-gray, friendly
blue, unknown yellow and the neutral `--control`; the icons are the hand-built set; the panels are
named Alerts, Orders and Layers; none of the microcopy design §4.13 forbids appears. No diamond, no
`×` across a symbol and no hostile frame: the lost mark is a square, and `×` appears only as text, in
the rate buttons (`4×`) and a reopened row's count.

**Captures short of a trait, findings for M1.5d's design review (no claim changed):**
- `c-alerts` and `c-lost-track` show the patrol world: its Unheld rows are the flood the alert count
  reports as a known limit, since no custody world holds the three states and a loss at once.
- `c-layers` shows the Basemap and Picture groups; the Truth group, there in Truth, sits below the
  panel's fold at 900 px and is not in the shot.
- `c-lanes`: Valley Watch's run has no operator input, so the Orders lane is empty; no capture shows
  an order's tick in its lane (the smoke tests check it).
