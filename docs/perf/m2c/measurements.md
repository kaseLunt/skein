# M2c budgets and paired evidence

What M2c's engine costs and what its arms show. The timings were taken in the first hour of 2026-11-21, on the
engine at `e0aebb2`: the WASM tick against the 3 ms budget (M2 spec §12), the cost of single ticks, which the tick
script does not give, and the scale probe. M2b's figures stand beside M2c's twice: as M2b committed them, from a
quiet machine, and from M2b's engine built again and run beside M2c's on the machine as it was. The paired arms,
which are not timed, come last.

## How the timings were taken

- **The machine.** Intel(R) Core(TM) Ultra 7 265KF, 20 logical processors (8 P-cores and 12 E-cores;
  no run was pinned). Node v22.23.2. The Node WASM package is the one `bash tools/parity/parity.sh` built
  from the engine at `e0aebb2` (`skein_wasm_bg.wasm`, sha256
  `7e28b6f090e54807928878c3fb93ce9e4acebaa10443052dd00a18d5cb751ba3`); the CLI is that tree's `cargo build --release -p skein-cli`.
- **Each figure is the best of repeated runs**, with the median and the machine's load beside it. A single-threaded
  Node or CLI run on a 20-processor machine is slowed by other load and never sped up, so the lowest run is the
  nearest to a quiet machine's figure, and it errs high.
- **The interference guard was not applied.** M1.5's, M2a's and M2b's timings ran under a guard: no browser or build
  process, and total CPU under 15 % before and during a run (`tools/perf/m2b-process-guard.ps1`). It was written
  for the GPU-bound browser probes. These are Node and CLI runs, taken while the owner's desktop was in use (a game
  held about three cores throughout) and while another checkout ran builds and tests in bursts. So M2a's and M2b's
  committed figures come from a quieter machine than M2c's, and the two are not to be subtracted.
- **The load is recorded.** Total CPU is the share of all 20 logical processors busy, read from the operating
  system's processor times (`os.cpus()`): five one-second samples before each batch of runs, and samples through
  each run, the run's own core included (one core is 5 %). A batch waits for the five samples' mean to be under
  30 %: for at most 45 min in all for the WASM tick, and for 10 to 20 min for each of the other sets. Where the
  wait ran out, the runs were taken anyway, and the tables say so.
- **The control.** To compare engines and not machine states, M2b's engine was built again: the tree at `3cf495c`,
  `main` before any of M2c, extracted into a scratch directory (`git archive`), its CLI built with
  `cargo build --release -p skein-cli` and its Node package with the `wasm-pack` line of `tools/parity/parity.sh`.
  A paired run starts this tree's process and the control's side by side, each on its own core, with the same
  script and arguments. Their ratio is the engine's; their absolute figures are the loaded machine's. The scripts
  that started the paired runs are not in the repository.
- **The engine timed is `e0aebb2`'s.** The commits after it, up to the one that holds this file, change no run: a
  floor of one on a setting that only tests reach, the CLI's usage text, tests and documents. The timings were not
  taken again.

## The WASM tick (gated: at or under 3.0 ms)

```bash
bash tools/parity/parity.sh
node tools/perf/wasm-tick-best.mjs --out docs/perf/m2c/wasm-tick.json \
  scenarios/valley-watch-contested.json scenarios/stranded.json scenarios/cut-off.json
```

`tools/perf/wasm-tick-best.mjs` runs `tools/perf/wasm-tick.mjs`, unchanged, five times per scenario and keeps the run
with the lowest mean tick. The mean is over the whole run, seed 1.

| Scenario | Drones | Mean tick, best of 5 | Median run | Slowest run | Total CPU before the batch | Total CPU during the runs | The machine | As committed earlier |
|---|---|---|---|---|---|---|---|---|
| Valley Watch (contested) | 50 | **2.808 ms** | 2.834 ms | 2.902 ms | 25.4 % | 30.2 to 35.0 % | under the limit | M2b: 1.986 ms, guarded at 8.3 % CPU |
| Stranded | 6 | **0.092 ms** | 0.092 ms | 0.093 ms | 24.9 % | 29.9 to 39.7 % | under the limit | new in M2c |
| Cut Off | 50 | **2.497 ms** | 2.660 ms | 2.744 ms | 27.2 % | 29.5 to 33.3 % | under the limit | M2a: 1.513 ms (median of 5, guarded) |

**The gate passes:** every scenario's mean tick is at or under 3.0 ms. The highest is 2.808 ms, on Valley Watch (contested), 6.4 % under the budget; the slowest single run of any scenario read 2.902 ms.

### Beside M2b's engine, on the same machine state

The committed M2b and M2a figures above are from a guarded, quiet machine, and this one was not quiet. Five paired
rounds per scenario, this tree's package and the control's (`3cf495c`) side by side:

| Scenario | M2c, best of 5 | M2c, median | M2b's engine, best of 5 | M2b's engine, median | M2c over M2b's, best / median | Total CPU before | During | The machine |
|---|---|---|---|---|---|---|---|---|
| Valley Watch (contested) | 2.721 ms | 2.872 ms | 2.518 ms | 2.677 ms | 1.08 / 1.07 | 20.0 % | 32.1 % | under the limit after 30 s of waiting |
| Cut Off | 2.367 ms | 2.497 ms | 2.223 ms | 2.324 ms | 1.06 / 1.07 | 24.6 % | 28.6 % | under the limit |

So M2c's engine costs 6 to 8 % more a tick than M2b's at 50 drones. The rest of the distance to M2b's committed
figure is the machine's: on this machine state M2b's own engine reads 2.518 ms on Valley Watch (contested), where
its guarded figure is 1.986 ms. Stranded has no control: the scenario is M2c's.

The rest of Valley Watch (contested)'s best run of the five, beside M2b's committed capture. The budget is on the
mean tick; a batch of 100 ticks is over 3.0 ms here, as it was not in M2b's quiet capture:

| | M2c | M2b, as committed |
|---|---|---|
| Mean tick, the 6,000 source-active ticks | 2.849 ms | 1.997 ms |
| Slowest batch of 100 ticks (its mean, not a single tick) | 3.465 ms | 2.336 ms |
| Snapshot at the run's end | 834,010 bytes, 2.528 ms to take, 1.083 ms to restore | 779,133 bytes, 2.181 ms, 0.946 ms |
| Snapshot with the source active | 1,007,455 bytes | 968,068 bytes |

The other two, from their best runs:

| Scenario | Slowest batch of 100 ticks | Snapshot at the run's end | To take | To restore |
|---|---|---|---|---|
| Stranded | 0.207 ms | 45,032 bytes | 0.171 ms | 0.797 ms |
| Cut Off | 3.123 ms | 823,782 bytes | 2.694 ms | 2.239 ms |

## One tick at a time (reported, not gated)

`wasm-tick.mjs` times batches of 100 ticks, so its worst figure is a batch's mean. The station's work is not spread
evenly: it groups the cut-off drones every 5 s (ticks that are multiples of 50) and takes a release turn every 10 s
(multiples of 100). This script steps the same Node package one tick at a time, three runs per scenario. It is not
in the repository; this is all of it:

```js
#!/usr/bin/env node
// The WASM engine tick one tick at a time (wasm-tick.mjs times batches of 100 and reports the worst batch's mean, not
// the worst tick): the worst single tick, and the mean on the station's grouping ticks (tick mod 50 = 0), on its
// release-turn ticks (tick mod 100 = 0) and on the rest. Reported, not gated. Run from the repository's root after the
// Node package is built (bash tools/parity/parity.sh).
// Usage: node pertick.mjs SCENARIO [RUNS]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { WasmSim } = require(resolve('crates/skein-wasm/pkg-node/skein_wasm.js'));
const path = process.argv[2];
const runs = Number(process.argv[3] ?? '3');
const scenarioJson = readFileSync(path, 'utf8');
const scenario = JSON.parse(scenarioJson);
const headerPath = join(dirname(path), scenario.terrain);
const headerJson = readFileSync(headerPath, 'utf8');
const heights = new Uint8Array(readFileSync(join(dirname(headerPath), JSON.parse(headerJson).heights)));
const roadsJson = readFileSync(join(dirname(path), scenario.roads), 'utf8');
const ticks = Math.round(scenario.duration_s * 10);

const one = () => {
  const sim = new WasmSim(scenarioJson, headerJson, heights, roadsJson, 1n);
  const ms = new Float64Array(ticks + 1);
  for (let t = 1; t <= ticks; t++) {
    const t0 = performance.now();
    sim.stepN(1);
    ms[t] = performance.now() - t0;
  }
  const mean = (keep) => {
    let [sum, n] = [0, 0];
    for (let t = 1; t <= ticks; t++) if (keep(t)) [sum, n] = [sum + ms[t], n + 1];
    return { ticks: n, meanMs: sum / n };
  };
  const order = Array.from({ length: ticks }, (_, i) => i + 1).sort((a, b) => ms[b] - ms[a]);
  return {
    meanTickMs: mean(() => true).meanMs,
    worstTickMs: ms[order[0]],
    worstTicks: order.slice(0, 5).map((t) => ({ tick: t, ms: ms[t] })),
    p99TickMs: ms[order[Math.floor(ticks / 100)]],
    grouping: mean((t) => t % 50 === 0),
    turn: mean((t) => t % 100 === 0),
    rest: mean((t) => t % 50 !== 0),
  };
};
const all = [];
for (let i = 0; i < runs; i++) all.push(one());
// The run with the lowest mean, and each run's worst tick: a single tick is one sample, so the lowest of the runs'
// worst ticks is the least disturbed reading of it.
const best = all.reduce((a, b) => (b.meanTickMs < a.meanTickMs ? b : a));
console.log(JSON.stringify({
  scenario: scenario.name, ticks, runs,
  worstTickMsPerRun: all.map((r) => r.worstTickMs),
  lowestWorstTickMs: Math.min(...all.map((r) => r.worstTickMs)),
  best,
}, null, 2));
```

| Scenario | Worst single tick, lowest of the 3 runs | Each run's worst tick | 99th percentile | Mean on grouping ticks | Mean on release-turn ticks | Mean on the rest | Total CPU before |
|---|---|---|---|---|---|---|---|
| Valley Watch (contested) | 10.651 ms | 10.651, 25.123, 34.322 ms | 5.088 ms | 2.762 ms | 2.753 ms | 2.768 ms | 25.6 %, under the limit |
| Stranded | 0.780 ms | 9.663, 0.884, 0.780 ms | 0.319 ms | 0.041 ms | 0.047 ms | 0.090 ms | 52.2 %, **over the limit**: taken anyway after 10 min of waiting |
| Cut Off | 4.849 ms | 11.863, 6.258, 4.849 ms | 3.598 ms | 2.547 ms | 2.590 ms | 2.509 ms | 27.2 %, under the limit after 490 s of waiting |

The class means and the percentile are from the run with the lowest mean. The five worst ticks of that run:

- Valley Watch (contested): tick 10,969 (10.651 ms), tick 1 (10.108 ms), tick 10,829 (9.415 ms), tick 10,843 (9.397 ms), tick 10,838 (9.019 ms).
- Stranded: tick 1,477 (0.780 ms), tick 7,637 (0.766 ms), tick 7,814 (0.713 ms), tick 797 (0.651 ms), tick 935 (0.621 ms).
- Cut Off: tick 1 (11.863 ms), tick 2,200 (5.853 ms), tick 2,211 (4.306 ms), tick 2,466 (4.247 ms), tick 658 (4.145 ms).

A single tick is one sample: a garbage collection or another process's time slice lands in it whole, so the worst
tick of a run is an upper bound on the engine's own, and the three runs' worst ticks differ by that much. Grouping
ticks are every multiple of 50, release-turn ticks included. On these scenarios the station's grouping and release
turns cost at most 0.080 ms over the other ticks' mean (Cut Off). None of the three puts the release
checks to work: only Stranded has a climbed drone, it has six drones, and no climber of its passes a check.

## The scale probe (reported, never gated)

`skein bench` steps one run natively on one core, times the ticks after an untimed warm-up and prints their mean.
Each row is two runs of this tree's CLI and two of the control's, the four started side by side. Each side's two runs
end on one digest.

| Drones | Command | M2c, best of 2 | M2c, other run | M2b's engine, best of 2 | Other run | M2c over M2b's | Total CPU before | During | The machine | As committed earlier |
|---|---|---|---|---|---|---|---|---|---|---|
| 200 | `target/release/skein bench --scenario scenarios/valley-watch-radio.json --warm-up 3000 --ticks 300 --drones 200` | **21.278 ms** | 21.299 ms | 22.021 ms | 22.042 ms | 0.97 | 18.2 % | 37.4 % | under the limit | M2a, the same command: 8.936 ms (median of 5, guarded) |
| 500 | `target/release/skein bench --scenario scenarios/valley-watch-radio.json --warm-up 3000 --ticks 100 --drones 500` | **220.085 ms** | 230.798 ms | 231.155 ms | 235.401 ms | 0.95 | 19.4 % | 38.9 % | under the limit | M2a, the same command: 47.785 ms (median of 5, guarded) |

At scale M2c's engine is level with M2b's: 0.97 and 0.95 of it. The step up from M2a's figures is M2b's, and in part
the machine's: M2b's engine reads 22.021 and 231.155 ms here, on this command.

`docs/perf/m2c/bench.json` holds the two rows with this tree's best run's output. A first pass of this tree alone,
three runs side by side, read 49.337 ms at 200 drones and 235.355 ms at 500, with 59.5 % and 50.0 % of the machine busy.

M2b's own scale probe was another command, on Valley Watch (contested) with its source active: 18.906 ms at 200
drones and 164.350 ms at 500 (`docs/perf/m2b/scale-200.json`, `scale-500.json`, one guarded run each). It was not
repeated here.

## Paired arms

`docs/perf/m2c/arms.json`, from `node tools/metrics/arms-m2c.mjs` (`--check` fails if the committed file is out of
date). Nothing in it is timed. Its reading:

> On Stranded the climb is the difference between a picture and none. Over seeds 1–20 custody is 0.946 with the climb and 0.020 with no help: higher with the climb in every seed, by 0.9260 on average (standard error 0.0024). Over seeds 1–100 with the operator's order, every seed is cut off and heard again with the climb, 18.7 s after the cut at the median and 23.1 s at the p90, and none is cut off again; with no help none of the 100 is heard again before its run ends. The order is made 28 s into the run. With the climb it lands on every drone in all 100 seeds, within 32.1 s of its making; in the 34 seeds where it was made inside the cut, 3.6 s after the heal at the median and 7.6 s at the most. With no help it lands in 48 of the 100 seeds, where it reached every drone as the team went out, and in the other 52 never. That is Stranded as written, at 150 m, where the station releases no climber (0 descents). At the fleet's default altitudes a low drone's link to the station comes and goes, and the same 100 seeds read otherwise. With the climb all are cut off and heard again (median 13.8 s), 9 of them with no climbed drone carrying the heal; the station releases climbers there, 50 descents, and 40 seeds are cut off again for 5 s or more, 51 times in all (in 3 of those seeds no climber came down). With no help 98 are heard again, after 91.9 s at the median, and 98 are cut off again; custody is 0.292 against the climb's 0.941. On Cut Off, over 34 seeds, the order reaches every cut-off drone 0.1 s after the heal at the p90 (0.1 s at the most) against a bound of 1 s. That figure is the script's: its cut ends on a tick the station re-broadcasts on. Off that phase the order arrives by a teammate's re-send, later than one tick and inside one 10 s re-broadcast period (check_intent_delivers_by_the_drones_re_sends_when_the_heal_is_off_a_re_broadcast).

Stranded has no jammer, so its arms are two, the climb and no help, where the plan had a third with the jammer off.
Custody is over seeds 1 to 20 without the order (`skein check-custody`); the reconnect figures and the order's landing
are read from the committed baselines of `skein check-reconnect`, 100 seeds with the order.
