# M2c: information-boundary review of the whole branch

- **Range:** `3cf495c..3b5adb5`, 52 commits. Under `crates/` it adds 7,822 lines in 37 files.
- **Date:** 2026-11-21, at `3b5adb5`.
- **Kind:** a review by reading, of one question over the whole range. It reports and changes nothing.

## The question

Does any decision made by a drone or by the ground station use information that node could not have: world truth,
another node's private state, the engine's link table or component labels, a jammer's position or schedule, the delivery
log, or the future?

The project's rule is that `skein-autonomy` depends only on `skein-model`. A drone decides from its `LocalView`: its own
sensing, its own navigation state, the messages delivered to it, public parameters and the public map. The station decides
from its `StationView`: the messages it received, its own radio's report, its own antenna, public parameters and the
public map. M2 spec §10 and §11 (`docs/specs/2026-09-28-m2-contested-design.md`) state the rule and the saved state.

## Verdict

No. Every input to a drone's or the station's decision in this range is the node's own state, the content of a message
delivered to that node on that tick, or public data.

- **Blocker: none.** No decision reads truth, no message is filled or corrected by the engine, and no state the range
  adds is left out of a snapshot.
- **Major: one.** No parity case reaches a release of a climbed drone, so the native and WASM builds are never compared
  on that path. This is a gap in what the gate measures. The reading found nothing on the path that could differ.
- **Minor: four.** Three are documents or a test that say more, or less, than the code does. One is a truth read in the
  operator's log that predates the range and is already scheduled.

## Method

1. Read the range's diff of `crates/skein-model`, `crates/skein-autonomy` and `crates/skein-engine` in full, and the
   CLI runners `crates/skein-cli/src/{intent,reconnect,coverage}.rs` for what they read and whether they write.
2. For each field of `LocalView` and `StationView`, found the line in `Sim::step` that fills it and followed it back to
   its source. For each new or widened message, found the line that writes each field.
3. Read the code the new decisions lean on although the range does not change it: the channel's delivery, the link
   cache, the radio's observation (`observe_radio`) and the report a brain builds from it.
4. Searched the three deterministic crates for hash collections, float `%`, `mul_add`, `powi`, platform transcendentals,
   clocks, threads, I/O, globals and randomness, then read every sort, every tie and every float comparison the range
   adds.
5. Listed every field of every struct the range adds to a brain, the station or the channel, and every serde attribute
   that skips one.
6. Ran the boundary check, clippy and the workspace's tests once each, and one seed of one scenario for the Major's
   evidence. The commands and their output are at the end.

**File names.** A bare file name below stands for one path:

- `sim.rs`, `channel.rs`, `links.rs`, `jamming.rs`, `kinematics.rs`, `scenario.rs`, `export.rs` are in
  `crates/skein-engine/src/`;
- `station.rs`, `release.rs`, `climb.rs`, `custody.rs`, `patrol.rs`, `intent.rs`, `contact.rs`, `search.rs` are in
  `crates/skein-autonomy/src/`;
- `view.rs`, `msg.rs`, `params.rs`, `radio.rs` are in `crates/skein-model/src/`.

Any other file is given with its path. In the two tables that follow, a line number with no file is in `sim.rs`, and
"filled from" is the line of `Sim::step` that writes the field.

## The views: every field and its source

Fields the range adds are marked **new**. The others are listed because the new decisions read them.

### `LocalView` (`view.rs:60`), built at lines 1084 to 1108

| Field | Filled from | Source | Kind |
|---|---|---|---|
| `tick`, `dt` | 1085, 1086 | The step's tick and the constant `DT` | Clock |
| `id` | 1087 | The drone's own id | Own |
| `nav` | 1088 to 1091 | The drone's own `kin`: its true position and velocity. `NavState`'s own note: "M0 fills it from truth; M4 adds drift and GPS denial" | Own state |
| `guarded` (**new**) | 1092, from `DroneSlot.guarded` | Line 986: what `kinematics::step` returned for this drone in this tick's flight, true when its clearance guard lifted it (`kinematics.rs:73` to `84`). Nothing about any other node | Own state |
| `inbox` | 1093, `inboxes[id]` | Filled at 1067 by the channel's delivery of the messages sent in the tick before; emptied at 1234 | Messages delivered this tick |
| `observations` | 1094 | Line 1017: this drone's own detections from the sensing step | Own sensing |
| `map` | 1079, 1095 | The scenario's terrain and roads | Public |
| `mission` | 1096 | Built once at line 561 from the scenario: station site, patrol area, mission areas, search grid | Public |
| `params`, `sensor`, `tracking`, `search` | 1097 to 1100 | The scenario's parameter sections | Public parameters |
| `custody`, with `helpers` (**new**, `params.rs:407`) | 1101 | The scenario's `custody` section; `helpers` is `none` unless the scenario says `climb` | Public parameter |
| `radio` | 1102 | The scenario's `RadioParams` (`radio.rs:31` to `58`): frequency, powers, gains, thresholds, the contact time. It holds no cut, no mast schedule and no jammer | Public parameters |
| `radio_observation` | 1103 to 1106, entry `id` of the channel's observations | `observe_radio` (`jamming.rs:487` to `542`), traced under check 3 below | Own radio |
| `rng_key` | 1107 | `AgentKey::derive(seed, id)` at line 554 | Own randomness |

### `StationView` (`view.rs:246`), built at lines 1137 to 1151

| Field | Filled from | Source | Kind |
|---|---|---|---|
| `tick`, `dt` | 1138, 1139 | As above | Clock |
| `inbox` | 1140, `inboxes[0]` | The same delivery, to node 0 | Messages delivered this tick |
| `operator_inputs` | 1141 | Lines 966 to 974: the inputs whose tick has come. Later inputs stay in the pending queue, which no view holds | Operator, due now |
| `map`, `mission`, `tracking` | 1142 to 1144 | The scenario | Public |
| `radio` | 1145 | The scenario's `RadioParams` | Public parameters |
| `radio_observation` | 1146 to 1149, entry 0 of the channel's observations | `observe_radio`, for node 0 | Own radio |
| `antenna_m` (**new**) | 1150 | `Scenario::antenna_m(t)` (`scenario.rs:244` to `249`): `radio.station_antenna_m`, or the mast's height from the tick it is raised. The value at this tick only, never the schedule | Own state |

The range adds no other field to either view. Its other changes to `skein-model` are message content, listed next.

## What the views carry: new and widened messages

The engine builds a `Message` in two places only, lines 1124 to 1130 of `sim.rs` for a drone and 1158 to 1164 for the
station. Each sets `from`, `seq` (the sender's own counter, `stamp`, line 152), `to` and `sent_tick`, and moves the
payload in as the brain wrote it. No other code outside a test builds a message, sends one or writes to a payload.

| Content | Writer | Written at | From what |
|---|---|---|---|
| `Heartbeat.intent_version` | Drone | `custody.rs:888`, `patrol.rs:159` | The version of the intent it holds (`IntentSync`) |
| | Station | `station.rs:348` | Its own intent's version |
| `Heartbeat.climbed` | Drone | `custody.rs:889` (`patrol.rs:160` and `station.rs:349` write false) | Its own `Stranded.climb` |
| `Heartbeat.value` | Drone | `custody.rs:890`, `patrol.rs:161` (the station writes 0) | `value_of` (`custody.rs:811`): the score of the option its own decision record carries out |
| `Heartbeat.guarded` | Drone | `custody.rs:891`, `patrol.rs:162` (the station writes false) | Its guard latch: set from `view.guarded` every tick (`custody.rs:820`, `patrol.rs:90`), cleared when a heartbeat is sent |
| `MissionIntent.refresh_tick` | Station | `station.rs:324` | Its own tick, when it authors a changed copy |
| `Intent`, re-sent | Drone | `custody.rs:877`, `patrol.rs:148`, from `IntentSync::resend` (`intent.rs:124`) | The copy it holds, unchanged. The message's `from` is the re-sender, so no drone counts it as hearing the station (`contact.rs:22`) |
| `Intent`, re-broadcast every 10 s | Station | `station.rs:329` to `336` | Its own intent |
| `CoverageSlice` | Drone | `custody.rs:854` to `861`, from `Coverage::slice` (`search.rs:81`) | A run of its own coverage grid |
| `RelayPlan` | Station | `release.rs:474` to `480` | Its own release list and its sequence number |

## Findings

### Blocker

None.

### Major

**M1. No parity case reaches a release, so native and WASM are never compared on that path.**

- **Where.** `tools/parity/cases.txt` lists 11 cases. Only `scenarios/stranded.json` sets `custody.helpers` to `climb`,
  so it is the only case in which a drone climbs.
- **What is missing.** In that case no climber is released.
  - The committed 100-seed run has 110 climbs and 0 descents (`docs/perf/m2c/check-reconnect.json`, `exercised`).
  - Seed 1 with the parity case's own input log has 1 climb and 0 descents (the last command below).
  - The plan says so of the case's resume: "no climber is released" (`docs/plans/2026-10-21-m2c-heal-engine.md`,
    Task 9, step 5).
- **The path no case runs.** All of it is state in the digest.
  - The station lists a helper and sends the list: `release.rs:449` to `481` (`released`, `plan_seq`, `last_plan`,
    `last_listing`, and a `RelayPlan` on the channel, with its encoded size in the metrics).
  - A drone takes the plan and starts down: `climb.rs:120` to `124` and `190` to `199` (`Stranded.plan`, `climb`,
    `named`).
  - The station notes the descent and counts the drone down: `release.rs:313` to `331` and `371` to `379` (`Descent`,
    the level reading, the bound).
  - The WASM run's snapshot resume (`tools/parity/run-wasm.mjs`, at half the run) never falls inside a release either.
- **What parity does reach.** The heartbeat's new fields and the coverage slices run in every custody case. Cut Off's
  log gives its order at tick 3,300, the order `check-intent` measures. Stranded has the climb, the relay and, by
  reading, the release checks once its team is back; its WASM resume at tick 4,500 is taken with a drone climbed.
- **Risk, by reading.** Low. The path is integer and boolean logic, one subtraction of a terrain height, one division
  by a constant, a rounding and comparisons. None of it is platform arithmetic. The finding is that the gate the
  project never loosens does not measure it.
- **Suggested fix.** One more parity case in which a climber is released, with the mid-run resume falling while it is
  coming down, as Far Valleys' case resumes a second before its mast. Stranded at the fleet's default altitudes
  releases in 38 of 100 seeds (`docs/perf/m2c/check-reconnect-default-altitudes.json`; on seed 2 drone 5 climbs at
  147.0 s and starts down at 330.1 s). The parity runners take a scenario file, so this needs either a committed
  scenario or an arm that both runners accept.

### Minor

**m1. The operator's log still names a clearance guard from truth; the heartbeat's guard flag is read by nothing.**

- **Path of the truth.** `kinematics::step` returns whether the guard acted (`sim.rs:986`). The log's `ClearanceGuard`
  event is pushed in the same step, on that tick, if the station heard the drone as the tick began (`sim.rs:997` to
  `1006`). The station could know it only from the drone's next heartbeat, up to a second later, and not at all if
  that heartbeat is lost.
- **Path the range adds.** `view.guarded`, the brain's latch, `Heartbeat.guarded`, `FleetEntry.guarded`
  (`station.rs:239`). Only a test reads the last (`sim.rs:6616`).
- **Standing.** It is the log, not a decision, and it predates the range. M2 spec §16's U10 row says the guard "is
  world truth no heartbeat carries, which the station never learns before M2c's guard flag". The UI plan schedules the
  change (`docs/plans/2026-10-21-m2c-heal-ui.md`: "the operator's log names a clearance guard only from a heartbeat's
  guard flag, never from truth"). At this head it is still open.

**m2. The spec's lists do not name the guard flag, and §11 names less state than is saved.**

- §4.1's heartbeat fields and §10's table of view changes omit `guarded`. §10 is the list a boundary review starts
  from, and `LocalView.guarded` is a new input to every drone. The plan lists it (Task 1).
- §11's state list names the holders' "burst ticks heard" only. Also saved are each brain's last copy heard, last
  copy sent and pending advertisers (`intent.rs:36` to `40`), its guard latch, each drone's `guarded`, the station's
  `reconnected_since` and `Metrics.station_received`. The comment on `SNAPSHOT_FORMAT` (`sim.rs:1662` to `1669`) lists
  them; the spec does not.
- Fix: one row in §10, one field in §4.1, and §11's list brought level with that comment.

**m3. §11 still places reconnect episodes in the evaluator; they are built as a runner.**

- §11 says the evaluator's accumulators for "reconnect episodes and their attribution" are serialized with `SimState`,
  and that later attribution "belongs in `Evaluator`". The range adds no evaluator state: `check-reconnect` computes
  them from per-tick reads (`crates/skein-cli/src/reconnect.rs`).
- The plan's R10 rules this and adds "the release note says so". `docs/releases/` has no M2c note at this head, and
  §11 is not amended.
- No state is lost by it. A reader of §11 would look for saved state that does not exist.

**m4. `crates/skein-engine/tests/intent_restore.rs` pins two of `IntentSync`'s five fields, and its header claims all.**

- Its header says "every field of `IntentSync` is state". It saves at tick 250 and compares the re-sends after.
- At tick 250 `pending` is empty (the phase at 250 took it), and `last_copy` and `last_sent` are both tick 100, already
  older than the 5 s they are compared against. A restore that dropped any of the three would send on the same ticks.
  The test pins `intent` and `bursts`.
- All five are saved: the struct derives its serialization with no field skipped. So the claim is true, and this test
  is not what shows it.
- Fix: save at a tick where every field is set (after a send, and a few ticks past a phase so that an advertiser is
  pending) and assert that the restored value equals the saved one, as `assert_resumes` does for the whole state
  (`sim.rs:4571`). Equality is needed, not only the send ticks: `last_sent` never decides alone, because `last_copy`
  is never older.

## Traced and found clean

### 1. The views

The two tables above. Every new field is the node's own state. `guarded` is the drone's own guard, `antenna_m` the
station's own antenna at this tick, and `custody.helpers` a scenario parameter every node is given.

### 2. Message content is node-authored, and delivery follows the tick's links

- **Authorship.** Every field in the second table is written by the sender's brain from its own state. The engine
  adds the header and nothing else.
- **Timing.** A message sent in tick t is in flight until step 4 of tick t + 1, where it is delivered or dropped.
  The station decides in step 7 on the inbox filled in step 4, so it never reads what the drones sent that tick.
- **Forwarded.** The links are refreshed first, from the positions after this tick's flight and the cuts active at
  this tick (`channel.rs:385`). A broadcast goes down a tree over pairs linked both ways and not cut, and a node
  receives only if its hop and every hop above it survive the packet-error draw (`channel.rs:287` to `335`, `402` to
  `407`). A unicast walks the same tree (`channel.rs:476` to `492`).
- **Direct.** Outside the sender's two-way component a node receives only over a directed link from the original
  sender that is up and not cut, and only if that hop survives (`channel.rs:421` to `438`, `458` to `475`).
- **Ideal channel.** Everything is delivered to everyone (`channel.rs:24` to `59`), as the scenario asks.

### 3. The radio's own report

`observe_radio` (`jamming.rs:487` to `542`) builds each node's observation from what arrives at that node.

- **The level** is the noise plus interference at the node's own antenna, plus a 2 dB normal draw on the node's own
  stream, once a second.
- **A neighbor is listed** only if it transmitted this tick, as an original sender or as a forwarder that had the
  message (`channel.rs:408` to `412`; the tree asks a hop only of a parent that received), and only if the directed
  link from it to this node is up and not cut (`links.rs:237`). A node across a cut is never listed.
- **Its level** is the transmitter's power less the cached path loss plus this node's gain: the power at this node,
  with noise on this node's stream. Nothing measured at the other end enters.
- **Entries age out** 5 s after they were last heard.
- **The report** a brain sends adds nothing: the lowest of its last three levels, rounded, and the same neighbor list
  (`crates/skein-autonomy/src/radio.rs:90` to `102`).

### 4. The station

- **What the release reads** is `Known` (`release.rs:112` to `123`): the tick; the fleet entries and radio reports it
  took from heartbeats; its own radio's report; the largest id it has heard, since it is not told the fleet's size
  (`station.rs:281` to `283`); the contact time; the terrain; the radio parameters; and its own antenna position
  (`station.rs:287`).
- **A predicted link** is the public loss model between last reported positions, at last reported levels and never
  under the floor (`release.rs:147` to `195`). The own-link check moves the drone's own reported position to its
  reported pre-climb height (`release.rs:335` to `348`).
- **The grouping** of cut-off drones is the same model over last reports (`station.rs:421` to `450`).
- **"The station names a drone"** reaches the drone one way only: `Stranded::hear` reads the neighbor table inside a
  station heartbeat in the drone's own inbox (`climb.rs:149` to `174`). The same heartbeats, and no other message, tell
  it that the station hears none of its side.
- **A release** reaches a drone only as a `RelayPlan` from node 0 in its inbox (`climb.rs:120` to `124`).
- **`Sim::receipt`** passes the scenario's fleet size (`sim.rs:758`). It is a query for the operator's order card, and
  no decision calls it.

### 5. Runners and the engine's bookkeeping

- **The delivery log** is a field of `Sim` outside `SimState` (`sim.rs:500` to `502`). `Sim::deliveries` is its only
  reader. In the channel it is written through `note` and the ideal channel's `record` alone, and no branch of
  delivery depends on its presence. The engine's test steps a cut world 400 ticks with the log on and off and compares
  the digest every tick (`sim.rs:3902`). Only the CLI turns it on; the WASM crate has no call.
- **`export-run`** observes through `&Sim` (`export.rs:556`) and buffers outcomes in the exporter.
- **The runners** `check-intent` and `check-reconnect` read truth by design: the true links, the true level and each
  brain's state. Each steps a `Sim` built with its scheduled inputs and calls nothing else that writes.
  `coverage-map` steps no run; it computes from the terrain and the radio model.
- **In `Sim::step`** nothing reads a brain's new state. The only production readers of `climb`, `relay`, `teammates`,
  `unheard_since` and `releases` outside the brains are the CLI runners.
- **`Metrics.station_received`** is state, counted from the station's inbox whether or not the log is on.

### 6. Determinism

- **Banned constructs.** None in the three crates outside tests: no hash collection, float `%`, `mul_add`, `powi`,
  platform transcendental, clock, thread, I/O or global. The range adds no draw of randomness.
- **Order.** Every new collection is a `BTreeMap`, or a `Vec` in id, tick or listing order.
  - The release order sorts by `(value by total_cmp, id)` (`release.rs:407`).
  - The climb ranks by `(holds a slot, value by total_cmp, id)` (`climb.rs:213` to `220`).
  - The searches are breadth-first in ascending id (`release.rs:198` to `213`, `station.rs:389` to `415`).
  - The release list is in listing order, and the first candidate in order to have passed its turns is listed.
  - A same-version intent copy replaces the held one only if its refresh tick is strictly newer, and the station
    authors at most one copy a tick (`intent.rs:64`, `station.rs:319` to `336`).
- **Floats.** The new arithmetic is `+ − × ÷`, comparisons, and the existing `libm` loss model. `f64::max` at
  `release.rs:154` and `344` takes levels in dBm whose result feeds only a `>=` after a subtraction, where the sign of
  a zero cannot change the outcome. A NaN in a reported value orders deterministically or fails its comparison.
- **Integers.** No new arithmetic can overflow on reachable values, and none depends on the width of `usize`, which
  differs between the native and WASM builds.

### 7. Saved state

- **The digest** is the hash of `SimState` (`sim.rs:1737`); a snapshot is `SimState` with the coverage grids packed
  beside it (`sim.rs:1749`).
- **Drones.** `DroneSlot.guarded`; each brain's guard latch and `IntentSync` (five fields); for a custody brain,
  `Stranded` (five fields). All derive their serialization and none is skipped.
- **Station.** The four new `FleetEntry` fields and `Releases` (eight fields, with each `Helper` and its `Descent`).
  All saved, including the number of passing turns a helper needs.
- **Channel.** The range adds no channel state.
- **The one skipped field** in the decision crates is `StationBrain.memo` (`station.rs:108`), from before the range.
  The range gives it a new caller, the grouping of cut-off drones. It is provably derived: an entry is reused only for
  the two positions it was computed from, bit for bit, and terrain and radio are the run's constants
  (`station.rs:438` to `450`). A restored station computes the same predictions again.
- **The tests** restore with a drone climbed, with a climb the station does not yet hear, inside the relay's lapse,
  with a released climber coming down, and while passing turns are counted (`sim.rs:4598` to `4797`). Each compares the
  restored state with the saved one field by field before comparing digests, so a field left out would show at once.
- **The format number** is 10 against 9 before the range. The layout changed more than once under 10 inside the
  branch, which the constant's comment states. The web app's source has no persistent storage call, so no snapshot
  outlives a build.

## Commands run, and their output

Rust 1.93.0. Each was run once.

`python tools/check_boundary.py`

```
information boundary ok
```

`cargo clippy --locked -j 4 --workspace --all-targets -- -D warnings` exited 0 with no warning:

```
    Finished `dev` profile [unoptimized + debuginfo] target(s) in 5.35s
```

`cargo test --locked -j 4 --workspace -- --test-threads=4` ran every test binary and the doc-tests with no failure.
The capture kept the last 60 result lines, so the counts of the first four binaries (the autonomy crate's unit tests
and its `antientropy`, `brains` and `contact` tests) are not quoted. `cargo test` stops at the first failing binary, and
the run went on through all the later ones. Among the lines kept:

```
     Running tests\custody.rs (target\debug\deps\custody-34a1b11bc81f1fa1.exe)
test result: ok. 24 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.07s
     Running tests\intent.rs (target\debug\deps\intent-3e61e16fa59ccef9.exe)
test result: ok. 15 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s
     Running tests\release.rs (target\debug\deps\release-e586de216cb09670.exe)
test result: ok. 28 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.02s
     Running tests\cli.rs (target\debug\deps\cli-ddd78320a3d21408.exe)
test result: ok. 64 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 27.32s
     Running unittests src\lib.rs (target\debug\deps\skein_engine-72451ead1c3f0eb1.exe)
test result: ok. 303 passed; 0 failed; 3 ignored; 0 measured; 0 filtered out; finished in 124.54s
     Running tests\intent_restore.rs (target\debug\deps\intent_restore-29dab857d5f7eaf5.exe)
test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
     Running unittests src\lib.rs (target\debug\deps\skein_model-0183a8c37c0fad62.exe)
test result: ok. 81 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.09s
```

`./target/debug/skein check-reconnect --scenario scenarios/stranded.json --seeds 1 --inputs scenarios/inputs/stranded-parity.json`
exited 0. Its `exercised` reads 1 climb, 0 descents, 0 one-way climbs, 0 relay slot ticks and 0 relay lapses. Its one
climb is drone 3's, at 29.0 s, named by the station at 38.1 s and never down. This is M1's evidence, on the debug
build.

## Not checked

- **Parity was not run.** This review took no native against WASM comparison. The last two commits of the range
  change no file under `crates/`, `scenarios/` or `tools/parity/` (`git diff --stat 3b5adb5~2..3b5adb5`), so a parity
  result taken at `3b5adb5~2` holds for the head. By M1, no parity run reaches a release in any case.
- **The gates were not run:** `tools/metrics/summaries.sh --check`, `check-intent`, `check-reconnect` at its seeds,
  `check-custody`, `handoff`, and no release build.
- **Whether the rules are right.** The climb ranking, the relay, the release checks and the intent backoff were read
  for what information they use, not for whether they allocate well, converge, or hold custody. The relay's zero bid
  and its handover were not traced through the auction.
- **Consistency math and the literature** (filters, gating, the auction against its sources) were outside this
  question.
- **Code the range does not change** was read only where a new decision leans on it: delivery, the link cache, the
  radio's observation and report. The trackers, the auction, the evaluator and the jamming evidence were not re-read.
- **Presentation.** Frames, queries, the WASM bindings and the web app were checked only for this: the range changes
  `frame.rs` (`crates/skein-engine/src/`) in a test alone and the WASM crate not at all, and the bindings never turn
  the delivery log on.
- **No mutant was run.** m4's reading is a hand trace of the test's ticks.
- **Tests** were judged only where named above.

## What was done about the findings

Added to this report after the review, on 2026-11-21. Line numbers above are those of `3b5adb5`.

- **M1, fixed** (`251d39b`). Parity has a twelfth case, `stranded-default-altitudes`: Stranded at the fleet's default
  altitudes on seed 91, over its full 9,000 ticks with the order's input log. Drone 4 is listed for release at tick
  4,300 and starts down at 4,301; the WASM run's resume at tick 4,500 falls while it is coming down; the station
  counts it down at tick 4,527. A second release runs from tick 7,600 to 7,666. Its scenario is
  `tools/parity/fixtures/stranded-default-altitudes.json`, held by a test to `scenarios/stranded.json` without its
  altitudes; an engine test holds the case to its purpose. Parity passes on 12 of 12 cases. Both descents end on a
  level heartbeat, so the descent's time bound is still not compared between the two builds.
- **m2 and m3, fixed** (`2f28b6d`): the M2 spec's §4.1 and §10 name the guard flag, §11 lists the state M2c saves, and
  §11 says reconnect episodes are computed by `check-reconnect` and not saved.
- **m4, fixed** (`7a06410`): the intent restore test saves at a tick where all five fields are set and compares the
  restored value with the saved one; leaving any one field out of the snapshot fails it.
- **m1, open.** The operator's log still names a clearance guard from truth. It is scheduled with the console's part
  of M2c, which reads the heartbeat's guard flag instead.
