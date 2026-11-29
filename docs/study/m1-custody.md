# M1 Custody — study note

2026-11-28: this note's figures are as read when it was written. One file it cites,
`docs/metrics/valley-watch.json`, has been made again since, on later code, and the table at the
note's end, [Since this note](#since-this-note), lists what moved.

2026-11-28: the code links were anchored again. Each opens on its symbol as the tree stands after
the merge with `main` (`ac62861`), which moved code and unit tests into module files; the line
numbers are no longer those of the commit named below.

A study note explains a milestone well enough to explain and defend it: the idea, the
key equations, the tuning, the measured results, and where each piece breaks. This one ties M1
together. The [M1a](m1a-sense-and-track.md), [M1b](m1b-search-and-custody.md) and
[M1c](m1c-operator-view.md) notes go deep on sensing and tracking, search and custody, and the
operator view. This note gives the whole in one pass and goes deep on what M1d added: seeking,
snapshots, measuring, and the rules M1 reports by. It describes the branch at `6c20639`, M1d's last
code commit; code links point at its line numbers. Every number comes from the
[M1 release note](../releases/m1.md), a command it cites, a test named where the number appears, or
the code.

**How to use it.** Read §1 aloud until it takes a minute. Then read §2, opening each link. Answer
§10's questions before expanding them.

1. [The 60-second answer](#1-the-60-second-answer)
2. [One tick and one frame, end to end](#2-one-tick-and-one-frame-end-to-end)
3. [What each part of M1 does](#3-what-each-part-of-m1-does)
4. [Seeking a deterministic simulation](#4-seeking-a-deterministic-simulation)
5. [Snapshots: patches, not compression](#5-snapshots-patches-not-compression)
6. [Measuring on machines you cannot drive](#6-measuring-on-machines-you-cannot-drive)
7. [The rules M1 reports by](#7-the-rules-m1-reports-by)
8. [Numbers to know](#8-numbers-to-know)
9. [Where it breaks and what comes next](#9-where-it-breaks-and-what-comes-next)
10. [Questions to be able to answer](#10-questions-to-be-able-to-answer)
11. [Try it](#11-try-it)
12. [Further reading](#12-further-reading)

---

## 1. The 60-second answer

"Walk me through M1":

> Fifty simulated drones keep watch over twelve ground vehicles of unknown affiliation in real
> Nevada terrain, with no central planner. Each drone tracks what its own sensor sees with a
> Kalman filter, shares reports that others fuse with Covariance Intersection, and bids for custody
> in a consensus auction. It hands a vehicle over before a ridge hides it, because it predicts line
> of sight along the road ahead. The ground station fuses the same reports into the operator's
> picture. In the browser, an operator sees that picture on a tactical map, can ask any drone why it
> chose what it did, can compare with the truth or with one drone's own knowledge, and can steer
> with priority areas and high-priority tracks. The engine is deterministic, so native and
> WebAssembly runs match digest for digest, and a seek restores a snapshot and re-simulates
> exactly: the scrubber shows a snapshot at once and lands on the exact tick in about 140 ms. It
> is measured, not asserted: 100 of 100 seeds hold the vehicle over the ridge, and custody is 0.828
> across 20 seeds. Every browser budget is measured on the desktop and met there. The laptop was
> not measured for M1, so the release note says "met except" rather than "met".

---

## 2. One tick and one frame, end to end

**One tick** ([`Sim::step`](../../crates/skein-engine/src/sim.rs#L878), spec §5.1) runs eight steps
in a fixed order, at 10 Hz of simulated time:

1. **Operator inputs** scheduled for this tick are applied, and each is logged as an event. An input
   reaches the engine only through the ground station's recorded log, so a seek replays it
   exactly.
2. **The world advances** under last tick's commands: vehicles follow the road graph, and each
   drone integrates its commanded motion as a point mass with a 5 m/s² acceleration limit. The
   clearance guard counts any intervention; Valley Watch has none.
3. **Sensing** ([`sense`](../../crates/skein-engine/src/sensing.rs#L49)): slant range, the 10°
   depression limit, a terrain ray, and a detection with probability Pd(r) and noise σ(r). A
   detection carries no identity.
4. **The channel** delivers the messages sent last tick. M1's channel is ideal; M2 replaces it with
   the radio mesh.
5. **Every drone decides** against the same frozen state
   ([`CustodyBrain::decide`](../../crates/skein-autonomy/src/custody.rs#L1086)): track, fuse,
   search, bid, position, and write a decision record.
6. **All intents apply together:** motion targets are set, and messages are queued. Steps 5 and 6
   are two-phase, so no drone sees another's same-tick decision.
7. **The ground station** runs the same association and fusion on what it received and produces the
   operator picture ([`StationBrain::decide`](../../crates/skein-autonomy/src/station.rs#L194)).
8. **The evaluator** compares the picture with truth. Nothing reads it back, and `skein-autonomy`
   cannot name it: the crate does not depend on the engine.

**One frame.** The engine runs in a Web Worker, and the page draws at the display's rate.
- **The worker's loop.** Every [`LOOP_MS`](../../web/src/worker/timeline.ts#L14) = 17 ms, it steps
  the ticks playback owes and posts a frame
  ([`postFrame`](../../web/src/worker/sim.worker.ts#L56)): typed arrays of the drones, vehicles,
  fleet, tracks and links, the events since the last frame, and stats. The stats include
  `FrameStats.at`, when the state was read, on a clock the page shares. What is left of the loop,
  up to [`LOOKAHEAD_MS`](../../web/src/worker/sim.worker.ts#L26) = 12 ms, goes to the look-ahead
  (§4).
- **The store** ([`receiveFrame`](../../web/src/state/store.ts#L237)) keeps the two latest frames.
  A frame with no ticks stepped (a start or a seek) snaps instead of sliding.
- **The display frame** ([`displayFrame`](../../web/src/scene/frameCache.ts#L277)) interpolates
  between those two frames with
  [`alphaAt`](../../web/src/transport/frame.ts#L283), then symbols, links, labels and the DOM
  figures read it, as the [M1c note's §2](m1c-operator-view.md#2-one-display-frame-end-to-end)
  tells.

**What M1d added to the frame path.**
- **Preview frames.** A seek posts the snapshot it starts from at once, marked `preview`; the
  landing frame follows (§4). A preview moves the scene but not the selection: a selected track
  does not follow renames through a preview.
- **Progress frames.** A long settle posts one every
  [`PROGRESS_MS`](../../web/src/worker/timeline.ts#L22) = 100 ms. After 250 ms, or more than 500
  ticks away, the stage says "Simulating to <target> · at <drawn>".
- **One gate.** Every frame a seek posts (preview, progress, landing) goes through one gate: at most
  one per `LOOP_MS`. A frame due while the gate is shut is owed, the latest wins, and queries wait
  for it ([`whenShown`](../../web/src/worker/timeline.ts#L140)), so no answer arrives ahead of the
  frame showing the state it answers from.

---

## 3. What each part of M1 does

| Part | Mechanism | Measured | Study note |
|---|---|---|---|
| Sensing | Slant range, depression angle, terrain line of sight, Pd(r) = 0.95 · (1 − (r/R)²) and σ(r) = 3 m + 0.01 · r (spec §6.1) | Straight Road, seed 1: custody 0.9745, 6 breaks, 0 identity changes (`docs/metrics/straight-road.json`) | [M1a §4](m1a-sense-and-track.md#4-sensor-model) |
| Tracking | Constant-velocity Kalman filter ([`update`](../../crates/skein-autonomy/src/track/kf.rs#L96)); χ² gating; global nearest neighbour; M-of-N confirmation | Straight-road NEES 1.969 against an upper bound of 4.169; on its own model, NEES and NIS inside their two-sided bounds (`the_filter_is_consistent_when_the_truth_follows_its_model`) | [M1a §5–7](m1a-sense-and-track.md#5-the-kalman-filter) |
| Fusion | Covariance Intersection with the trace-minimizing weight ([`covariance_intersection`](../../crates/skein-autonomy/src/track/fusion.rs#L27)) | One operator picture from every drone's reports (`every_drone_reports_and_the_station_fuses_one_picture`) | [M1a §8](m1a-sense-and-track.md#8-decentralized-fusion-covariance-intersection) |
| Search | A coverage map merged by maximum; urgency × priority ÷ travel × teammate penalty ([`best_cells`](../../crates/skein-autonomy/src/search.rs#L131)) | C4, from the engine's own records: at 00:01 the Junction box's best cell scores 0.9347 at weight 2, and the Northeast basin has no option until 04:00 (§10, Q8) | [M1b §3](m1b-search-and-custody.md#3-search-a-coverage-map-that-merges-by-maximum) |
| Custody | CBBA with bundle length 1, 5 s leases, 10 % hysteresis ([`choose`](../../crates/skein-autonomy/src/auction.rs#L207)) | Custody 0.828 over 20 seeds; the property test converges | [M1b §4](m1b-search-and-custody.md#4-allocation-an-auction-with-leases-and-hysteresis) |
| Handoff | Predicted line of sight along the road ([`forecast`](../../crates/skein-autonomy/src/forecast.rs#L18), [`visibility`](../../crates/skein-autonomy/src/observe.rs#L31)); make-before-break | 100 of 100 seeds; 49 handed over, all in time | [M1b §5](m1b-search-and-custody.md#5-anticipatory-handoff) |
| The operator view | Screen-space symbols, a label solver, three lenses, "Why?" | 45 reference scenes: 0 overlapping labels, none closer than 2 px | [M1c](m1c-operator-view.md) |
| Seek and snapshots | Preview then settle; the look-ahead; patches | Scrub: first frame 22 ms, landed 139.39 ms (medians); snapshot 245,061 bytes | §4 and §5 below |
| Measuring | The §8.2 probe in the page; axe | Every desktop budget met; the laptop not measured | §6 below |

---

## 4. Seeking a deterministic simulation

**The contract.** A session is its scenario, seed, engine version and operator input log (spec
§4.3). The engine is deterministic, so any tick can be rebuilt. Restore the latest snapshot at or
before it ([`planSeek`](../../web/src/worker/session.ts#L155)), replay the logged inputs after it,
and step. The answer is exact, not approximate. Parity and the seek tests hold it to that.

**Three costs, three answers.**
1. **The re-simulation between snapshots.** Snapshots are taken every
   [`SNAPSHOT_INTERVAL`](../../web/src/worker/session.ts#L6) = 100 ticks, so a seek re-simulates up
   to 99. On the desktop a scrub landed in 139.39 ms median and 186.09 ms at worst; M1c's took
   153.00 ms median. What changed is what the operator sees meanwhile:
   - [`Timeline::seek`](../../web/src/worker/timeline.ts#L230) restores the snapshot and posts it
     at once as a preview: 22 ms median to the first frame on screen.
   - [`Timeline::work`](../../web/src/worker/timeline.ts#L273) then steps toward the target in
     8 ms slices, so the worker still reads messages.
   - A later seek takes over one on its way. If the engine already stands between the snapshot and
     the new target, it just keeps stepping.
2. **The future nobody has simulated yet.** M1c's seek ahead re-simulated from the horizon: 13 s to
   jump 6,480 ticks (4,440 → 10,920, the M1c release note). M1d's
   [`lookAhead`](../../web/src/worker/timeline.ts#L303) is a second engine in the same worker, on
   the same scenario and seed. It simulates past the horizon in idle time, up to 12 ms of each
   17 ms loop (70 %), and stores a snapshot at every interval past the horizon. So a seek ahead,
   within the look-ahead's reach and while nothing is thinned, also starts at most 99 ticks short.
   The same jump took 44.29 ms once the look-ahead had reached the end.
3. **Memory.** Every snapshot is kept until a budget says otherwise
   ([`snapshotBudget`](../../web/src/worker/session.ts#L171)). The budget is 64 MiB by default. Where
   the browser reports `navigator.deviceMemory` (Chromium, in a secure context), it is 8 MiB per GiB,
   from 8 to 64 MiB, and `?snapshotBudget=<MiB>` sets it by hand. Past the budget,
   [`thinSnapshots`](../../web/src/worker/session.ts#L184) thins them with distance from the
   playhead:
   - it keeps every snapshot within a window w of the playhead, every second one out to 2w, every
     fourth to 3w, and so on;
   - so a snapshot at distance d is kept when its tick is a multiple of 100 · 2^⌊d / w⌋;
   - the window is the widest that fits, found by bisection, because a wider window keeps a superset.

   On the desktop a whole session's 121 snapshots took 27,300,109 bytes of the 67,108,864, so
   nothing was thinned. M1c's could take up to 133,681,800 (the M1c release note).

**What speculation must not change.**
- **The look-ahead's reach is not the horizon.** `EventLog.horizon` is the latest tick the timeline
  itself simulated; `reach` includes the look-ahead's. An input at the horizon does not branch the
  timeline, so an input still pending for the next tick stays (M1c's rule).
- **Its events wait apart** ([`addAhead`](../../web/src/worker/session.ts#L95)). They join the log
  only when a seek restores one of its snapshots
  ([`EventLog::promote`](../../web/src/worker/session.ts#L108)), or when the timeline's own run
  passes them. So no tick is logged twice.
- **Any input changes the future.** [`Timeline::input`](../../web/src/worker/timeline.ts#L376)
  drops every snapshot after the playhead and the look-ahead's events, and restarts the look-ahead
  from the latest snapshot at or before the horizon, with the input in its log. The unit test
  (`an input discards its snapshots and events, and it starts again from the horizon with the
  input`) seeks afterwards and compares the digest and the event log with a direct run.
- **It must not cost what it does not need.**
  - It pauses while the page is hidden.
  - `?lookahead=0` turns it off for the browser suites that do not test it.
  - Its first error turns it off and posts one non-fatal notice (`SimTransport.onNotice`). Playback
    and seeks go on.

**The bug the prototype's probe found.** The first look-ahead restarted whenever it stood behind
the horizon. With the horizon between snapshots, and slices too short to catch up, it restarted
every slice and never got ahead: the prototype's desktop probe saw it never pass a horizon of
4,440 (the M1d plan, Task 3). The unit tests had used horizons on snapshot boundaries. The fix
restarts only when the look-ahead is behind the snapshot it would restart from
(`catches up with a horizon between snapshots, however few ticks a slice steps`).

**Why one worker.** A second worker would run the look-ahead on another core. But snapshots and
events would then cross workers, and every input would need a generation number, so that each worker
could discard what the other had already sent. One worker keeps M1c's guarantees in one sequential
place: the event log, the branch rule and pending inputs. The cost is time. After an input the
look-ahead starts again from the horizon, so how long it needs depends on where the input falls. After
the probe's input at tick 1,424 it simulated 403.97 ticks a second on the desktop (its measured
pace, §6). At that pace the rest of the run from 1,424 takes about 26 s (ESTIMATED); the probe's own
estimate, 18.6 s, runs from tick 4,485, its first reading after its seek.
Right after the probe's input, a seek 3,016 ticks ahead took 5,193.6 ms (1,424 → 4,440). The
amended §8.2 judges seeks only on simulated ticks: past them, a seek is bounded by simulation speed
and shows its progress (OD2).

---

## 5. Snapshots: patches, not compression

**The measurement.** At the end of Valley Watch a snapshot took 1,114,015 bytes at M1c
(`wasm-tick.mjs`, the M1c release note). All 50 drones run the custody brain, and each keeps a
coverage grid: the last tick each of 10,609 cells was observed (103 × 103 cells of 100 m, the search
grid `viewConfigJson` reports). Teammates merge each other's coverage gossip by maximum once a
second, so between rounds their grids nearly agree. The patches below saved 868,954 bytes, so the
grids were at least 78 % of the snapshot.

**The encoding** ([`encode`](../../crates/skein-engine/src/snapshot.rs#L25),
[`decode`](../../crates/skein-engine/src/snapshot.rs#L56)).
- The first grid is stored whole.
- Each later grid is a patch against the one before it: the cells that differ, in cell order, each
  as (cells since the previous listed cell, tick), in `postcard` varints.
- A grid is stored whole instead when the lengths differ, or when its patch would list more than
  one cell in [`PATCH_DENSITY`](../../crates/skein-engine/src/snapshot.rs#L21) = 10.

**Its bound.** A listed cell takes at most 10 bytes (two `u32` varints). A whole grid takes at least
1 byte a cell, plus its length. So a patch that lists at most one cell in ten is never larger than
its grid whole. The property test checks exactly that, on random grids
(`any_grids_decode_to_themselves_and_no_patch_is_larger_than_its_grid_whole`).

**The result.** 245,061 bytes at the end of Valley Watch: 21.99 % of M1c's 1,114,015. Valley Watch
(M0), whose patrol drones keep no coverage, gained one byte, the empty table's length (109,322).
Snapshot and restore took 0.7679 ms and 0.5787 ms in Node's WASM (`wasm-tick.mjs`, at `897b3cc`;
[the record](../perf/m1/measurements.md)).

**Why the digest was left alone.** [`Sim::digest`](../../crates/skein-engine/src/sim/persistence.rs#L44)
hashes the canonical state, with every grid whole.
[`Sim::snapshot`](../../crates/skein-engine/src/sim/persistence.rs#L56) takes the grids out of a clone and
writes them encoded beside it. So the state, and every digest, is unchanged:
- `summaries.sh --check` passes with every committed `final_digest`;
- parity's six final digests are the ones M1c printed;
- Task 1 compared per-tick digests of all six parity cases against a build from before the change.

The layout changed, so [`SNAPSHOT_FORMAT`](../../crates/skein-engine/src/sim/persistence.rs#L9) went from 4 to
5. A format-4 snapshot is refused by its format, and a refused load leaves the simulation as it
was.

**The check that could not fail, and the one that can.** Parity resumes the WASM run from a mid-run
snapshot. At first it compared only the final digest. A mutation that restored each drone's grid into
the wrong drone passed that check, because max-merge gossip healed the grids by the end. The review
asked for a per-tick comparison after the resume. With it, the same mutation fails at tick 6,001 on
Valley Watch (resumed at 6,000), and a unit test restores at tick 905, between gossip rounds
(`a_snapshot_restores_each_drones_own_coverage`).

**Why not compress?**
- The redundancy is known and structural: teammates' grids are nearly equal. A patch finds exactly
  that, exactly, with a bound a test checks.
- A compression crate is not on the spec's dependency list (§10), so it would need the owner's
  approval.
- Nobody measured a general compressor against the patches, the browser's own `CompressionStream`
  included. So this note makes no claim that patches beat it; it claims only what the patches
  measured.

**What breaks it.** M2's radio channel partitions the team. Grids then diverge, and each falls back
to whole, one by one: never larger than the grid, but the snapshot grows back towards M1c's size.

---

## 6. Measuring on machines you cannot drive

**The probe in the page.** Spec §8.2 sets budgets on three machines: the owner's desktop, a
mid-range laptop and a phone. Playwright drives only the desktop. So the probe runs inside the app:
open it with `?probe=1`, and it measures itself and shows JSON to copy. `?probe=light` is the
phone's shorter run. `?coverWait=<s>` bounds each wait for the look-ahead (5–180 s). On the desktop,
`perf.spec.ts` only opens the page, so every machine runs one probe
([`probe.ts`](../../web/src/probe/probe.ts)). Each result carries the build commit it measured, so
results from different machines can be matched to one build.

**What each figure measures.** The result carries its own definitions, so it reads right alone.
- **Interactions** (select, lens switch, scrub, command) are dispatched in the page, and timed from
  the event to the first paint showing the effect. That leaves out the operating system's input
  latency. Each figure includes a wait of up to one display refresh: 2.8 ms at the desktop's 359 Hz,
  16.7 ms at 60 Hz.
- **Engine state to screen** runs from `FrameStats.at`, stamped when the worker read the tick's state
  on the clock the page shares (`performance.timeOrigin + performance.now()`). It ends at two paints:
  - the first paint after the frame arrives, which the budget's "first visible change" is judged
    by. It draws toward the new state: something that appears, a symbol or a link, shows there, but
    motion has moved only one display frame's share of the tick (about 3 % at 359 Hz, 17 % at
    60 Hz), often under a pixel;
  - the first paint that shows the frame whole, once `alphaAt` reaches 1.

  A negative sample fails the probe. The desktop gave 2.9 ms p95 and 108.9 ms p95.
- **Layout shift** is Core Web Vitals' largest session window. **Time to interactive** follows
  Lighthouse: after the first frame, the end of the last long task before 5 s without one.
  Each reports null, "not supported", where the browser does not report the entries (long tasks
  and layout shifts in Safari and Firefox), never a perfect score
  ([`interactiveIfObserved`](../../web/src/probe/measure.ts#L158),
  [`layoutShiftIfObserved`](../../web/src/probe/measure.ts#L129)).
- **Frames.** Under vertical sync the interval between frames cannot fall below the refresh, so the
  frame verdict of a run held to the display is its dropped-frame share: intervals over 1.5 × the
  interval at rest ([`droppedFrames`](../../web/src/probe/measure.ts#L224)). The main thread's work
  per frame is measured beside it, from the start of the canvas's animation-frame callback to the
  end of its render.
- **Throttling.** A run counts as throttled only if the page was hidden while it measured, or its
  frame interval at rest afterwards exceeded 1.5 × the interval before
  ([`throttling`](../../web/src/probe/measure.ts#L460)). A slow playback is a result to report, not a
  run to discard; otherwise a slow laptop's miss would never be recorded.
- **The look-ahead's cover.** One full run cannot measure both the seeks spec §8.2 asks about and an
  undisturbed cover time: its seeks step playback's engine while the look-ahead waits. So the probe
  reports three figures, each labelled:
  - its **pace**, in ticks per second, over only the intervals where nothing else moved the reach
    ([`lookAheadPace`](../../web/src/probe/measure.ts#L281));
  - an **ESTIMATED** cover: the ticks left, divided by the pace;
  - the light probe's **MEASURED** cover, with no seek past the reach.

  On the desktop, the light probe measured 33,526.6 ms and its pace estimated 33,278.67 ms, 0.74 %
  apart. The full probe's "run simulated to its end" figures (23,838.7 ms and 24,112 ms) include the
  probe's own seeks and are labelled so.

**Why state to screen misses 100 ms "shown whole", by design.** The view interpolates between the
two latest frames (spec §4.3), so it shows a frame whole one frame interval after it arrives: at 1×,
one tick, 100 ms. The owner judged the budget by the first visible change and reports "shown whole"
(OD1; spec §8.2 amended). Removing the delay means extrapolating past the latest frame, which draws
positions the engine never produced.

**Axe.** `@axe-core/playwright` 4.13.0 runs WCAG AA's `color-contrast` rule on the running app in six
states: the map, a jump notice, a selected drone, a selected track, Truth, and the keys list
(`a11y.spec.ts`). Text over the canvas cannot be read by axe; the test logs it as "unread" per
state, and the token tests and the auditor's pixel measurements cover it.

---

## 7. The rules M1 reports by

These are the rules the release notes follow. Each is worth stating out loud, because each
exists because the opposite happened, or nearly did.
- **Every claim cites a test or a measurement in the repository** (`CLAUDE.md`). The C4 numbers came
  first from a script that restated the engine's score. They were rewritten from the engine's own
  decision records (`area-pull.mjs` reads `droneInfoJson`), and every figure that script had printed
  was dropped.
- **Truncate, never round up.** Timings vary between runs; every other figure is exact.
- **Label an estimate as an estimate.** "ESTIMATED cover" is printed in capitals in the result
  itself, beside the measured one it can be checked against.
- **A missing figure is null, with a reason:** "not supported", "not measured", "under 4 clean
  intervals". Never a zero, and never a perfect score.
- **A slow run is a result, not a throttle.** A throttle is judged only from visibility and the
  interval at rest; everything else is committed as measured.
- **Name what a figure includes.** For example "the probe's seeks included", "a wait of up to one
  refresh", or "from dispatched events".
- **Judge against the spec as amended, and date each amendment.** Seek and state-to-screen were
  redefined before measuring, by owner decision (OD1, OD2), and the amendment says so where the
  budget is.
- **"Met except …", never "complete", while a criterion is open.** M1's laptop rows were not
  measured (OD5), and its five-second test was a partial pass, so the release note says "met except
  two".
- **Quote the visitor, including the unflattering part.** The cold visitor's five-second note is
  quoted word for word, "if forced, T12.26" included.

---

## 8. Numbers to know

| Quantity | Value | Source |
|---|---|---|
| Ridge Handoff | 100 of 100; 49 handed over, 49 in time; tall ridge 97 of 100 | `skein handoff` |
| Valley Watch custody, 20 seeds | 0.828374652777778 (threshold 0.80) | `skein check-custody` |
| Straight-road NEES | 1.969 over 1,102 samples (95 % bounds 3.835–4.169); maneuvering 8.740 | `straight_road` test |
| Native tick, Valley Watch | 1,167.20 µs (M1c: 1,267.10) | `skein bench` ([record](../perf/m1/measurements.md)) |
| WASM tick | 1.2413 ms in Node; 1.72 ms mean in headed Chromium at 16× | `wasm-tick.mjs` ([record](../perf/m1/measurements.md)); the probe |
| Snapshot at the end | 245,061 bytes (M1c: 1,114,015) | `wasm-tick.mjs` ([record](../perf/m1/measurements.md)) |
| Scrub, first frame; landed | 22 ms; 139.39 ms (medians of 5, desktop) | the probe |
| Seek ahead once the look-ahead is there | 44.29 ms (4,440 → 10,920) and 17.79 ms (55 → 12,000) | the probe |
| Seek ahead past the simulated ticks | 15,739 ms in the load window; 5,193.6 ms right after an input | the probe (reported, OD2) |
| Look-ahead pace; cover | 336.04 ticks/s from load; 403.97 after an input; light probe's measured cover 33,526.6 ms | the probe |
| A whole session's snapshots | 121, 27,300,109 bytes of a 64 MiB budget | the probe |
| Engine state to screen, 1×, p95 | first paint after the frame arrives 2.9 ms; shown whole 108.9 ms | the probe |
| Time to interactive; LCP; CLS | 464.69 ms; 332 ms; 0.0011 loading, 0.0322 whole visit | the probe |
| WASM, gzipped | 216,323 bytes | `gzip -c … \| wc -c` ([record](../perf/m1/measurements.md)) |

---

## 9. Where it breaks and what comes next

- **The mesh.** M1's channel is ideal. M2's radio channel loses, delays and partitions messages,
  and three things break with it:
  - identities: one identity naming different vehicles at different nodes, the M1b limit;
  - intent: broadcast once, whole, when it changes;
  - the snapshot patches, as grids diverge.

  M2 designs each (the M2 spec).
- **The look-ahead's cold start.** After every input it starts again from the horizon. At the
  403.97 ticks a second it managed on the desktop after the probe's input, the rest of the run from
  that input's tick, 1,424, takes about 26 s (ESTIMATED), and a whole run about 30 s. A later input
  leaves less to cover. Until the look-ahead reaches a target, a seek there re-simulates from its
  latest snapshot and shows its progress.
- **Maneuvering NEES** is 8.740: the filter is overconfident through turns and stops. IMM is the
  upgrade (spec §6.10), and no milestone owns it yet.
- **Identity swaps between close vehicles.** JPDA or MHT is the upgrade (spec §6.10), unscheduled.
- **Transit-aware positioning:** the tall ridge's 3 misses are flight time. This is M5's, or later.
- **Custody churn.** T15.0 changed hands five times in 51 s in the M1 visit. The autonomy-reviewer
  investigates with a churn metric before M2's evidence plan.
- **The screen.** The M1 visit found the first screen hard to read for trouble (§10, Q14), and the
  map not full-bleed. M1.5 builds the C2 frame, and M7 is the reference-class polish and the public
  release (the roadmap).
- **The laptop and the phone** were not measured for M1 (OD5). The probe is ready, and the M2 plan
  asks again.

---

## 10. Questions to be able to answer

<details><summary><b>1. Why is seeking exact rather than approximate?</b></summary>

The engine is a deterministic state machine: integer ticks, f64 arithmetic limited to operations
IEEE 754 rounds exactly, transcendental functions from `libm`, counter-based randomness, ordered
collections. A seek restores a snapshot and replays the same inputs, so it reaches the same state
bit for bit. Parity checks native against WebAssembly every tick over six scenarios, and, since M1d,
every tick after a mid-run snapshot resume too. The seek tests compare digests and whole frames with
direct runs (`seek and branch equal direct simulation`,
`a frame at a tick reached by playing is the frame a seek to that tick shows`).
</details>

<details><summary><b>2. The scrubber shows a state a moment before the one you asked for. Isn't that wrong?</b></summary>

It is a state that happened, at most 99 ticks (9.9 s of simulation) earlier, shown at once so the
drag answers at once: 22 ms median to the screen on the desktop. The exact tick follows, 139.39 ms median
and 186.09 ms at worst. Throughout, the timeline's thumb and the clock show the target, the frame is
marked `preview`, and a selected track does not follow renames through it. A settle that takes
longer than 250 ms says so on the stage.
</details>

<details><summary><b>3. How does the look-ahead avoid showing a future that an input has since changed?</b></summary>

Any input changes the future after the playhead. So every snapshot after it is dropped, the
look-ahead's events are cleared, and it restarts from the latest snapshot at or before the horizon,
with the new input in its log. The unit test seeks after an input and compares the digest and the
event log with a direct run that had the input from the start (`an input discards its snapshots and
events, and it starts again from the horizon with the input`). The browser test does the same across
two sessions.
</details>

<details><summary><b>4. Why not just compress snapshots?</b></summary>

Because the redundancy was known: fifty teammates' coverage grids, nearly equal because they merge
each other's gossip. A patch against the previous grid finds exactly that. It is exact, it is never
larger than the grid whole (a property test), it adds no dependency, and snapshot and restore stay
under a millisecond. The snapshot went from 1,114,015 to 245,061 bytes. Be honest about the limit:
nobody measured a general compressor, the browser's `CompressionStream` included, so the claim is
"patches did this", not "patches beat compression". And the patches assume nearly equal grids, which
M2's partitions break.
</details>

<details><summary><b>5. Your budget says 100 ms from engine state to screen, and "shown whole" misses it at 1×. Why not fix it?</b></summary>

The view interpolates between the two latest frames, so a frame is shown whole one frame interval
after it arrives: 100 ms at 1×. The first paint after the frame arrives comes at 2.9 ms p95, and
"shown whole" at 108.9 ms p95. That first paint draws toward the new state: something that appears
shows there, but motion has moved only one display frame's share of the tick. Fixing "shown whole"
means extrapolating past the latest frame, which draws positions the engine never produced, a worse
lie for a C2 display. So the owner judged the budget by the first visible change, which the probe
measures as that first paint, and kept "shown whole" as a reported figure (OD1). The spec says so
where the budget is.
</details>

<details><summary><b>6. How do you measure a laptop you cannot run your test harness on?</b></summary>

Put the probe in the page. `?probe=1` drives the app the way a visitor would, with dispatched events,
measures every §8.2 row, and shows JSON to paste back. The desktop's Playwright run only opens the
same page, so all machines run one probe. Each result carries its definitions, its build commit and
a throttle check that fails only on hidden time or a slower interval at rest afterwards. A slow
laptop is a result to commit, not a reason to rerun. What it leaves out: the operating system's input
latency, and long tasks where the browser does not report them. For M1 the owner did not run it on
the laptop or the phone (OD5), so those columns say "not measured".
</details>

<details><summary><b>7. A cold visitor clicked a label and nothing happened. What did you change, and what did you not?</b></summary>

Labels still take no pointer events, so a drag that starts on one pans the map. On a click, the stage
asks [`clickTarget`](../../web/src/ui/LabelLayer.tsx#L1747) what to select, in this order:
- the symbol drawn under the pointer, so an alert's label covering a symbol never blocks it;
- then what a label under the pointer names ([`labelTarget`](../../web/src/ui/LabelLayer.tsx#L1718));
- then anything within the 14 px pick radius.

What stayed: the label layer's per-frame path. The question is asked on a click, not every frame, and
the probe measured the label layer at 0.1 ms p95 per frame at 16× on the desktop
(`a click on a label selects what it names, and a press on one still pans the map`).
</details>

<details><summary><b>8. Why did about fifteen drones sit in one small box while a far area waited?</b></summary>

A searching drone scores a cell by urgency × area weight ÷ travel cost × a teammate penalty (spec
§6.4). The engine's own decision records, read by `area-pull.mjs` (seed 1), give:
- **At 00:01**, when every drone has first decided and all 50 are still at the launch point:
  - 16 searchers aim into the Junction watch box. Its best cell scores 0.9347: weight 2, never
    observed, travel cost 2.1395, no penalty.
  - The Highway corridor's best is 0.9801, at travel cost 1.0202.
  - No drone's goal or best other cell lies in the Northeast basin at all.
- **The box** holds 16 drones at 03:00, when its best cell already carries the teammate penalty
  (0.3075 with × 0.25). It holds 13 at 04:00, 6 at 05:00 and 0 at 07:00.
- **The basin's cells** first appear in a drone's options at 04:00: best 0.2220, at travel cost
  4.5033. Its first drone is inside at 08:00, and 9 are by 10:00.

So weight 2 doubles the box's pull. The basin waited about four minutes to be chosen, and about
four more for its first drone to arrive. Whether a
weight-1 area should wait four minutes before any drone picks it is a tuning question for M5, which
compares policies.
</details>

<details><summary><b>9. Your steady NEES is 1.969 against bounds of 3.835–4.169. Good or bad?</b></summary>

Conservative: the covariance is larger than the errors, because process noise sized for maneuvers
covers accelerations a vehicle on a straight road does not make. That is the safe side, so the exit
criterion gates only the upper bound, and the lower side is reported. The filter's two-sided
consistency is shown against truth generated from its own model. Add two caveats: NEES is sampled only
while the vehicle is held, which biases it low, and maneuvering NEES is 8.740, the IMM case
([M1a Q13](m1a-sense-and-track.md#12-questions-to-be-able-to-answer)).
</details>

<details><summary><b>10. Two drones track the same vehicle. Why Covariance Intersection, and how is the weight chosen?</b></summary>

In a mesh, estimates share history: echoes of the same reports. The Kalman fusion formula assumes
independent errors, so it would double-count and become overconfident. Covariance Intersection,
P⁻¹ = ωA⁻¹ + (1 − ω)B⁻¹, is consistent for any unknown correlation. ω is chosen to minimize the trace
of the fused covariance. The price is conservatism when inputs really are independent
([M1a §8](m1a-sense-and-track.md#8-decentralized-fusion-covariance-intersection)).
</details>

<details><summary><b>11. Why does the auction stop, and what keeps it from oscillating?</b></summary>

A drone takes a held slot only with a bid above the holder's by 10 %, and a holder lets go only when
outbid. So each slot's winning bid rises strictly at every change of hands. With fixed bids, no bid
wins the same slot twice, and the auction terminates. The property test checks settling on random
static cases (`the_auction_converges_to_a_stable_conflict_free_assignment`). With moving bids there
is no such proof: hysteresis, the 5 % continuity bonus and 5 s leases keep it stable in practice
([M1b Q5](m1b-search-and-custody.md#12-questions-to-be-able-to-answer)). Q14 below is where that
"in practice" is being tested.

Measured and answered in M2a: [`docs/perf/m2a/custody-churn-investigation.md`](../perf/m2a/custody-churn-investigation.md)
and [`docs/study/m2a-radio.md`](m2a-radio.md#2-custody-first) §2.
</details>

<details><summary><b>12. How do you predict line of sight 20 s ahead without knowing where the vehicle turns?</b></summary>

You guess the likeliest path. The forecast snaps the track to its road and walks the public road
graph at the estimated speed, taking the straightest branch at junctions. Each of the 11 forecast
points is tested with the geometry the engine senses with (range, depression angle, a terrain ray),
weighted by detection probability. A bidder beyond the ridge outbids the current custodian before
the view is lost, and make-before-break keeps the old custodian watching until the new one reports.
Ridge Handoff holds 100 of 100 seeds. The weakness is a wrong guess at a junction; the fix is a
multi-hypothesis forecast.
</details>

<details><summary><b>13. How do you know decision code never uses truth?</b></summary>

- The crate graph enforces it: `skein-autonomy` depends only on `skein-model`, so it cannot name
  the world. `check_boundary.py` runs in CI.
- A decision gets only a `LocalView`: its own state, its own detections (no identity), its inbox and
  public data.
- The View-as tests poison every other source with sentinel values.
- M1a's cross-model review found one leak, a detection covariance computed from the true range,
  which could be inverted. It is now computed from measured geometry and pinned by a test
  ([M1a Q15](m1a-sense-and-track.md#12-questions-to-be-able-to-answer)).
</details>

<details><summary><b>14. (The M1 visitor's first question.) T15.0 changed hands five times in 51 s. What is your hysteresis, how did you pick it, what does a handoff cost, and is the churn a bug?</b></summary>

- **The rule.** A challenger must beat the holder's claimed bid by 10 %, and the holder adds a 5 %
  continuity bonus. Both are spec defaults (§6.5), and their only proof is for fixed bids (Q11).
- **Why churn can still happen.** Bids move: as a vehicle drives, visibility and travel change
  every round for both drones, so two drones with similar geometry can each clear 10 % in turn.
- **What a handoff costs.** Make-before-break keeps the old custodian watching until the new one
  reports, and Ridge Handoff shows no gap in view over 100 seeds. Valley Watch seed 1 logs 262
  custody transfers in 20 minutes (`docs/metrics/valley-watch.json`). But the track-quality cost of
  a handoff (NIS and covariance growth across the overlap) has not been measured.
- **Bug or price?** Unknown, and the release note says so. Before M2's evidence plan, the
  autonomy-reviewer investigates with a churn metric (the roadmap).

Measured and answered in M2a: [`docs/perf/m2a/custody-churn-investigation.md`](../perf/m2a/custody-churn-investigation.md)
and [`docs/study/m2a-radio.md`](m2a-radio.md#2-custody-first) §2.
</details>

<details><summary><b>15. (The visitor's second question.) Where is the swarm blind, and why isn't coverage on the operator's map?</b></summary>

- **Why it is missing.** The ground station keeps no coverage grid in M1: each drone keeps its own,
  merged by gossip. View as Dnn shows one drone's. "7 untracked" is a floor from the declared
  vehicle count, and where they are is exactly what the operator cannot know. Showing it from truth
  would break the information boundary the lenses exist to keep.
- **The honest version.** Show where the team has looked, and how long ago, from what the station
  has received. That needs the station to merge coverage, which M2's coverage anti-entropy provides,
  and M1.5 reserves its place in the Layers panel.
- **Why P2 outranked P1.** A display bug: the label printed the weight. Since `18ef332` labels follow
  operations convention, P1 the highest weight, and the engine's weights are unchanged. The draw
  form starts at P1 (high), the weight 2 that M1c's form sent (`bbf50a6`).
</details>

<details><summary><b>16. (The visitor's third question.) What happens when the mesh partitions, and what breaks first as you cut the message budget?</b></summary>

- **M1 runs on an ideal channel** (spec §6.9), so M1 has no measured answer. Today's load is about
  3.5 messages per drone-second on Valley Watch: 211,346 messages from 50 drones over 1,200 s
  (`docs/metrics/valley-watch.json`).
- **M2's design (the M2 spec):**
  - A partitioned holder's claims stop arriving, its 5 s lease expires, and the slot frees on the
    other side. The result can be two custodians, one each side, until the mesh heals.
  - Claims carry the track's position and resolve by gated association, so identities that differ
    between nodes still name one vehicle.
  - Intent travels by anti-entropy, so an order pends and lands on heal.
- **How it will be tested:** Cut Off, Stranded and Far Valleys, with paired seeds. Duplicate custody
  against M1b's baseline, and a central-with-fallback comparison arm (OD7).
- **What breaks first as the budget shrinks:** M2c's capacity work measures it; not yet known.
</details>

<details><summary><b>17. What is the weakest part of M1?</b></summary>

Three things, in different units:
- **The first screen.** The five-second test was a partial pass: the visitor had the held figure and
  the untracked count, but could not point at trouble and guessed "if forced". The screen shows no
  coverage and does not say where the trouble is (Q15).
- **Custody churn under moving bids** (Q14), unexplained until measured.
- **The unmeasured laptop:** the machine a hiring manager is likely to use has no figures.

After those come the M1b list: slow search before first detection, identity collisions, and swaps
where vehicles meet.
</details>

---

## 11. Try it

```bash
cd web && npm run wasm && npm run dev          # the app at http://localhost:5190
# ?probe=1 measures this machine; ?probe=light is the phone's run; ?lookahead=0 turns the look-ahead off
cargo test --workspace                          # 274 tests pass, 2 ignored
bash tools/parity/parity.sh                     # native against WebAssembly, six scenarios
node tools/perf/wasm-tick.mjs scenarios/valley-watch.json      # tick and snapshot size (after parity)
node tools/metrics/area-pull.mjs scenarios/valley-watch.json   # C4: the engine's search scores per area
node tools/perf/probe-table.mjs docs/perf/m1/desktop.json docs/perf/m1/desktop-uncapped.json
cd web && npm test && npm run build && npm run smoke
```

---

## 12. Further reading

- Bar-Shalom, Li, Kirubarajan, *Estimation with Applications to Tracking and Navigation* (Wiley,
  2001): filter consistency, NEES and NIS.
- Julier and Uhlmann, "A non-divergent estimation algorithm in the presence of unknown
  correlations", ACC 1997: Covariance Intersection.
- Choi, Brunet, How, "Consensus-Based Decentralized Auctions for Robust Task Allocation", *IEEE
  Transactions on Robotics* 25(4), 2009.
- web.dev, "RAIL", "Largest Contentful Paint", "Cumulative Layout Shift" and "Time to Interactive":
  the budgets of spec §8.2 and how the probe reads them.

---

## Since this note

`docs/metrics/valley-watch.json` is seed 1 of Valley Watch on the code as it stands. It has been
made again with each change of behaviour since M1, most lately in v0.3.2, where a drone reads a
teammate's claim by position ([design note](../specs/2026-11-24-identity-under-scarcity.md)). This
note cites it in two places, and the table covers those two. The note's other numbers come from the
M1 release note, from commands and from tests, and were not read again here.

| The note says | Where | The file says now | File | Last held at |
|---|---|---|---|---|
| Valley Watch seed 1 logs 262 custody transfers in 20 minutes | §10, question 14 | 84. The fall is M2a's, from the rule that a custodian keeps station with its vehicle (`e0ab314`: 262 to 84). v0.3.2 left seed 1 at 84 | `docs/metrics/valley-watch.json`, `metrics.custody_transfers` | `62d1693` |
| About 3.5 messages per drone-second on Valley Watch: 211,346 messages from 50 drones over 1,200 s | §10, question 16 | 4.5 messages per drone-second. The file counts 271,192 messages, 1,200 of them the ground station's own, which has sent a heartbeat since M2a | The same file, `load.drone_mean.messages_per_s`, `metrics.messages_sent` and `metrics.sent_by_node[0]` | `62d1693` |
