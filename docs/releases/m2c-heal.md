# M2c Heal: the engine (v0.2, part one)

A team that loses its ground station now gets back in touch by itself, and an order the operator gave while it was
out lands when it is heard again. This note covers the engine and its measurements; the console's part, added after it, is the section
"On the console" below.

[Design](../specs/2026-09-28-m2-contested-design.md) (§4, §7.2 to §7.4) ·
[Plan](../plans/2026-10-21-m2c-heal-engine.md) ·
[Stranded's design note](../perf/m2c/stranded-design.md) ·
[Budgets](../perf/m2c/measurements.md) ·
[Boundary review](../perf/m2c/boundary-review.md)

## Try it

```bash
cargo build --release -p skein-cli
S=./target/release/skein
# Stranded: a team behind terrain climbs to be heard. 100 seeds, with an order given during the cut.
$S check-reconnect --scenario scenarios/stranded.json --seeds 100 --inputs scenarios/inputs/stranded-order.json --max-median 20 --max-p90 26
# The same with no help: nobody is heard again.
$S check-reconnect --scenario scenarios/stranded.json --seeds 100 --inputs scenarios/inputs/stranded-order.json --helpers none
# Cut Off: an order given during the cut reaches every cut-off drone after the heal.
$S check-intent --scenario scenarios/cut-off.json --inputs scenarios/inputs/cut-off-order.json --seeds 34 --max-p90 1
```

## What it adds

- **Intent is re-sent until every drone holds it.** The station re-broadcasts the operator's intent every 10 s. A
  drone that hears a teammate advertise an older version sends it the newer one, with a backoff counted on the copies
  it hears so that a healed group is not flooded. The version counts the operator's orders, not routine refreshes.
  The station keeps, per version, which drones have told it they hold it
  (`crates/skein-autonomy/tests/antientropy.rs`, `crates/skein-autonomy/tests/intent.rs`).
- **Search memory is shared in slices.** Each drone gossips a sixtieth of its coverage grid a second, so two sides of
  a healed cut agree on what has been searched within a minute.
- **A cut-off team climbs.** A drone that has been without the station for 10 s, and ranks lowest among the teammates
  it hears, searchers before custodians and then by the value of what each is doing, climbs to the ceiling. Every further 20 s the next-lowest follows, up to
  half the drones it hears. A drone counts itself without the station when it has not heard it, and also when the station's
  heartbeats name none of its side (`crates/skein-autonomy/src/climb.rs`).
- **The climber becomes the relay.** A climbed drone that the station's heartbeat names hovers where it is, keeps no
  search goal, makes no custody bid, and lets any teammate's bid take a slot it holds
  (`the_relay_gives_up_its_slot_make_before_break_and_bids_again_only_once_it_is_no_relay`).
- **The station lets climbers down carefully.** One at a time, every 10 s, and only when the team would stay whole
  without that drone and the drone would keep a link of its own from its old altitude, over links the station's model
  predicts. A climber is listed only after its checks have passed on six turns in a row
  (`crates/skein-autonomy/tests/release.rs`).
- **Stranded**, a scenario: six drones and three vehicles on a road loop that terrain hides from the station.
- **Two more gates in CI**, `check-intent` over 34 seeds and `check-reconnect` over 100, and the paired arms
  `--helpers none` and `--altitudes default`.

## Measured

| Claim | Result | Source |
|---|---|---|
| A stranded team is heard again | 100 of 100 seeds; median 18.7 s, p90 23.1 s, 30.9 s at the most; gated at 20 s and 26 s | [check-reconnect.json](../perf/m2c/check-reconnect.json) |
| It stays heard | no seed is cut off again for 5 s or more | the same file, `later_cut_seeds` |
| Without the climb it is not | 0 of 100 seeds are heard again | [check-reconnect-none.json](../perf/m2c/check-reconnect-none.json) |
| The operator keeps the picture | the station holds custody of the three vehicles 94.2 % of the time, against 1.8 % with no help | the same two files, `custody_mean` |
| An order given during the cut lands | in the 34 seeds where it was made while the team was out, every drone holds it 3.6 s after the heal at the median and 7.6 s at the most | [check-reconnect.json](../perf/m2c/check-reconnect.json), `order_after_heal_*` |
| On Cut Off every cut-off drone gets the order | 34 of 34 seeds, within 0.1 s of the heal. Cut Off's heal falls on a re-broadcast tick; off it the drones' own re-sends carry the order (`check_intent_delivers_by_the_drones_re_sends_when_the_heal_is_off_a_re_broadcast`), and the design bound is one 10 s period | [check-intent.json](../perf/m2c/check-intent.json) |
| The two sides agree on what was searched | 38 to 47 s after the heal, median 46 s, 34 seeds | the same file, `coverage_agreed_s` |
| Native and browser builds agree | identical digests on every tick, 12 of 12 cases, each resumed from a snapshot mid-run: Stranded with a drone climbed, and Stranded at the default altitudes while a released climber comes down | `bash tools/parity/parity.sh` |
| The engine keeps up | 2.81 ms a tick in WebAssembly on Valley Watch (contested), against 3.0 ms, on a desktop 25 to 40 % busy. M2b's engine read 2.52 ms in the same session, so this engine costs 6 to 8 % more | [measurements.md](../perf/m2c/measurements.md) |
| Scale is unchanged | 21.3 ms a tick at 200 drones, 22.0 ms for M2b's engine beside it | [bench.json](../perf/m2c/bench.json) |

The reconnect times are the station's readings: it counts a drone heard for 5 s after its last heartbeat, so the team
is out of contact about 5 s longer than each figure says.

## What the reviews found

Each change to decision code was reviewed by a fresh agent told not to trust the author's report, and to break the
code and see whether a test fails.

The commits named carry the figures in their messages.

- **The release rule cut teams off again.** The search for Stranded's site found the station releasing climbers whose
  team then lost its link. Five causes were fixed (`11ac26c` to `1a764fb`), among them a released drone forgotten the
  tick it started down and link predictions under the noise floor.
- **The climber wandered off.** With the release fixed, the team's last link was still lost 25 times in 100 seeds
  after its first heal. In 23 of them the one climbed drone held a custody slot, and in 22 it had followed its vehicle
  out of reach. The relay rule above ended that: no loss in 100 seeds (`817bb8c`).
- **The first review** found that "released until it is back down" could last the whole run, 47 of 61 released drones
  in one scenario, and that a drone in that state hid the drones depending on it from the release check (`8a9f5d3`).
  It also showed that a new field could be left out of a snapshot with every test passing, because the digest hashes
  the same bytes the snapshot saves. Every resume test now compares the restored state field for field (`0fb2b11`).
- **The second review** removed Stranded's altitude setting and the gate failed in 89 of 100 seeds: at the fleet's
  default altitudes the station released on links that last seconds. The hold was measured at three, six and twelve
  turns before it was built, and six adopted as the least that halves the row (`4db4227`). The same review found the
  new gate's own tests thin, the command's exit code among them (`fe1cc47`).
- **The third review** found one sentence of the design note that its own data contradicted (`63bf715`).
- **The boundary review** read the whole branch for one question, whether any decision uses information its node
  could not have, and found none that does ([boundary-review.md](../perf/m2c/boundary-review.md)). It also found that
  no parity case reached a release, so native and WebAssembly builds had never been compared on that path. A twelfth
  case now does, resumed while a released climber is coming down (`251d39b`).

## Limits

- **"Never cut off again" holds at Stranded's 150 m.** At the fleet's default altitudes the team is still cut off
  again in 31 of 100 seeds without the order, down from 89 before the hold, and in 40 with it. The climb still earns its
  place there: custody 0.94 against 0.29 with no help
  ([default altitudes](../perf/m2c/check-reconnect-default-altitudes.json),
  [and with no help](../perf/m2c/check-reconnect-default-altitudes-none.json)).
- **Stranded is one team alone, with no jammer.** The scene first specified, a subteam that a jammer cuts off beside a
  main team, cannot be built on this terrain; the design note gives the measurements.
- **Behind terrain every climber stays up for the run**, and a second climber hovers as a second relay (10 seeds of
  100).
- **The relay hovers**, so one drone of six no longer searches, and it keeps a slot nobody bids for.
- **The hold costs a little where releases were already safe**: climbers come down 50 s later in Far Valleys and Cut
  Off with the climb on.
- **The timings were taken on a busy machine**, with M2b's engine run beside them as the control.
- **CI runs the gates against their bounds; it does not regenerate the committed 100-seed readings.**
- **A heard drone's card is the drone's own record** (M2 D12), the relay's reasons included. The mark, the RELAY tag,
  the lists and the receipt are the station's.

The design note's own list of limits is longer and more exact.

## On the console

Added 2026-11-22 ([design](../specs/2026-11-21-heal-console.md)). Everything the operator's picture shows of the heal
comes from what the ground station has: the heartbeats it received and its own radio's neighbor table. No decision, no
message and no saved state changed, and no committed digest moved.

- **A climbed drone is marked** with a chevron above its frame, from the `climbed` flag of its last heartbeat.
- **The relay is named.** A drone that reports the climb and that the station hears directly reads RELAY on its
  label, its row and its card. The picture learns of a climb only when it hears the climber: on Stranded's seed 1
  the drone climbs at 29.0 s and the picture marks it at 37.8 s. The tour's last step reads both off the running
  app (`web/src/guide/figures.ts`), and an engine test holds their order
  (`crates/skein-engine/src/sim/heal_console_tests.rs`).
- **View as** gives the drone's own account: when it climbed, and whether it is the relay by its own rule.
- **An order says who has it**: "received by n of m", from the versions the drones report holding. On seed 1 the
  order given during the cut reads received by 0 of 6 while the team is out, and by all 6 once it is heard again.
- **The operator's log names a terrain-clearance guard from the heartbeat's flag**, not from the truth, which closes
  the one truth read the boundary review found in the log. The log is kept beside the simulation and is not part of
  its saved state or digest, so no digest moves. In the committed summaries no guard acts (`clearance_interventions`
  is 0 in every scenario's summary under `docs/metrics`), so the line's proof is the engine's tests.
- **The tour's last step is Stranded**: cut off, a climb the operator's picture cannot yet see, the relay, the order
  received by all six, and three of three vehicles held.

## Next

In the engine: a floor so that the last climber of a group is not released, relay tasks planned by the station, and
an airtime budget. None of the three is built.
