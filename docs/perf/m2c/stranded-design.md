# Stranded: what was specified, what was built, and why

Stranded (`scenarios/stranded.json`) is M2c's scene for the stranded-side climb (M2 spec §7.4) and its gate, the time to
reconnect (§13). The spec asked for a subteam that a jammer cuts off from a main team. That scene cannot be built on the
Valley of Fire tile, and this record says why, what was tried, and what Stranded is instead: one custody team, alone,
cut off from its station by terrain, which reaches the operator again by climbing.

Every figure below names the command it comes from. Build first with `cargo build --release -p skein-cli`.

2026-11-25: the figures in this record are as read at `63bf715`, before a teammate's claim was read by position
(`1b6545d`), and they stay; the committed files hold the readings made again on that code, C3's with the gate's
bounds given (`--max-median 20 --max-p90 26`).

## The commands

| | Command | What it gives |
|---|---|---|
| C1 | `./target/release/skein coverage-map --scenario scenarios/stranded.json --out docs/perf/m2c/coverage-stranded.json` | The committed map: the station's reach at 150 m and at the 400 m climb altitude, read at +2 dB |
| C2 | the same with `--margin -2 --out FILE` | The same read at −2 dB, M2a's "no link at all" reading |
| C3 | `./target/release/skein check-reconnect --scenario scenarios/stranded.json --seeds 100 --inputs scenarios/inputs/stranded-order.json > docs/perf/m2c/check-reconnect.json` | The climb arm's baseline, with the order |
| C4 | C3 with `--helpers none > docs/perf/m2c/check-reconnect-none.json` | The no-help arm |
| C5 | C3 without `--inputs` | The climb arm without the order |
| C6 | `bash tools/metrics/summaries.sh` | `docs/metrics/stranded.json`: seed 1, no inputs |
| C7 | `./target/release/skein coverage-map --scenario FILE --jammers on --out FILE` on a layout written as its row below describes it | A layout that was not taken; its file is not committed |
| C8 | C3 with `--altitudes default > docs/perf/m2c/check-reconnect-default-altitudes.json` | The climb arm at the fleet's default altitudes, with the order: reported, not gated |
| C9 | C8 without `--inputs` | The same without the order |
| C10 | C8 with `--helpers none > docs/perf/m2c/check-reconnect-default-altitudes-none.json` | The no-help arm at the default altitudes, with the order: reported, not gated |
| C11 | C10 without `--inputs` | The same without the order |

"Reconnected", "episode", "blip" and "later cut" are `check-reconnect`'s terms (`crates/skein-cli/src/reconnect.rs`): a
member is reconnected when the station hears it and it has heard the station within 10 s; the episode is the first
stretch of 5 s or more with no member reconnected.

## What was specified, and why it was not built

The spec's Stranded was two custody teams: a main team of 40 from the station at (5115, 5115) over Valley Watch's five
areas, and a subteam of six in a far valley, (8400, 8400) to (10000, 10000), which a ground jammer cuts off from the
main team at 250 m AGL. A climb to 400 m was to reach the main team again. Three layouts were allowed, and each was read
with the jammer on (C7; the best pair is Far valley to North road in all three):

| Layout | Jammer | Best pair at 250 m, to be under −2 dB | Best pair with the subteam at 400 m, to be over +2 dB | Far valley to the station, 250 m / 400 m |
|---|---|---|---|---|
| S1 | 10 W at (7600, 6900) | +3.05 dB | −14.47 dB | −18.87 / −36.24 dB |
| S2 | 1 W at (7600, 6900) | +8.70 dB | −4.59 dB | −17.47 / −26.33 dB |
| S3 | 10 W at (8400, 7600) | +1.40 dB | −3.33 dB | −17.95 / −28.30 dB |

Both conditions fail in all three, and the second fails worse than the first. Three facts of the tile and the model
decide it, and none depends on where the jammer or the valley sits.

1. **At 250 m the teams are in line of sight.** The jammed table shows it: the best pair still links at 250 m in all
   three. When the sites were searched, the valley's best links to the main areas read the same at 250 m and at 400 m
   with no jammer, so a climb had nothing to clear; a 200 m lattice over the whole tile had 98.2 % of its drone pairs
   linked at 250 m and 99.84 % at 350 m; and every one of 139 candidate squares held a pair to a main area at +11 dB
   or better. (These three are the search's readings; they were not re-run for this note.)
2. **A climb raises the jammer's noise with the signal.** The climbed drone loses the terrain that masked it from the
   jammer. The station column shows it: 400 m reads 9 to 17 dB worse than 250 m.
3. **Two custody teams do not stay apart.** Every custody drone searches every mission area, and a team that is cut off
   never learns the other areas are covered. In the search's runs of a subteam beside Valley Watch's team, the subteam
   spent 3.7 % of its drone-seconds inside its own area: it flew to the main areas and was heard on the way, with or
   without a climb. (Not re-run here.)

## The layouts tried without a jammer

Terrain alone can cut a team off from the station, and a climb can clear terrain. The search then looked for that:

| Layout | Cut off without help | The climb | Why not taken |
|---|---|---|---|
| The team alone on the north-east shelf, 800 × 600 m at (8200, 6400), station at (5115, 5115), fleet at 250 m | 100 of 100 seeds never heard | 100 of 100 heard again, 10.8 to 28.9 s after the cut | No road in the area: no vehicle, no custody to keep. The search found no larger area that stays cut off at 250 m |
| The same shelf, 1.2 km square at (8400, 6400), fleet at 150 m | 100 of 100 never heard | 100 of 100, median 32.4 s | No road, so no custody |
| Two teams, fleet at 150 m, the subteam in the north-west corner and a main team on patrol | 20 of 20 never heard | 20 of 20 in 15.4 to 21.4 s, through the main team only (+3.84 dB at best) | The main team must patrol, not take custody (fact 3), and the heal link is thin |
| **Taken.** Station at (8500, 4300) by the east road, fleet at 150 m, one team on the north-east road loop with three vehicles | 100 of 100 never heard (C4) | 100 of 100, median 18.7 s (C3) | |

The first row was run on the engine as it is now. The second and third are the search's readings and were not re-run.
The layout taken is the only one in which a climb decides contact and the team has custody to keep.

## The scenario's choices that are not the fleet's defaults

| Choice | Default | What it costs |
|---|---|---|
| The station at (8500, 4300) | (5115, 5115) in every other Valley of Fire scenario | Stranded is its own world: nothing measured here says anything about Valley Watch's station |
| Search and all three observation altitudes at 150 m | 250 m; 150, 250 and 350 m | The scene's clean heal depends on it. A custodian never rises to see better, so custody here is custody from 150 m. At the default altitudes (C8) the team is still cut off in every seed, later (72.9 to 440.5 s into the run), and is heard again sooner (median 13.8 s), in 9 seeds with no climbed drone carrying the heal. It is cut off again in 40 of 100 seeds, in 37 of them in a run in which the station brought a climber down: see "Off 150 m" |
| One team, one fleet group | The spec's two | No main team is reached: the climb reaches the station itself. `check-reconnect` takes the last fleet group as its members, here every drone |
| `custody.helpers: "climb"` | `none` | The only committed scenario in which a drone climbs |

The area is "North-east loop", (8600, 9000) to (10230, 10230): 192 search cells and the closed road loop, where the
three vehicles drive. Six custody drones launch 80 m around (9500, 8250), south of the area, where the station hears
them.

## Static readings

From `docs/perf/m2c/coverage-stranded.json` (C1), with the station's 2 m antenna and no mast:

| Altitude | Area cells that reach the station at +2 dB | At −2 dB (C2) | Best cell | The whole tile at +2 dB |
|---|---|---|---|---|
| 150 m | 0 of 192 | 0 of 192 | −13.85 dB | 45.6 % |
| 400 m | 180 of 192 (93.75 %) | 187 of 192 (97.4 %) | +10.38 dB | 79.0 % |

At 150 m the area's best cell is 13.85 dB short of a link coming up. At 400 m twelve cells are still short of +2 dB.

## The moving fleet

100 seeds per arm with the order (C3, C4), from `docs/perf/m2c/check-reconnect.json` and `check-reconnect-none.json`:

| | Climb | No help |
|---|---|---|
| Seeds with an episode | 100 | 100 |
| The episode begins | 20.9 to 76.0 s into the run, median 30.0 s | the same |
| Heard again | 100: 7.9 s at the least, median 18.7 s, p90 23.1 s, 30.9 s at the most | 0: censored at the run's end |
| All six reconnected, from the episode's start | 8.4 to 33.3 s, median 20.1 s | never |
| Later cuts of 5 s or more | none | n/a |
| Blips (under 5 s) | 1, in seed 21 | 1 |
| Drones that climb in a run | 1 in 90 seeds, 2 in 10 | none |
| Each climb's true level before and at the top | −102 dBm and −102 dBm: no jammer | n/a |
| The first climber credited with the heal | 96 seeds | n/a |
| Custody of the three vehicles, mean; least and most | 0.942; 0.894 and 0.983 | 0.018; 0.000 and 0.070 |

The gate's bounds are this baseline's X(60) and X(96), rounded up: 20 s on the median and 26 s on the p90.

99 seeds lose contact once. Seed 21 loses it twice: first for a stretch under 5 s, its blip, and then for its episode,
20.7 s from 46.8 s into the run.

These are the station's readings, as §13 defines the measure. The station counts a drone heard for 5 s after its last
heartbeat, so an episode begins about 5 s after the team's last two-way link has gone and ends the tick a heartbeat
arrives: the team is out of contact about 5 s longer than each figure of "Heard again" says.

**The order.** `scenarios/inputs/stranded-order.json` adds a watch area, "Loop west", (9000, 9400) to (9400, 9750) on the
road loop, at priority 2, at tick 280. That is seed 1's episode start, 24.9 s, plus 3 s, rounded up to a whole second.
- It falls inside the episode in 34 of the 100 seeds. In those, every drone holds it 3.6 s after the heal at the median
  and 7.6 s at the most.
- It brings back no later cut: none with it (C3) and none without it (C5).
- Custody with it is 0.9421 and without it 0.9429 (C5).

**Seed 1** (C3; the summary in `docs/metrics/stranded.json` is the same run without the order):

| Time | What happens |
|---|---|
| 0.5 s | The station hears the team: the anchor |
| 24.9 s | No drone is reconnected: the episode begins |
| 28.0 s | The operator's order is made. No drone hears it |
| 29.0 s | Drone 3 climbs |
| 37.8 s | The station hears a drone again: the episode ends after 12.9 s. Drone 3 is credited |
| 38.1 s | The station's heartbeat names drone 3: it is the relay, and holds |
| 39.6 s | All six are reconnected |
| 40.1 s | Every drone holds the order, 12.1 s after it was made and 2.3 s after the heal |

Its custody is 0.919 with the order and 0.923 without, and with no help 0.003.

## Off 150 m

"No seed is cut off again" is a reading at 150 m. There no cell of the area reaches the station, so the station never
has a node that reaches it without a climbed drone, no climber's own link ends anywhere, and nobody is released. Higher
up a low drone links to the station now and then as it flies. Two things follow. The release checks pass on that link,
and the climbers come down under a team that then loses it. And a cut is sometimes healed with no help at all: the
team is heard again through such a link before, or without, a climb.

Stranded at the fleet's default altitudes (250 m search; 150, 250 and 350 m observation), 100 seeds:

| | Climb, with the order (C8, committed) | No help, with the order (C10, committed) | Climb, without the order (C9) | No help, without (C11) |
|---|---|---|---|---|
| Seeds cut off | 100 | 100 | 100 | 100 |
| Heard again | 100; median 13.8 s, p90 20.9 s | 98; median 91.9 s, p90 382.0 s (2 never) | 100; median 14.8 s, p90 19.0 s | 97; median 112.7 s, p90 367.5 s (3 never) |
| Of those, a climbed drone carries the heal | 91; in 2 of the other 9 no drone had climbed yet | none climbs | 91; in 1 of the other 9 none had climbed yet | none climbs |
| **Seeds cut off again for 5 s or more** | **40**, 51 times; in 3 of them no climber came down in the run | **98**, 240 times | **31**, 34 times; in 1 no climber came down | **97**, 276 times |
| Climbs; climbs that ended on a release | 160; 50 | 0; 0 | 144; 36 | 0; 0 |
| Custody, mean | 0.9406 | 0.2923 | 0.9472 | 0.2678 |

So off 150 m the climb is not what ends every cut, and a release is not behind every later cut. With no help the team
is heard again in 98 seeds of 100, after 91.9 s at the median where the climb takes 13.8 s, and it is cut off again
in 98. The first cut begins on the same tick in both arms in every seed; with the climb the team is heard again sooner
in 91 seeds, on the same tick in 9, and later in none. What the climb buys there is the picture: custody 0.94 against
0.29.

The gate does not pass there, and is not run there: C8 is a reported reading, for the next change to the release rule
to move.

The station lists a climber only when its checks have passed on six release turns in a row, 50 s (§7.3). That number
was chosen on this row. Before the rule was built, a scratch build with the number of turns as a setting gave, over 100
seeds without the order, the seeds cut off again:

| Search / observation altitudes, m | One turn | Three | **Six (built)** | Twelve |
|---|---|---|---|---|
| 150 / 150, 150, 150 (Stranded) | 0 | 0 | **0** | 0 |
| 200 / 200, 200, 200 | 9 | 6 | **1** | 1 |
| 150 / 150, 250, 350 | 10 | 4 | **2** | 1 |
| 150 / 150, 150, 350 | 11 | 7 | **4** | 2 |
| 250 / 150, 150, 150 | 87 | 80 | **33** | 6 |
| 250 / 150, 250, 350 (the defaults) | 89 | 78 | **31** | 5 |

Six is the least that halves the defaults' row, the rule set for adopting one. This tree reproduces the built column
only: its first row is C5 and its last C9, and the rows between need a copy of the scenario with its `drone` block
changed. The other columns are that scratch build's. Stranded as committed came out byte for byte the same at every
setting.

What each turn costs is 10 s more of every climber's hover after a heal. Over 20 seeds of Far Valleys and of Cut Off
with the climb on, the first release came 59 s and 60 s after the mast and the heal with six turns, where it came after
9 s and 10 s with one. Custody was 0.4870 for 0.4883 and 0.7229 for 0.7235: lower by 0.0012 and 0.0006, against a
spread over seeds of 0.0085 and 0.062. Paired by seed, Cut Off's difference is two standard errors from zero (0.0003),
so it is small and probably real. It puts Far Valleys with the climb 0.0005 under its own no-help arm (0.4875,
`check-custody --helpers none`, 20 seeds), where with one turn it was 0.0008 over. The drone-time spent climbed rises
by 11 % in Far Valleys and 51 % in Cut Off (the scratch build, one turn against six). No drone was cut off for 5 s
after a release in either, at any setting.

## What the 100 seeds exercise, and what rests on tests

`check-reconnect` reports what its runs exercised of the release and the relay, per seed and summed (`exercised`).
Over the 100 seeds:

| `exercised` | With the order (C3, the committed baseline) | Without it (C5) |
|---|---|---|
| `climbs` | 110 | 110 |
| `descents`: climbs that ended on a release | 0 | 0 |
| `one_way_climbs`: by a drone that had heard the station in the 10 s before | 0 | 0 |
| `relay_lapses`: a climbed drone no longer the relay | 0 | 0 |
| `relay_slot_ticks`: drone-ticks a relay held a slot | 118, in seeds 16 (72) and 93 (46) | 0 |

Every climb also has its `named_s`: each of the 110 climbers became the relay, none lapsed and none came down, so each
ends its run as the relay.

So the 100 seeds show two things. A climber the station names hovers, and the link holds: no seed is cut off again.
And the station releases nobody. Of the rules below they reach one, in two seeds, for 11.8 drone-seconds in all. Each
rests on the tests named, not on this measurement.

| Rule (M2 spec) | In Stranded's 100 seeds | What it rests on |
|---|---|---|
| The relay hovers and takes no new slot (§7.4) | every seed | the gate (C3) |
| The station releases no climber whose own link would not hold (§7.3) | every seed: `descents` 0 | the gate's `later_cuts`; `crates/skein-autonomy/tests/release.rs` |
| The relay gives up a slot it holds, at a zero bid (§7.4) | with the order, seeds 16 and 93: a relay held a slot for 7.2 and 4.6 drone-seconds, and then none, still the relay. Without the order, never | `crates/skein-autonomy/tests/custody.rs`; in flight, `a_relay_holding_a_slot_gives_it_up_to_a_teammates_bid_in_flight` |
| The relay's 10 s lapse (§7.4) | never: `relay_lapses` 0 | the unit tests in `crates/skein-autonomy/src/climb.rs`; in flight, `stranded_resumes_identically_inside_the_relays_10_s_lapse`, Stranded with its station cut off for 15 s |
| The climb of a drone that hears the station while the station hears none of its side (§7.4, the one-way band) | never decides: `one_way_climbs` 0 | the unit tests in `climb.rs`; the state itself is saved and restored in `stranded_resumes_identically_from_a_climb_the_station_does_not_yet_hear` |
| A climber is listed only after six passing turns in a row (§7.3) | never: no climber's checks pass here | `tests/release.rs`; in flight, the release test below, which lists at its sixth turn, and `a_cut_pair_resumes_identically_while_a_helpers_passing_turns_are_counted` |
| A release, the descent and its end (§7.3) | never: `descents` 0 | `tests/release.rs`; in flight, `a_released_climber_is_on_its_way_down_until_it_levels_off_at_its_search_height_or_above_it` and `a_cut_pair_resumes_identically_with_a_released_climber_on_its_way_down` |

The tests named "in flight" are engine tests in `crates/skein-engine/src/sim/tests.rs`. Those of a release and of the slot run
Radio Crossing with two drones cut off for 60 s, not Stranded.

The gate does not report how a relay's slot ended, a teammate's bid or its own track dropped, nor a release the station
listed that no drone acted on: `descents` counts the drones that started down. `one_way_climbs` has no test in which
it is not 0. The default-altitudes reading does reach that rule: 9 of its 160 climbs are by a drone that had heard
the station in the 10 s before (C8; 11 of 144 in C9).

## Limits

- **Every climber stays up for the run** (`descents` 0 in both arms of the order, C3 and C5). The station releases a
  climbed drone only if the drone would keep a link of its own from its old altitude (§7.3), and on a team behind
  terrain at 150 m none would.
- **Off 150 m the station releases climbers against links that pass.** At the default altitudes the team is cut off
  again in 40 of 100 seeds with the order and 31 without (C8, C9); in 3 and 1 of those no climber came down in the
  run, and the first cut had healed with no help. Before the six turns' hold it was 89 without the order. See
  "Off 150 m".
- **Every climber the station names is a relay, and nothing sheds the second.** Ten seeds fly with two drones hovering
  at 400 m (C3). Without the order it is two in eight seeds and three of the six in one (C5).
- **A relay keeps a slot nobody bids for.** A relay gives up custody by letting any teammate's bid take its slot (§7.4).
  If none bids, it keeps the slot and watches from where it hovers.
- **The relay hovers, so search is thinner.** One drone of six no longer searches. Where two climbed, two do not.
- **The give-up path barely ran in flight here.** Every climber is named 2.9 to 29.1 s after it climbs, inside the
  30 s in which it may make no new bid. A relay held a slot in two seeds of the 100 with the order, for 11.8
  drone-seconds in all, and in none without it. See the table above for its tests.
- **A lapsed relay bids at once.** The 10 s without a naming are its only hold. Once its last teammate's heartbeat is
  5.1 s old it is no relay either, and may bid inside its first 30 s.
- **The climb can be 10 s late by rule.** A drone counts itself without the station 10 s after it last heard it, or
  10 s after the station's heartbeats stop naming its side; the station's neighbor table keeps a name for 5 s.
- **A relay costs the station a failed check every 10 s.** Under the first limit it never passes, and it is tried first
  on every turn for the rest of the run. That cost is not measured at scale with many climbers held up.
- **One heard drone can hold every climber up.** A drone the station lists over a link its model does not predict is
  in the component and in nothing the model says is left, whoever is the candidate (§7.3's limits).
- **Three of the relay's readings differ by a tick** (§7.4's limits): the round against the motion on the tick a relay
  starts down, 10.0 s against 10.1 s, and 5 s against 5.1 s.
- **Twelve of the area's cells are not healed at 400 m.** A relay that holds over one of them would not be heard; none
  did in these 100 seeds.
- **One world, one altitude.** See the choices above: these figures are Stranded's, not the fleet's.
