# M2c Heal — study note

2026-11-25: this note's figures are as read when it was written. The files it links have been made again since, on
later code, and the table at its end, [Since this note](#since-this-note), lists what moved.

2026-11-28: the code links were anchored again. Each opens on its symbol as the tree stands after the merge with
`main` (`ac62861`), which moved code and unit tests into module files; the line numbers are no longer those of the
commit named below.

A study note explains one milestone's mechanisms well enough to explain and defend them: the idea, the key rules and
equations, the tuning, the measured results, and where each piece breaks. This one covers the engine part of M2c Heal
as merged, `main` at `9659fc8`; line numbers in code links are that commit's. The
[release note](../releases/m2c-heal.md) lists the evidence and the
[M2 spec](../specs/2026-09-28-m2-contested-design.md) holds the design (§4, §7.2 to §7.4, §11, §13). The console's
part came after this note was first written: it marks a climbed drone, names the relay and counts an order's receipt,
each from what the station has received (release note, "On the console"). This note is about the engine.

**How to use it.** Read a section, open its code links, run its test, then answer the questions in §12 aloud before
reading the answers. If you can't explain a number in §9, reread the section that produced it. This note builds on
[M2a's](m2a-radio.md) (the link budget, hysteresis, delivery, "heard") and [M2b's](m2b-jamming.md) (receiver levels,
the radio's own report) and does not repeat them.

**Sources.** Every figure names its file. A bare file name stands for one path: `check-*.json`, `arms.json`,
`bench.json`, `coverage-stranded.json`, `stranded-design.md`, `measurements.md` and `boundary-review.md` are in
`docs/perf/m2c/`; `climb.rs`, `release.rs`, `station.rs`, `intent.rs`, `custody.rs` and `search.rs` in
`crates/skein-autonomy/src/`, with `tests/…` beside them. "Spec" is the M2 spec. A code such as `817bb8c` is a commit
on `main` whose message carries the figures quoted from it.

1. [The idea](#1-the-idea)
2. [Terms and numbers](#2-terms-and-numbers)
3. [Intent anti-entropy](#3-intent-anti-entropy)
4. [Coverage slices](#4-coverage-slices)
5. [The stranded-side climb](#5-the-stranded-side-climb)
6. [The relay](#6-the-relay)
7. [The station's release of climbed drones](#7-the-stations-release-of-climbed-drones)
8. [Stranded, the scenario](#8-stranded-the-scenario)
9. [The gates and the measured results](#9-the-gates-and-the-measured-results)
10. [Five failures, and what each one teaches](#10-five-failures-and-what-each-one-teaches)
11. [Limits](#11-limits)
12. [Questions to be able to answer](#12-questions-to-be-able-to-answer)

## 1. The idea

"Walk me through what you built in M2c":

> Through M2b a team that lost its ground station did nothing to get it back. An order the operator gave during the
> outage was broadcast once and missed, and what each side had searched meanwhile was never sent to the other. M2c
> adds the repair. The station re-broadcasts the operator's intent every 10 s, and any drone that hears a teammate
> advertise an older version re-sends the newer one, with a backoff so that a drone which cannot hear draws no flood.
> Each drone gossips a sixtieth of its coverage grid a second. A drone that has been without the station for 10 s and
> ranks lowest among the teammates it hears climbs to 400 m; every further 20 s the next-lowest follows, up to half. A
> climbed drone the station names hovers as the team's relay and gives up custody. The station lets climbers down one
> at a time, only over links its own model predicts, and only after its checks have passed on six turns in a row. On
> Stranded, a team of six behind terrain, the station hears the team again in 100 of 100 seeds, 18.7 s into the outage
> at the median, and in 0 of 100 without the climb.

Three properties to be able to state:

- **Nothing new crosses the information boundary.** Every rule reads the node's own state, the messages delivered to
  it, public parameters and the public map (`boundary-review.md`, "Verdict"). The station predicts links with the
  public loss model and the positions drones last reported; only the engine calls that model with truth (spec §3.6).
- **The climb is a scenario switch.** `custody.helpers` is `none` unless a scenario says `climb`, and Stranded is the
  only committed scenario that does (`stranded-design.md`). Intent repair and slices run everywhere.
- **All of it is saved state,** so it is in every snapshot and in the digest on which the native and WebAssembly
  builds are compared (spec §11).

## 2. Terms and numbers

Every term here is a node's own reading, never truth (spec §7.2 to §7.4).

- **Heard, deaf, reconnected, cut off.** The station *hears* a drone while it holds a heartbeat from it sent within the
  last 5 s ([`FleetEntry::contact`](../../crates/skein-autonomy/src/station.rs#L62)). A heard drone is *deaf* when that
  heartbeat says it last heard the station more than 10 s ago (D27). *Reconnected* is heard and not deaf
  ([`reconnected`](../../crates/skein-autonomy/src/release.rs#L127)); any other drone is *cut off*.
- **Climbed, named, relay, helper.** A *climbed* drone flies at the top of the band, 400 m above ground
  (`DroneParams::max_agl`), with the `climbed` flag in its heartbeat. The station's heartbeat carries its radio's
  neighbor table, the transmitters it hears (M2b); a drone in that table is *named*. The *relay* is a climbed drone
  that hears a teammate and was named within 10 s (§6). A *helper* is the station's record of a climbed drone (§7).
- **Listed link, predicted link.** Listed: both ends' neighbor tables name each other. Predicted: listed, and the
  model also gives the link 13 dB both ways between the two last reports (§7).
- **Release turn.** The station's check of its helpers, every 10 s, on ticks that are multiples of 100.

| Value | Where | Why this value |
|---|---|---|
| 10 s re-broadcast | `intent::REBROADCAST_TICKS` | Owner decision 8 (spec §16a); it gives §4.2's 12 s bound |
| 5 s between a holder's re-sends | `intent::SUPPRESS_TICKS` | *Proposed* (D5) |
| Two bursts, then one after 30 s, doubling | `intent::CYCLE_WAIT_TICKS` | D17 |
| 1/60 of the grid a second | `search::SLICES` | Owner decision 8; spec §17 item 4 would halve it if slices crowd a jammed channel |
| 5 s heard | `radio.contact_s`, `climb::HEARD_TICKS` | *Proposed* (D5) |
| 10 s to the first climb | `climb::CLIMB_AFTER_TICKS` | *Proposed* (D5); the same 10 s after which a drone is deaf (D27) |
| 20 s to each further climb | `climb::CLIMB_EVERY_TICKS` | *Proposed* (D5) |
| 30 s minimum climb; 30 s without a new bid | `climb::CLIMB_MIN_TICKS` | *Proposed* (D5; §7.4: "the time it cannot descend in") |
| 10 s relay lapse | `climb::RELAY_LAPSE_TICKS` | *Proposed* (§7.4): the first-climb time, and 20 s before the next climb |
| 10 s release turn; members back for 10 s | `release::RELEASE_TURN_TICKS`, `RECONNECT_HOLD_TICKS` | *Proposed* (D5); D8 |
| Six passing turns, 50 s | `release::RELEASE_PASS_TURNS` | *Proposed* (§7.3); chosen from a measurement (§10) |
| 13 dB to predict a link | `RadioParams::sinr_up_db` | The lowest rate's 3 dB plus a 10 dB fade margin (spec §3.2) |
| 11 dB to hold a link that is up | `RadioParams::hysteresis_db` = 2 | *Proposed* (D7, spec §3.4), so a marginal link does not toggle |
| Level under 1 m/s of sink; down after height ÷ 2 m/s + 10 s | `release::LEVEL_MPS`, `DOWN_RATE_MPS` | *Proposed* (§7.3); half the default descent rate; 210 s from 400 m |
| 15 s plan life; 5 s plan period | `climb::PLAN_LIVE_TICKS`, `release::PLAN_PERIOD_TICKS` | Spec §4.1's lease for `RelayPlan`; §7.2 |
| 5 s for an episode | `reconnect::CUT_TICKS` (`crates/skein-cli/src/`) | *Proposed* (§13) |
| ±2 dB design margin | `coverage::reach_margin_db` (`crates/skein-cli/src/`) | The radio's hysteresis (§8) |

*Proposed* is the spec's mark for a value its writer chose and the owner then confirmed (spec §16b). Of M2c's own
values only the six turns was measured against alternatives. The others stand as proposed, not tuned.

## 3. Intent anti-entropy

**Key idea:** an order is durable state with one writer, so deliver it by repair. Every node advertises the version it
holds, and a node that holds a newer one re-sends it. Anti-entropy is that loop of comparing and repairing. Before M2c
the station broadcast the intent when it changed and a drone took it from the station only, so an order made during a
cut reached nobody on the far side (spec §4.2; §14 says Cut Off's order "pends until M2c").

**What a version counts** (D21, *proposed*; [`station.rs`](../../crates/skein-autonomy/src/station.rs#L309), lines 309
to 336). The version rises only when an operator's input changes the intent in net effect, or when a track's high
priority ends because the picture dropped the track. A track that fusion renames rides under the same version with a
newer `refresh_tick`, and a holder orders copies by `(version, refresh_tick)`. The receipt below counts versions, so a
rename must not start its count again (`tests/intent.rs`: `an_input_with_no_net_effect_makes_no_new_version`,
`a_station_rename_rides_under_the_same_version_with_a_newer_refresh_tick`).

**The holder's rule** ([`IntentSync::resend`](../../crates/skein-autonomy/src/intent.rs#L124)):

```
every tick:   keep the copy with the larger (version, refresh_tick), whoever sent it
on my heartbeat phase (1 Hz: tick + id ≡ 0 mod 10), re-send my copy when all of these hold:
    my version ≥ 1, and since my last phase a teammate's heartbeat advertised an older version
    no copy of my version or a newer one reached me in the last 5 s (the station's copies count)
    I sent none in the last 5 s
    the backoff allows it for at least one of those teammates
```

**The backoff** (D17; [`allows`](../../crates/skein-autonomy/src/intent.rs#L102)). A drone that hears nothing keeps
advertising its old version, and its teammates cannot tell that it is deaf. Unlimited, they would answer it every 5 s
for the rest of the run. An allowance per holder does not stop that: the holders are spread over ten heartbeat
phases, and each phase would spend its allowance in turn (spec §4.2). So holders count **bursts heard**. A burst is
the copies of one version sent in one tick, at most the five or so holders that share a phase. Every holder hears
the same bursts, so all of them hold the same count and stop together.

- A holder counts the bursts sent after the advertiser's reported `heard_station`. Bursts less than 30 s apart form
  one cycle. Cycle 0 allows two bursts and each later cycle one. After cycle c is complete, the next burst is allowed
  30 s · 2^c after the cycle's last.
- With no loss, twenty holders answering one deaf drone send at ticks 50, 100, 400, 1,000, 2,200 and 4,600. The first
  gap is the 5 s suppression; the rest are 30, 60, 120 and 240 s (`tests/antientropy.rs`, the lossless run in
  `a_holder_that_missed_a_cycles_burst_adds_one_and_the_holders_agree_after`).
- A drone that reports a newer `heard_station` is answered at once, because the older bursts are no longer counted
  (`a_fresher_heard_station_starts_the_cycles_afresh`). A holder that lost every copy of a burst sends one extra, and
  the holders agree again (`a_holder_that_missed_a_burst_adds_at_most_one`).
- The station never answers a stale heartbeat. It sends its intent on a change and, once an order exists, on every
  tick that is a multiple of 100. Its copies are never bursts and never back off, and they suppress the drones'
  re-sends for 5 s (`the_stations_copy_suppresses_for_5_s_and_never_counts_as_a_burst`).

**Receipt** ([`StationBrain::receipt`](../../crates/skein-autonomy/src/station.rs#L506)). For a version v the receipt
is the drones whose last heartbeat reported v or later, out of the whole fleet, with the missing ids. A later version
confirms every earlier one, a drone never heard is missing, and a holder that falls silent still counts
(`the_receipt_counts_the_whole_fleet_and_never_falls_when_a_holder_falls_silent`). No decision reads it. It is for
the order card, which the console does not have yet.

**Measured, against the design bound.** The spec's bound after a heal is about 2.1 s (a stale heartbeat within 1 s,
the holder's phase within 1 s, a tick to deliver) and about 12 s if copies are lost, by the 10 s re-broadcast (§4.2).
On Cut Off every cut-off drone holds the order 0.1 s after the heal on 34 of 34 seeds (`check-intent.json`). That
figure belongs to the script: the cut ends at tick 4,200, a tick the station re-broadcasts on
(`scenarios/cut-off.json`). Off that phase a teammate's re-send carries the order:
`check_intent_delivers_by_the_drones_re_sends_when_the_heal_is_off_a_re_broadcast` (`crates/skein-cli/tests/cli.rs`)
ends a cut at tick 537 and finds a drone's copy delivered before the station's next one at 600. On Stranded, where the
heal is a climb and not a script, the order is on every drone 3.6 s after the heal at the median and 7.6 s at the most,
over the 34 seeds in which it was made inside the outage (`check-reconnect.json`, `order_after_heal_*`).

## 4. Coverage slices

**Key idea:** a delta cannot repair a partition, so each drone also repeats its whole search memory, a slice at a time.

A coverage grid holds, per cell, the tick the cell was last observed. Through M2b drones gossiped only the cells they
had just observed, so what one side saw during a cut was never sent again (spec §4.3). Now each custody drone also
sends one `CoverageSlice` a second, a contiguous sixtieth of its grid
([`Coverage::slice`](../../crates/skein-autonomy/src/search.rs#L81)): the slice with index `(second + id) mod 60`, of
`⌈cells / 60⌉` cells, each with its last-observed tick.

Valley Watch's 10,609 cells give slices of 177 cells, the last one 166 (`search.rs`'s tests). The receiver merges by
the cell-wise maximum, which is idempotent and independent of order, so duplicates and reordering cannot corrupt a
grid. Because the index includes the id, drones 1 to 50 send 50 different slices in one second and cover all 60 in
11 s (`drones_1_to_50_cover_every_slice_in_11_seconds_and_not_in_10`).

**Measured.** On Cut Off the two sides agree on every cell 38 to 47 s after the heal, median 46 s, on 34 seeds
(`check-intent.json`, `coverage_agreed_s`). The rule accounts for the 46: the cut-off side is the 15 drones with ids 36
to 50, which send 15 consecutive slice indices in one second and one new index each second after, so their side's
memory has been sent in full after 46 s. That is arithmetic from the rule, not a second measurement. The cost is
traffic: coverage messages delivered on Valley Watch (radio) rose from 2,962,554 to 5,924,886, with custody 0.8797
before and 0.8792 after (`c28f05c`).

## 5. The stranded-side climb

**Key idea:** altitude is the cheapest relay, so the drone that gives up the least goes up first, and nobody has to be
told to. Among drone pairs within 8 km, line of sight holds for 45.35 % at 60 m above ground and 98.80 % at 250 m
(spec §3.2). On Stranded, 0 of the area's 192 cells reach the station at 150 m and 180 do at 400 m
(`coverage-stranded.json`).

**The rule** ([`Stranded::step`](../../crates/skein-autonomy/src/climb.rs#L179)), which every custody drone runs on its
own inbox:

```
T       = ticks without the station                      (10 ticks a second)
allowed = 1 + floor((T − 100) / 200)    for T ≥ 100      (one at 10 s, two at 30 s, three at 50 s)
g       = the teammates I heard in the last 5 s, plus me
cap     = max(1, floor(g / 2))
climb when   fewer than min(allowed, cap) of those teammates report climbed
        and  no teammate that has not climbed ranks below me by (holds a slot, value, id)
```

- **`value`** is the score of the option the drone is carrying out, which every heartbeat reports
  ([`value_of`](../../crates/skein-autonomy/src/custody.rs#L1078)).
- **Searchers before custodians.** The first key is whether the drone holds a custody slot, so a custodian climbs only
  after every searcher in hearing, whatever its value
  (`a_drone_holding_a_slot_climbs_after_every_searcher_whatever_its_value`). The spec's sentence ranks by value alone
  and says custodians climb last; the code makes that an explicit key.
- **The exception.** A drone that hears no teammate has g = 1 and ranks lowest of one, so it climbs at 10 s even as a
  custodian (`a_deaf_custodian_climbs_at_10_s_and_keeps_its_slot` in `tests/custody.rs`).
- **Once climbed** it flies its task at 400 m. It comes down only when a `RelayPlan` from the station, sent within the
  last 15 s, lists it for release, and never within 30 s of climbing (`a_live_release_waits_for_30_s_after_the_climb`).

**Without the station, including the one-way case.** The first text said "has not heard the station for 10 s". That
is wrong for one band of path loss. The station transmits 6 dB more power than a drone, so the link from the station
closes up to 130 dB of loss and the link to it only 124 dB (spec §3.2's table). Between the two a drone hears the
station and the station does not hear the drone. The station counts that drone silent. By its own inbox the drone
counted itself in contact and never climbed, and where it had the lowest value, the teammates that had lost the
station waited behind it in the ranking. On one draft the station listed no drone from 28.9 s and no drone climbed
until 237.6 s (`7269292`).

The fix reads what the station already sends. A drone is without the station from the earlier of two ticks: the last
tick it heard the station, and the first station heartbeat whose neighbor table names neither the drone nor a teammate
it heard in the last 5 s. The second count ends at a heartbeat that names one of them
([`Stranded::hear`](../../crates/skein-autonomy/src/climb.rs#L117);
`a_drone_the_station_does_not_hear_is_without_it_10_s_on_though_it_hears_the_station`). After it that seed was heard
again 14.7 s after its cut, where it had taken 218.9 s (`7269292`). Only heartbeats count for this, and a heartbeat
with no radio report, as on the ideal channel, is contact.

## 6. The relay

**Key idea:** once a climbed drone is the path to the operator, holding that path comes before search and custody.

**Who** ([`Stranded::relay`](../../crates/skein-autonomy/src/climb.rs#L85)). A climbed drone that hears at least one
teammate and that a station heartbeat has named within the last 10 s. The drone itself must be named: if the station
names only a teammate, the team is heard through someone else, and this drone carries on
(`a_climbed_drone_the_station_names_is_the_relay_until_10_s_without_being_named`).

**What it does** (`custody.rs`, the round at line 499 and [`motion`](../../crates/skein-autonomy/src/custody.rs#L1021)):

- **It hovers.** It commands its own position each tick and keeps climbing if it is still on the way up. The model's
  path loss depends only on the two antennas' positions and the terrain (spec §3.2), so between a fixed station and a
  hovering relay it stops changing.
- **It keeps no search goal,** so its gossip keeps no teammate off that ground
  (`a_searching_relay_holds_its_position_and_keeps_no_search_goal`).
- **It makes no custody bid, and a slot it holds stands at a bid of zero.** A slot changes hands only when a bid beats
  the holder's by the auction's 10 % hysteresis; against zero, any teammate's bid does. The handover is the existing
  make-before-break one: the relay keeps watching until the new custodian reports
  (`the_relay_gives_up_its_slot_make_before_break_and_bids_again_only_once_it_is_no_relay`). If nobody bids, it keeps
  the slot and watches from where it hovers.
- **Before it is named** it carries on with its task, with one bar: a climbed drone with a teammate in hearing makes
  no new bid in the first 30 s of its climb ([`may_bid`](../../crates/skein-autonomy/src/climb.rs#L95)). Without the
  bar, 61 slots were taken and handed back in 56 of 100 seeds (`817bb8c`). On Stranded every climber is named 2.9 to
  29.1 s after it climbs, inside the 30 s (`stranded-design.md`, "Limits").

**How long.** Until it starts down on a release, or until the station has not named it for 10 s, through which it
holds. Then it carries on with its task and may bid again. Why the rule is this large is §10's first failure.

## 7. The station's release of climbed drones

**Key idea:** bringing a climber down is the risky move, so the station must show, from what it knows, that the team
stays whole without it, and that this has been so for a while. A climber left up costs a searcher. A climber brought
down wrongly costs the team its link until a drone climbs again. So every rule here errs toward leaving it up.

**What the station knows** ([`Known`](../../crates/skein-autonomy/src/release.rs#L112)): each drone's last heartbeat
and radio report, its own radio's report, the terrain, the radio parameters and its own antenna. It is not told the
fleet's size. A drone becomes a **helper** when its heartbeat first shows `climbed`; the heartbeat before gives its
pre-climb height above ground and noise level. It serves the group of cut-off drones it was in at the last 5 s
grouping, or itself alone. A drone first heard already climbed is never a helper and is never released
(`a_drone_first_heard_already_climbed_is_never_a_helper` in `tests/release.rs`).

**A release turn** ([`Releases::step`](../../crates/skein-autonomy/src/release.rs#L352)):

```
leaving    = the helpers on the release list + the helpers that started down and have not levelled off
candidates = the other helpers whose trigger holds:
                 every member it serves has been reconnected for 10 s, or no drone is cut off
must_stay  = the nodes that reach the station now, over listed links, without the listed helpers
ground     = the nodes that reach the station over predicted links without any climbed drone
for each candidate c, lowest (value, id) first:
    after = the nodes that reach the station over predicted links without leaving and without c
    pass  = every node of must_stay outside leaving and c is in after                 (the component check)
        and from c's place at its pre-climb height, a predicted link to a node of ground     (the own link)
    c.passes = c.passes + 1 if pass, else 0                 (a helper that was no candidate: passes = 0)
put on the release list the first candidate, in order, with passes ≥ 6                (at most one a turn)
```

The list goes out as a `RelayPlan` every 5 s while it is not empty, and as an empty list for 15 s after it empties, so
that a drone the station dropped does not descend on a stale plan (`34cbf20`).

**Why one at a time, and why a per-node test is not enough.** A node whose removal disconnects a graph is an
articulation point, and the natural test is "release a helper that is not one". Take two climbed drones that each link
drone 3 to the station. Neither is an articulation point, since without either one drone 3 still has the other. A
per-node test passes both, both leave, and drone 3 is cut off. So the station lists at most one helper a turn and
tests each candidate in the graph that already lacks every helper released before it
(`a_helper_is_released_after_its_members_are_reconnected_for_10_s_and_two_parallel_helpers_never_together`).

**The climber's own link.** The component check asks whether the others stay connected. The own-link check asks
whether the climber does, once it is down ([`own_link`](../../crates/skein-autonomy/src/release.rs#L335)). The station
takes the drone's reported position, lowers it to its pre-climb height above the terrain, takes its receiver level as
the largest of its pre-climb level, its current one and the noise floor, and asks the model for 13 dB both ways. The
far end must be a node of `ground`. A teammate that reaches the station only through a climber does not count: on a
team behind terrain every teammate is in range of the climber, so a link to one proves nothing (`95b4ebd`, two seeds
of 100 cut off again before it). The price is §11's first limit.

**Predicted links only, and none under the noise floor.** A listed link can be one that is gone or going. A neighbor
table keeps an entry for 5 s after the neighbor was last heard, and a link that is up holds down to 11 dB. On one
draft a released climber sank out of its link at 215.6 s; the station's table still listed it at the 220.0 s turn; the
last climber passed both checks against it, came down, and the team was cut off for 97.5 s (`200cad2`). So what a
release leans on must also be predicted at 13 dB, the level at which a link would come up afresh
([`predicted_from`](../../crates/skein-autonomy/src/release.rs#L181)). Who reaches the station now is read from lists.

The receiver level in a prediction is the node's last reported level, and never less than the −102 dBm floor
([`noise`](../../crates/skein-autonomy/src/release.rs#L147)). A reported level is the lowest of three measurements,
each with 2 dB of noise. M2b chose the lowest so that noise alone almost never reports interference (D19). That choice
makes the report read low in the quiet: the expected minimum of three standard normal draws is −0.85, so about 1.7 dB
under the floor (spec §7.3). A prediction at that level credits a link with margin it does not have: in the unit test
a link with 12.0 dB at the floor reads 16.0 dB at a reported −106 dBm
(`a_level_reported_under_the_noise_floor_reads_as_the_floor`). A raised level is read as reported.

**On its way down until it levels off.** A released drone clears its `climbed` flag the tick it starts down, about
150 m above where it will fly and still holding its links. Until it has levelled off the station counts it with the
helpers already released: nothing may be counted as staying through it, and what reaches the station only through it
is protected, so no other helper is released from under those nodes. Levelled off is the first heartbeat, after the
first without the flag, that shows it sinking slower than 1 m/s. Behind that stands a time bound: its whole height
above ground at 2 m/s, plus 10 s. §10's second failure is how this rule got its end.

**The hold.** Each check reads one tick's lists and reports. A helper is listed only when its checks, the trigger
among them, have passed on six turns in a row. A turn that fails, or on which it is no candidate, sets its count to 0
(`a_helper_is_listed_at_its_sixth_passing_turn_in_a_row_and_not_before` and the two tests after it). Six turns span
50 s, so one stretch of link shorter than 50 s cannot release anyone. A link that lasts longer and then goes still can.

## 8. Stranded, the scenario

[`scenarios/stranded.json`](../../scenarios/stranded.json): six custody drones and three vehicles on a closed road loop
in the tile's north-east corner, a station at (8500, 4300), every altitude set to 150 m, the climb on, no jammer, 900 s.
This section's figures are from `stranded-design.md`. The station is not Valley Watch's, so nothing measured here says
anything about Valley Watch. The 150 m is what makes the heal clean; §10's fourth failure is what happens without it.

**What was specified, and why it could not be built.** The spec asked for a subteam of six that a jammer cuts off from
a main team of 40 and that reaches the main team again from 400 m. Three layouts were read with the jammer on, and
both conditions failed in all three. Three facts of the tile and the model decide it:

1. **At 250 m the two teams are in line of sight.** The best pair had to be under −2 dB and read +3.05, +8.70 and
   +1.40 dB.
2. **A climb raises the jammer's noise with the signal.** The climbed drone loses the terrain that masked it from the
   jammer. The valley's link to the station read 9 to 17 dB worse at 400 m than at 250 m.
3. **Two custody teams do not stay apart.** Every custody drone searches every mission area. The subteam spent 3.7 % of
   its drone-seconds in its own area and was heard on its way to the others, with or without a climb.

Terrain alone can cut a team off, and a climb can clear terrain. Of the four terrain layouts tried, the one taken is
the only one in which a climb decides contact and the team has vehicles to keep custody of. At 150 m none of the
area's 192 cells reaches the station, and the best is 13.85 dB short. At 400 m 180 cells reach it at +2 dB and 187 at
−2 dB, and the best has 10.38 dB to spare.

**The 2 dB margin.** Those margins are measured from the 13 dB at which a link comes up. Reach is read at +2 dB, the
radio's hysteresis, so a link counted as closed does not toggle. A shadow is read at −2 dB, because a link above that
stays up once it is up (`crates/skein-cli/src/coverage.rs`, `reach_margin_db`).

**Seed 1**, with the order (`scenarios/inputs/stranded-order.json`):

| Time | What happens |
|---|---|
| 0.5 s | The station hears the team: counting starts |
| 24.9 s | No drone is reconnected: the episode begins |
| 28.0 s | The operator's order is made. No drone hears it |
| 29.0 s | Drone 3 climbs |
| 37.8 s | The station hears a drone again: the episode ends after 12.9 s |
| 38.1 s | The station's heartbeat names drone 3: it is the relay, and hovers |
| 40.1 s | Every drone holds the order, 2.3 s after the heal |

## 9. The gates and the measured results

Both gates are runners in `skein-cli`. They read the simulation's public state each tick and add no state to it.

**`check-intent`** (D18; `crates/skein-cli/src/intent.rs`). A drone outside the station's true two-way component on the
tick an order is made is cut off from that order. Its delay is its connected time until it holds the version: the
ticks on which it shares a component with a holder. One sample is taken per seed, the slowest cut-off drone's delay,
because drones that share one heal are not independent. The gate passes when every cut-off drone gets the order, the
coverage grids agree within 60 s of the heal (120 s where a slice was lost), and the samples' p90, X(31) of 34, is
within the bound: the first baseline's X(34) rounded up, which is 1 s (`check-intent.json`, `bound_s`).

**`check-reconnect`** (D6, D13; [`reconnect.rs`](../../crates/skein-cli/src/reconnect.rs)). Its members are the last
fleet group, which on Stranded is every drone.

- **The anchor** is the first tick any member is reconnected, or a scripted jammer's first switch-on if that is later.
  Nothing before it counts, so the launch's first seconds, before any heartbeat has landed, are not an outage.
- **The 5 s rule.** A run of ticks with no member reconnected is a *blip* if it is shorter than 5 s. The *episode* is
  the first run of 5 s or more, from its first tick to the first tick a member is reconnected again.
- **A later cut** is any further run of 5 s or more. One later cut in one seed fails the gate.
- **A censored run** is one whose episode has not ended when the run does. Its time is unknown, and at least the time
  observed.

**Why the station's reading starts about 5 s late.** The gate uses the station's own reading, as the spec defines the
measure. The station counts a drone heard for 5 s after its last heartbeat, so an episode begins about 5 s after the
team's last two-way link has gone, and ends on the tick a heartbeat arrives. The team is out of contact about 5 s
longer than each figure says. No committed command reports the true outage (`e0aebb2`).

**Order statistics and censored runs.** Sort the n per-seed times; X(k) is the k-th smallest. A censored run sorts
last, as a time larger than any observed. The median is X(50) of 100 and the p90 is X(90), and each is defined only
while its rank falls among the runs that did reconnect
([`statistics`](../../crates/skein-cli/src/reconnect.rs#L38);
`the_statistics_rank_the_censored_runs_last_and_the_baselines_bounds_are_x60_and_x96`). Dropping the censored runs
would remove the slowest seeds and make the figures better than the system.

**Why the bounds are X(60) and X(96).** A gate needs a bound that the true quantile is unlikely to exceed, with no
assumption about the shape of the distribution. For independent samples, X(k) is at or above the true q-quantile
exactly when fewer than k samples fall below it, so `P(X(k) ≥ q-quantile) = P(Binomial(n, q) ≤ k − 1)`. For n = 100
that is 97.2 % for the median at k = 60 and 97.6 % for the p90 at k = 96; for the intent gate's 34 seeds it is
1 − 0.9³⁴ = 97.2 % at k = 34. Spec §13 gives the rule, "about 97 %" and the last figure; the first two are the formula
evaluated. The first baseline's X(60) and X(96), rounded up to a whole second, become the bounds, and a later run
passes when its own X(50) and X(90) are at or under them. X(96) exists only if at most 4 of 100 runs are censored,
which is the gate's census rule ([`verdict`](../../crates/skein-cli/src/reconnect.rs#L384)). On Stranded's baseline
X(60) is 19.2 s and X(96) is 25.4 s (the sorted `reconnect_s` of `check-reconnect.json`), so the bounds are 20 s and
26 s. The 97 % is the coverage of the bound, not a pass rate: on fresh seeds an unchanged system would fail about 5 to
8 % of the time, and on the same seeds unchanged code passes every time (spec §13).

**Paired arms.** An arm is the same scenario and seeds with one section switched, so the vehicles drive the same
routes in both. M2c runs `--helpers none` and `--altitudes default`. D13's third arm, with relay tasks, is not built.

| What | Value | Source |
|---|---|---|
| Stranded, climb: heard again; cut off again for 5 s or more | 100 of 100 seeds; 0 | `check-reconnect.json` |
| Time to be heard again: least, median, p90, most | 7.9, 18.7, 23.1, 30.9 s (gated at 20 and 26 s) | the same |
| Stranded, no help: heard again | 0 of 100, all censored | `check-reconnect-none.json` |
| Custody of the three vehicles, climb against no help | 0.942 against 0.018 | the two files, `custody_mean` |
| Custody, seeds 1 to 20, paired | 0.946 against 0.020; higher in all 20; mean difference 0.9260 (SE 0.0024) | `arms.json` |
| Drones that climb in a run | 1 in 90 seeds, 2 in 10; 110 climbs, 0 descents | `check-reconnect.json` |
| The order, made 28 s into the run, reaches every drone | climb: 100 seeds; no help: 48 | `arms.json` |
| Order on every drone after the heal (34 seeds) | median 3.6 s, most 7.6 s | `check-reconnect.json` |
| Cut Off: order on every cut-off drone; coverage agreed | 0.1 s on 34 of 34; 38 to 47 s | `check-intent.json` |
| Default altitudes, climb: heard again; cut off again; custody | 100, median 13.8 s; 40 seeds, 51 times; 0.941 | `check-reconnect-default-altitudes.json` |
| Default altitudes, no help: the same three | 98, median 91.9 s; 98 seeds, 240 times; 0.292 | `check-reconnect-default-altitudes-none.json` |
| WASM tick, Valley Watch (contested), best of 5 | 2.808 ms against 3.0 ms, on a machine 25 to 35 % busy | `measurements.md` |
| The same beside M2b's engine, run together | 2.721 against 2.518 ms; 6 to 8 % more over two scenarios | `measurements.md` |
| Native tick at 200 and 500 drones, M2c against M2b's engine | 21.3 against 22.0 ms; 220 against 231 ms | `bench.json` |

**What the 100 seeds do not exercise.** `check-reconnect` reports this itself, as `exercised`: 110 climbs, 0 descents,
0 one-way climbs, 0 relay lapses, and a relay holding a slot for 11.8 drone-seconds in two seeds. So the gate shows the
climb, the hover and a station that releases nobody. The release, the lapse and the slot's handover rest on the unit
tests and on engine tests of a two-drone cut (`stranded-design.md`, "What the 100 seeds exercise"). The commands behind
these figures are in the release note's "Try it", `stranded-design.md`'s list of commands and `measurements.md`.

## 10. Five failures, and what each one teaches

**1. The climber followed its vehicle out of reach.** The spec's first text had a climbed drone carry on with its
task. On the adopted site the team's last link was lost 25 times in 100 seeds after its first heal. In 23 of them the
one climbed drone held a custody slot, and in 22 it had followed its vehicle 1.1 to 1.8 km from where its link came up.
The next drone climbs only when the rule allows a second climber, 30 s on, so 15 of the cuts lasted 54 to 60 s
(`817bb8c`). The small fix, "a climbed searcher holds its position", would have missed 23 of the 25: those drones were
custodians, and a custodian follows its vehicle by design (M2a's keep-station). Nor would it hold a searcher for
long, because a climbed searcher can still win a slot. The rule had to name the role and put it ahead of custody: the
relay takes no slot and gives up one it holds. After it, no last link was lost in 100 seeds, and custody rose from
0.9358 to 0.9429 (`817bb8c`). The lesson: fix the cause the data shows, not the case that is easiest to state.

**2. "Released until back down" had an end a drone need never reach.** The first release rule dropped a helper the
tick its flag cleared, 150 m up and still linked. The next turn read it as an ordinary node, released the last climber
against it, and both came down: 20 of 100 seeds on a draft, every one this pair (`11ac26c`). The fix kept it a helper
"until within 10 m of its pre-climb altitude". But a released custodian keeps the height it has, and its task may fly
it higher than it searched. In Far Valleys with the climb on, 47 of 61 released drones were still "on their way down"
when their run ended, and in that state what hung on them was unprotected (`8a9f5d3`). The end became a reading of
vertical speed. Then the time bound behind it turned out to make the same assumption, by counting only the height
climbed: in a review's test a custodian released into a search at 150 m was called down at 260 m, still sinking
(`d93a41a`). The lesson: a state that ends "when the world returns to X" needs a reason why the world must return to X.

**3. A new saved field could be dropped from the snapshot with every test passing.** The digest is the hash of the
saved state, and a snapshot is that same state. The resume tests restored a snapshot and compared digests tick by tick
with the run that never stopped. A field left out of the serialization is missing from the snapshot and from both
digests, so the comparison sees it only if the lost value changes some other saved state within the ticks compared.
With the relay's `named` tick or the drone's `unheard_since` skipped, every test passed (`0fb2b11`). Every resume test
now first asserts that the restored state equals the saved one in memory, field for field
([`assert_resumes`](../../crates/skein-engine/src/sim/tests.rs#L3291)), and the resumes are taken where each field decides:
between two station heartbeats, in the one-way stretch, inside the relay's lapse. The same gap was found again in the
intent sync's restore test, which pinned two of five fields (`boundary-review.md`, m4; `7a06410`). The lesson: a check
computed from the same bytes as the thing checked cannot see an omission.

**4. "Never cut off again" was true only at 150 m.** At Stranded's altitude no area cell reaches the station, so no
low drone ever links to it, no climber's own link passes, and nobody is released: the claim held because the release
rule never ran. A review removed one setting, the scenario's altitudes. At the fleet's defaults a low drone links to
the station for some seconds as it flies, the checks read that one tick, and the station released every relay on it:
the team was cut off again in 89 of 100 seeds (`4db4227`). The hold was sized before it was built, and the rule for
adopting a size was set first: the least number of turns that halves the defaults' row.

| Seeds of 100 cut off again, without the order | One turn | Three | Six (built) | Twelve |
|---|---|---|---|---|
| Stranded as committed, 150 m | 0 | 0 | 0 | 0 |
| The fleet's default altitudes | 89 | 78 | 31 | 5 |

(`stranded-design.md`, "Off 150 m", which has four rows between these.) Three does not halve 89 and six does. Twelve
would cut more and would keep every climber up 60 s longer after every heal. What remains is stated, not gated: 31
seeds without the order and 40 with it. Not all of those are the release's doing. Off 150 m a passing link also heals
a cut with no help and then ends: in 3 of the 40 no climber came down in the run, and with no help 98 seeds are cut
off again (`check-reconnect-default-altitudes.json` and its `-none` twin). The lesson: ask what a clean result
exercised before believing it, and vary the one setting the scenario depends on.

**5. The parity suite never reached a release.** Parity compares native and WebAssembly digests on every tick of every
case and is never loosened. It had 11 cases, only Stranded climbs, and Stranded releases nobody, so the two builds had
never been compared on the release list, the plan, the descent or the levelling-off (`boundary-review.md`, M1). The
twelfth case is Stranded at the default altitudes on seed 91: drone 4 is listed at tick 4,300, starts down at 4,301,
and the WebAssembly run's snapshot and resume at tick 4,500 falls in its descent (`251d39b`). An engine test fails if
a later change moves the run off that. Both of the case's descents end on a level heartbeat, so the time bound is
still not compared between the builds. The lesson: a gate that is never loosened measures only what its cases reach.

## 11. Limits

| Limit | Evidence | What would lift it |
|---|---|---|
| Behind terrain every climber stays up for the run | 0 descents in 110 climbs (`check-reconnect.json`) | A far end that reaches the station through a helper that stays; the spec excludes it (§7.3) |
| A second climber hovers as a second relay | 10 seeds of 100 fly two (`stranded-design.md`) | A rule to shed one; not built |
| Off 150 m the station still releases on links that pass | 40 of 100 seeds cut off again (§10) | A floor, "the last climber of a group is not released"; not built (spec §7.3) |
| The relay hovers, so search is thinner | A cell last seen 3.8 s ago on average, 2.4 s before the rule (`817bb8c`) | Relay points chosen by a planner; not built |
| The hold delays every release | First release 59 s after Far Valleys' mast and 60 s after Cut Off's heal; 9 and 10 s with one turn (`stranded-design.md`) | Nothing planned |
| One heard drone with an unpredicted link holds every helper up | Spec §7.3's limits | Nothing planned; it errs toward keeping climbers up |
| Twelve of the area's cells are not healed at 400 m | `coverage-stranded.json`; no relay held over one in 100 seeds (`stranded-design.md`) | A planner; not built |
| No capacity limit | Slices doubled coverage traffic (`c28f05c`) | Spec §4.4's airtime budget; not built |
| No test that the release rules never oscillate | Spec §7.3: "It does not exist yet" | The property test, due with relay tasks |
| A heard drone's card is the drone's own record, its reasons included | M2 D12; `web/src/guide/aboutText.ts` states it | Reasons sent over the radio; not built |

## 12. Questions to be able to answer

Answer aloud first, then read on.

**1. What stops two drones climbing at once?** A shared ordering, not a negotiation. Each drone ranks itself and the
teammates it heard in the last 5 s by (holds a slot, value, id) and climbs only if nobody unclimbed ranks below it, and
only while fewer teammates report `climbed` than the rule allows. Drones that hold the same heartbeats agree on who is
lowest. It is not a guarantee: a heartbeat is up to a second old, and each drone has its own count of time without the
station. At the default altitudes, seed 1, drones 1 and 3 climbed 0.7 s apart
(`check-reconnect-default-altitudes.json`); the file does not say why. The cap, half the drones a drone hears, bounds
it, and nothing sheds a second relay.

**2. Why the lowest-valued drone and not the best-placed?** The lowest-valued drone gives up the least work, and
custodians rank last, so custody is kept. Place matters less than height: 180 of the area's 192 cells reach the
station at 400 m (`coverage-stranded.json`), and the first climber is credited with the heal in 96 of 100 seeds
(`stranded-design.md`). Choosing a place needs a planner over the terrain, which is the spec's relay tasks (§7.2) and
is not built. The twelve cells where a climb does not help are a limit.

**3. A drone hears the station perfectly. Why would it climb?** Because the station may not hear it. The station
transmits 6 dB more, so between 124 and 130 dB of path loss the link works one way only. The drone reads the station's
heartbeat, which lists the transmitters the station hears. Ten seconds after those lists stop naming it or any
teammate it hears, it counts itself without the station. Before the rule a team in that band did not climb for more
than 200 s (`7269292`). Stranded's gate never reaches the rule; the default-altitudes run does, in 9 of 160 climbs.

**4. What if the relay is the only drone that can see a vehicle?** It keeps the slot. Its claim stands at a zero bid,
nobody outbids it, and it watches from where it hovers for as long as the vehicle stays in view. It does not follow,
so the track is lost when the vehicle leaves. How often that happens is not measured: the gate does not report how a
relay's slot ended. On Stranded a relay held a slot in two seeds of 100, for 7.2 and 4.6 s (`stranded-design.md`).

**5. Why is a per-node articulation test not enough for release?** Two parallel helpers are each removable alone and
not together, and a per-node test passes both. The station releases one a turn and tests each candidate without every
helper already released, which includes a drone that has started down and has not levelled off. The unit test with
two parallel helpers releases the first at tick 500 and refuses the second from then on (`tests/release.rs`).

**6. Why not release on the first passing check?** It was built that way, and at the default altitudes the team was
cut off again in 89 of 100 seeds (`4db4227`). A check reads one tick, and a low drone's link that lasts a few seconds
passes it. Six passes in a row at 10 s spacing need the link at six readings across 50 s. That took 89 to 31, and it
keeps every climber up 50 s longer after a heal.

**7. How can the station decide anything about links it cannot measure?** It predicts them with the same public model
the engine uses, fed with what drones reported: positions from heartbeats, levels from radio reports, the public
terrain. It trusts a link only if the two ends also list each other. It is wrong when a report is stale or a level is
noisy, and the rules are arranged so that the error keeps a climber up. It cannot see the future: a link that holds
for the six turns and then goes still brings a climber down (spec §7.3's limits).

**8. Why X(60) and X(96), and what happens to runs that never reconnect?** They are distribution-free upper bounds on
the median and the p90 with about 97 % coverage, from one sample per seed. A later run's X(50) and X(90) must be at or
under them. A run that never reconnects sorts last and is never dropped. With more than 4 of 100 censored the p90's
bound does not exist and the gate fails. The no-help arm is the extreme case: 100 censored and no statistic at all.
The times themselves are the station's readings, about 5 s shorter than the true outage (§9).

**9. Why count the backoff on bursts heard and not per holder?** A per-holder allowance is spent once by every phase
slot in turn, so it does not bound what a deaf drone draws. Bursts are heard by every holder, so all holders hold the
same count and stop together: six bursts in the first 460 s, where unlimited re-sends would be one every 5 s
(`tests/antientropy.rs`). The station's 10 s re-broadcast is outside the count and is the floor.

**10. What does the climb cost in search and custody?** Search: one drone of six hovers, two in 10 seeds of 100. The
mean age of a cell rose from 2.4 to 3.8 s when the climber began to hover (`817bb8c`). Custody: on Stranded there is
no arm in which the team is heard without a climb, 0.942 against 0.018. In Far Valleys with the climb switched on,
custody is 0.4870 against 0.4875 with no help, over 20 seeds (`stranded-design.md`). Engine time: 6 to 8 % a tick for
all of M2c (`measurements.md`).

**11. What breaks at 200 drones?** The engine is already over its 3 ms budget there, at 21.3 ms a tick, but M2c adds
nothing to that: 0.97 of M2b's engine (`bench.json`). That probe has no climb. What the release would cost with many
climbers held up is not measured: a turn searches the station-known graph once per candidate, every candidate is
checked on every turn, and a helper that never passes is tried for the rest of the run (spec §7.3's limits). On the
three scenarios timed, grouping and release turns cost at most 0.080 ms over other ticks, and none puts the release
checks to work (`measurements.md`).

**12. How do you know the decision code is not cheating?** By construction and by review. `skein-autonomy` depends
only on `skein-model`, checked in CI (`tools/check_boundary.py`). The boundary review traced every field of both views
to the line that fills it and every new message field to its writer, and found no decision that reads truth
(`boundary-review.md`). "The station names a drone" reaches a drone only inside a station heartbeat in its own inbox.
The gates' runners do read truth, to credit a heal, and they live in `skein-cli`, which no decision can call.

**13. "No seed is cut off again." How far does that hold?** At Stranded's 150 m, where the station releases nobody.
At the default altitudes 40 of 100 seeds are cut off again with the order and 31 without. The climb is still the
better arm there: heard again in 13.8 s at the median against 91.9 s, cut off again in 40 seeds against 98, custody
0.941 against 0.292. The gate is not run there.

**14. What would you build next?** The console's part came first, and is built: a mark for a climbed drone, the relay
named from the station's own reading, and the order's receipt (release note, "On the console"). Then, in the engine: the floor "the last climber of a
group stays", which the 40 seeds point at; relay tasks planned by the station, so that a relay is placed and a second
one can be shed; the airtime budget, since slices and re-sends cost no capacity today; and the comparison against a
central controller. None of those four is built.

## Since this note

Since v0.3.2 a drone reads a teammate's claim by position, so every run is another run, and the files this note cites
were made again on that code ([design note](../specs/2026-11-24-identity-under-scarcity.md)).

| The note says | Where | The file says now | File | Last held at |
|---|---|---|---|---|
| Heard again 18.7 s into the outage at the median, 23.1 s at the p90, 30.9 s at the most | §1; §9's table | 19.1 s, 23.3 s and 28.9 s. The least is 7.9 s, as it was | `check-reconnect.json`: `median_s`, `p90_s`, the largest `reconnect_s` | `325a67b` |
| The order on every drone 3.6 s after the heal at the median and 7.6 s at the most, over the 34 seeds in which it was made inside the outage | §3; §9's table | 4.0 s and 6.6 s, over 31 seeds | `check-reconnect.json`: `order_after_heal_median_s`, `order_after_heal_max_s`, `orders_in_episode` | `325a67b` |
| Cut Off's two sides agree on every cell 38 to 47 s after the heal | §4; §9's table | 35 to 47 s. The median is 46 s, as it was | `check-intent.json`, `coverage_agreed_s` | `585243d` |
| Every climber is named 2.9 to 29.1 s after it climbs | §6 | 2.9 to 27.1 s | `check-reconnect.json`: each climb's `named_s` less its `climbed_s` | `325a67b` |
| Seed 1: drone 3 climbs at 29.0 s; the station hears a drone again at 37.8 s, after 12.9 s; its heartbeat names drone 3 at 38.1 s; every drone holds the order at 40.1 s, 2.3 s after the heal | §8's table | 32.7 s; 43.8 s, after 18.9 s; 44.1 s; 50.1 s, 6.3 s after the heal. The rows at 0.5 s, 24.9 s and 28.0 s stand | `check-reconnect.json`, seed 1 | `325a67b` |
| The intent gate's bound is "the first baseline's X(34) rounded up", read from `check-intent.json` | §9, `check-intent` | The bound is 1 s, as it was. The file is no longer the first baseline: it is the gate's own run on the later code, and its `baseline` is false. The first baseline is the file as `585243d` holds it | `check-intent.json`: `bound_s`, `baseline` | `585243d` |
| "On Stranded's baseline X(60) is 19.2 s and X(96) is 25.4 s", the sorted `reconnect_s` of `check-reconnect.json` | §9, "Why the bounds are X(60) and X(96)" | The bounds are 20 s and 26 s, as they were. The file is no longer the first baseline: it is the gate's own run on the later code, its `baseline` is false, and its sorted `reconnect_s` give 19.8 s and 25.5 s. The first baseline is the file as `325a67b` holds it | `check-reconnect.json`: `bounds`, `baseline`, `reconnect_s` | `325a67b` |
| Custody of the three vehicles, climb against no help: 0.942 against 0.018 | §9's table; §12, question 10 | 0.945 against 0.019 | `check-reconnect.json` and `check-reconnect-none.json`, `custody_mean` | `325a67b` |
| Custody over seeds 1 to 20, paired: 0.946 against 0.020, mean difference 0.9260 (SE 0.0024) | §9's table | 0.947 against 0.022, higher with the climb in all 20, mean difference 0.9252 (SE 0.0021) | `arms.json`, `stranded_20_seeds` | `63bf715` |
| A relay holds a slot for 11.8 drone-seconds in two seeds, 7.2 s and 4.6 s | §9, "What the 100 seeds do not exercise"; §12, question 4 | In no seed: `relay_slot_ticks` is 0. The other four counts stand: 110 climbs, no descent, no one-way climb, no lapse | `check-reconnect.json`, `exercised` | `325a67b` |
| Default altitudes, climb: heard again in 13.8 s at the median; cut off again in 40 of 100 seeds, 51 times; custody 0.941 | §9's table; §10, the fourth failure; §11; §12, questions 13 and 14 | 13.9 s; 39 seeds, 46 times; 0.946. This is the arm with the order. The 31 seeds without the order (§10, §12) are M2c's reading, and no committed file holds that arm | `check-reconnect-default-altitudes.json`: `median_s`, `later_cut_seeds`, the seeds' `later_cuts`, `custody_mean` | `bce6d1d` |
| In 3 of the 40 seeds no climber came down in the run | §10, the fourth failure | In none of the 39: a climber came down in every seed that is cut off again | The same file: each seed's `later_cuts` and its climbs' `down_s`. `arms.json` gives the count as `later_cut_seeds_with_no_descent` | `bce6d1d` |
| Default altitudes, no help: heard again in 98 seeds, 91.9 s at the median; cut off again in 98 seeds, 240 times; custody 0.292 | §9's table; §10, the fourth failure; §12, question 13 | 96 seeds, 128.8 s; 96 seeds, 234 times; 0.282 | `check-reconnect-default-altitudes-none.json`: `censored`, `median_s`, `later_cut_seeds`, the seeds' `later_cuts`, `custody_mean` | `63bf715` |
| At the default altitudes, seed 1, drones 1 and 3 climbed 0.7 s apart | §12, question 1 | That moment was that run's. In seed 1 one drone climbs now, drone 1 at 83.0 s. Other seeds still show two climbs under a second apart: in seed 19 drones 4 and 5 climb 0.5 s apart | `check-reconnect-default-altitudes.json`, the seeds' `climbs` | `bce6d1d` |
| The default-altitudes run reaches the one-way rule in 9 of 160 climbs | §12, question 3 | 5 of 154 | The same file, `exercised`: `one_way_climbs`, `climbs` | `bce6d1d` |
