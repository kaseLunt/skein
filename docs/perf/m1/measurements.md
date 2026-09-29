# M1 measurements: the close-out's recorded output

The output of the M1 close-out's measurement commands (the M1d plan, Task 6, Step 1). It was
recorded on the desktop when they ran, and is copied here line for line. The
[M1 release note](../../releases/m1.md) and the [M1 study note](../../study/m1-custody.md) cite
this file for their timings.

- **Build commit:** `897b3cc`. That is `git rev-parse --short HEAD` at every command below, and the
  probe's `buildCommit` in [`desktop.json`](desktop.json) and
  [`desktop-uncapped.json`](desktop-uncapped.json).
- **When:** 2026-09-28, between 22:54 and 23:02 PDT (UTC−07:00).
- **The machine:** the desktop, described in the release note's "How it was measured".

**Timings vary between runs.** A rerun gives other times, so the times recorded here are the
evidence for the times the notes quote. Every other figure is deterministic, and the same commands
print it again exactly: the counts, digests, fractions, NEES values, snapshot bytes and file sizes.

**How the output was run and shown.**
- The commands ran from Git Bash at the repository root, one at a time, in this order.
- Git Bash's `time` reports `user` and `sys` near 0 for native Windows programs, so only `real` is
  meaningful, and the record keeps only `real`.
- Two outputs are compacted where the program expanded them, with the same values, and the build's
  output is trimmed to its asset lines. Each says so where it appears.

## The load check

In PowerShell:
```powershell
(Get-Counter '\Processor(_Total)\% Processor Time' -SampleInterval 1 -MaxSamples 5).CounterSamples | ForEach-Object { [math]::Round($_.CookedValue, 1) }
$a = Get-Process | Select-Object Id, ProcessName, CPU; Start-Sleep -Seconds 5; $b = Get-Process | Select-Object Id, ProcessName, CPU
$b | ForEach-Object { $p = $_; $o = $a | Where-Object Id -eq $p.Id; if ($o -and $p.CPU -and $o.CPU) { [pscustomobject]@{ Name = $p.ProcessName; Cores = [math]::Round(($p.CPU - $o.CPU) / 5, 2) } } } | Sort-Object Cores -Descending | Select-Object -First 5
```
Each check prints the total processor time in percent (five 1-second samples), then the five busiest
programs in cores.

**Before any measurement**, 22:54:32–22:54:43. The total was 0.3–3.0 %, and the busiest other
program used 0.02 cores:
```
2026-09-28 22:54:32 -07:00
2.9
0.3
3
0.7
2.5

Name                 Cores
----                 -----
claude                0.02
msedgewebview2        0.01
PowerToys.FancyZones  0.01
DDPM.Subagent.User    0.01
powershell            0.01
2026-09-28 22:54:43 -07:00
```

**Before the headed probe**, 23:00:17. The total was 0–3.9 %, and the busiest other program used
0.08 cores:
```
2026-09-28 23:00:17 -07:00
3.9
1.7
1.1
3.9
0

Name           Cores
----           -----
claude          0.08
msedgewebview2  0.01
powershell      0.01
msedgewebview2  0.01
msedgewebview2  0.01
```

## Step 1: the commands and their output

### `cargo build --release -p skein-cli`
```
    Finished `release` profile [optimized] target(s) in 0.30s
```

### `./target/release/skein bench --scenario scenarios/valley-watch.json --ticks 12000` (twice), then `--scenario scenarios/valley-watch-m0.json`
22:54:56–22:55:28.
```
{
  "scenario": "Valley Watch — Valley of Fire, NV",
  "drones": 50,
  "vehicles": 12,
  "ticks": 12000,
  "total_ms": 14006.4091,
  "mean_tick_us": 1167.2007583333334
}
{
  "scenario": "Valley Watch — Valley of Fire, NV",
  "drones": 50,
  "vehicles": 12,
  "ticks": 12000,
  "total_ms": 14025.5026,
  "mean_tick_us": 1168.7918833333333
}
{
  "scenario": "Valley Watch (M0) — Valley of Fire, NV",
  "drones": 50,
  "vehicles": 12,
  "ticks": 12000,
  "total_ms": 3801.0167,
  "mean_tick_us": 316.7513916666667
}
```

### `./target/release/skein bench --scenario scenarios/valley-watch.json --ticks 1000 --drones 200`, then `--ticks 500 --drones 500`
22:55:33–22:55:53. These are the scale probe's 200 and 500 drones.
```
{
  "scenario": "Valley Watch — Valley of Fire, NV",
  "drones": 200,
  "vehicles": 12,
  "ticks": 1000,
  "total_ms": 7025.5812000000005,
  "mean_tick_us": 7025.5812000000005
}
{
  "scenario": "Valley Watch — Valley of Fire, NV",
  "drones": 500,
  "vehicles": 12,
  "ticks": 500,
  "total_ms": 13412.581400000001,
  "mean_tick_us": 26825.162800000002
}
```

### `time ./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100`
22:55:57, exit 0.
```
{
  "seeds": 100,
  "crossings": 100,
  "successes": 100,
  "handoffs": 49,
  "handoffs_in_time": 49,
  "no_crossing": 0,
  "failed_infeasible": 0,
  "failed_missed": 0,
  "infeasible_ticks": 0,
  "missed_ticks": 0,
  "success_fraction": 1.0,
  "failures": []
}

real	0m0.397s
```

### `time ./target/release/skein handoff --ridge-height 350 --seeds 100 --min 0`
Exit 0. The program prints each `failures` entry with one field per line; they are shown here one
entry per line, with the same values.
```
{
  "seeds": 100,
  "crossings": 100,
  "successes": 97,
  "handoffs": 27,
  "handoffs_in_time": 27,
  "no_crossing": 0,
  "failed_infeasible": 0,
  "failed_missed": 3,
  "infeasible_ticks": 0,
  "missed_ticks": 140,
  "success_fraction": 0.97,
  "failures": [
    { "seed": 5,  "window": [2034, 2515], "infeasible_ticks": 0, "missed_ticks": 36, "custodians": [3] },
    { "seed": 22, "window": [1190, 1664], "infeasible_ticks": 0, "missed_ticks": 67, "custodians": [2] },
    { "seed": 59, "window": [1197, 1746], "infeasible_ticks": 0, "missed_ticks": 37, "custodians": [2] }
  ]
}

real	0m0.372s
```

### `time ./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80`
22:56:02, exit 0. The program prints the nested objects expanded; they are shown here on one line
each, with the same values.
```
{
  "scenario": "Valley Watch — Valley of Fire, NV",
  "rule": { "MaxAge": { "max_age_s": 5.0 } },
  "seeds": [
    { "seed": 1,  "custody_fraction": 0.8665694444444445 },
    { "seed": 2,  "custody_fraction": 0.785576388888889 },
    { "seed": 3,  "custody_fraction": 0.8548958333333333 },
    { "seed": 4,  "custody_fraction": 0.788986111111111 },
    { "seed": 5,  "custody_fraction": 0.8763472222222223 },
    { "seed": 6,  "custody_fraction": 0.872347222222222 },
    { "seed": 7,  "custody_fraction": 0.8546180555555556 },
    { "seed": 8,  "custody_fraction": 0.8131597222222222 },
    { "seed": 9,  "custody_fraction": 0.8365347222222222 },
    { "seed": 10, "custody_fraction": 0.9188124999999999 },
    { "seed": 11, "custody_fraction": 0.8423055555555558 },
    { "seed": 12, "custody_fraction": 0.783986111111111 },
    { "seed": 13, "custody_fraction": 0.7886111111111113 },
    { "seed": 14, "custody_fraction": 0.8547569444444445 },
    { "seed": 15, "custody_fraction": 0.8474097222222222 },
    { "seed": 16, "custody_fraction": 0.8013055555555556 },
    { "seed": 17, "custody_fraction": 0.7863680555555557 },
    { "seed": 18, "custody_fraction": 0.7737708333333334 },
    { "seed": 19, "custody_fraction": 0.8301805555555554 },
    { "seed": 20, "custody_fraction": 0.7909513888888888 }
  ],
  "mean": 0.828374652777778,
  "threshold": 0.8,
  "passed": true
}

real	0m18.506s
```

### `cargo test -p skein-engine --test straight_road -- --nocapture`
22:56:25.
```
    Finished `test` profile [unoptimized + debuginfo] target(s) in 3.14s
     Running tests\straight_road.rs (target\debug\deps\straight_road-3e3c9e0785daf9dd.exe)

running 3 tests
test every_drone_reports_and_the_station_fuses_one_picture ... ok
custody 0.975, breaks 6, identity changes 0
test the_vehicle_is_held_under_one_identity_nearly_all_the_time ... ok
steady NEES over 1102 samples: 1.969 (95 % bounds 3.835–4.169)
steady position NEES: 1.466 (95 % bounds 1.884–2.120)
maneuvering NEES over 73 samples: 8.740
test operator_tracks_are_not_overconfident_on_straight_steady_road ... ok

test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 3.19s
```

### `time bash tools/parity/parity.sh`
22:56:38–22:58:54, exit 0.
```
[INFO]: 🎯  Checking for the Wasm target...
[INFO]: 🌀  Compiling to Wasm...
    Finished `release` profile [optimized] target(s) in 0.05s
[INFO]: ⬇️  Installing wasm-bindgen...
[INFO]: Optimizing wasm binaries with `wasm-opt`...
[INFO]: Optional fields missing from Cargo.toml: 'description', 'repository'. These are not necessary, but recommended
[INFO]: License key is set in Cargo.toml but no LICENSE file(s) were found; Please add the LICENSE file(s) to your project directory
[INFO]: ✨   Done in 1.76s
[INFO]: 📦   Your wasm pkg is ready to publish at crates\skein-wasm\pkg-node.
    Finished `release` profile [optimized] target(s) in 0.04s
parity ok: Test Ridges, 6000 ticks, final 4ae4f7ecf7ff3b9a3fc152cd705315de71534b6b9007fce6a607c632235dec41
parity ok: Straight Road, 6000 ticks, final dc51b6a653f2a88160e05fb91c89fef5637d903a7f5345479f8c88896c870084
parity ok: Valley Watch (M0) — Valley of Fire, NV, 12000 ticks, final 90eae601015cbb1076fb7eb6b98e30c0589ddbd5ac878e11ca41349a6e382843
parity ok: Ridge Handoff, 4000 ticks, final 0b102f148e4b53920e50cada57769716ff80bc1be20dca498f426ba2778506a1
parity ok: Crossing, 6000 ticks, final 3281802874f1f5097c5229764edc6cf334e6c632330e3e705bb1e3f0d59d4e22
parity ok: Valley Watch — Valley of Fire, NV, 12000 ticks, final 5b1782acef013ef8a2b14b5fcf87d1dfba90af93f7f494d815c708611407dac4

real	2m16.444s
```

### `bash tools/metrics/summaries.sh --check`
22:59:03–22:59:21, exit 0. Afterwards `git status` showed no change under `docs/metrics/`.
```
    Finished `release` profile [optimized] target(s) in 0.04s
```

### `node tools/perf/wasm-tick.mjs scenarios/valley-watch.json`, then `scenarios/valley-watch-m0.json`
22:59:25–22:59:45, both exit 0.
```
{"scenario":"Valley Watch — Valley of Fire, NV","ticks":12000,"meanTickMs":1.241306625,"worstWindowMs":1.6730209999999988,"snapshotBytes":245061,"snapshotMs":0.7679100000001199,"loadSnapshotMs":0.5787899999999354}
{"scenario":"Valley Watch (M0) — Valley of Fire, NV","ticks":12000,"meanTickMs":0.36478540833333334,"worstWindowMs":0.5424469999999973,"snapshotBytes":109322,"snapshotMs":0.1023599999999533,"loadSnapshotMs":0.2839700000000448}
```

### `cd web && npm run wasm && npm run build && gzip -c dist/assets/*.wasm | wc -c`
22:59:50. `npm run build`'s output, trimmed to its asset lines:
```
dist/index.html                              0.39 kB │ gzip:   0.26 kB
dist/assets/sim.worker-3dwz46Iz.js          25.41 kB
dist/assets/skein_wasm_bg-C3Vp9VcH.wasm    552.39 kB │ gzip: 219.63 kB
dist/assets/index-rSmR-aB7.css              12.19 kB │ gzip:   3.04 kB
dist/assets/ProbePanel-BLVO_2Ei.js          18.23 kB │ gzip:   7.63 kB
dist/assets/index-Bf-Kosbq.js            1,266.94 kB │ gzip: 356.20 kB
✓ built in 267ms
(!) Some chunks are larger than 500 kB after minification. [...]
```

Then the WASM file's `ls -l` and the gzipped size, from `gzip -c … | wc -c` at gzip's default level:
```
-rw-r--r-- 1 kasel 197611 552399 Sep 28 22:59 dist/assets/skein_wasm_bg-C3Vp9VcH.wasm
216323
```

The gzipped WASM is 216,323 bytes. Vite's own "gzip: 219.63 kB" uses a different gzip setting and
is not the figure the notes quote.

### `ls -l scenarios/tiles/valley-of-fire/height.u16`
```
-rw-r--r-- 1 kasel 197611 2097152 Sep 24 14:18 scenarios/tiles/valley-of-fire/height.u16
```

### `git rev-parse --short HEAD`
```
897b3cc
```

### The headed desktop probe: `cd web && PERF=1 npx playwright test --grep @perf --headed`
23:00:35–23:02:27, right after the second load check, from the build above. Exit 0.
```
Running 2 tests using 1 worker

  ✓  1 [chromium] › e2e\perf.spec.ts:35:1 › @perf the §8.2 probe on Valley Watch (1.2m)
  ✓  2 [chromium] › e2e\perf.spec.ts:44:1 › @perf frame cost on Valley Watch, frames not held to the display (36.3s)

  2 passed (1.9m)
```

Its two results are committed unedited as [`desktop.json`](desktop.json) (`measuredAt`
`2026-09-29T06:00:43.744Z`, held to the display) and [`desktop-uncapped.json`](desktop-uncapped.json)
(`2026-09-29T06:01:56.314Z`, `light`, not held). Both have `throttle.throttled: false`.
