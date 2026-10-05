# M1.5 C2 Frame — study note

A study note explains one milestone's mechanisms well enough to defend them in a technical
interview: the idea, the key equations, the tuning, the measured results, and where each piece
breaks. M1.5 has one study note, written as its slices close. **This version holds M1.5c's
sections**, branch `m1-5c-alerts`; code paths name that branch's files. M1.5d adds its own sections
(the imagery, the grid, the frame's budgets, and the carried M1.5a and M1.5b mechanisms such as the
footprint's marching squares and Chaikin smoothing) and closes the note (build notes §9). The
[M1.5c release note](../releases/m1-5c.md) lists the evidence, the
[M1.5 design](../specs/2026-09-29-m1-5-c2-frame-design.md) gives the design, and its
[build notes](../specs/2026-09-29-m1-5-c2-frame-build-notes.md) §3 the alert rules.

**How to use it.** Read a section, open its code, run its test, then answer the questions in §9
aloud before expanding the answers. If you can't explain a number in §7, reread the section that
produced it.

1. [The idea](#1-the-idea)
2. [2525D frames and SIDCs](#2-2525d-frames-and-sidcs)
3. [Age at constant hue](#3-age-at-constant-hue)
4. [Alerts as a pure function of the log](#4-alerts-as-a-pure-function-of-the-log)
5. [ISA-18.2's rates](#5-isa-182s-rates)
6. [Dead reckoning](#6-dead-reckoning)
7. [Measured results](#7-measured-results)
8. [Limits](#8-limits)
9. [Questions to be able to answer](#9-questions-to-be-able-to-answer)
10. [Try it](#10-try-it)
11. [Further reading](#11-further-reading)

---

## 1. The idea

"Walk me through what M1.5c added":

> M1.5c makes the operator's picture speak the conventions a professional C2 speaks, and gives it a
> channel for what needs attention. Every symbol is drawn to a MIL-STD-2525D frame and carries the
> 20-digit code (SIDC) that names it; a test reads the frame back out of the geometry and checks it
> against the code. A track's age shows in two levels at one hue, never in a color ramp. Alerts are a
> queue, computed as a pure function of the engine's event log at the tick on screen: custody short,
> a track stale, a track lost, a likely duplicate. They follow ISA-18.2, the alarm-management
> standard: a 10 s on-delay before an entry opens, acknowledgment states, a reopen counter, and a
> measured rate, which on the custody worlds stays inside its lines. Orders, Layers and the timeline's
> lanes give the operator the rest of a C2's furniture. None of it changes the simulation: the new
> engine events sit outside the state and the digest, and the native and WASM digests are as they
> were.

Three rules shape everything below:
- **Presentation never moves state.** The transition events (`CustodyShort`, `CustodyMet`,
  `TrackStale`, `TrackFresh`, and a drop's last measurement and neighbor) compare this tick with the
  last one and are recomputed after a restore, so a restored run tells the same story as a straight
  one (`display_events_regenerate_identically_after_a_restore`, `crates/skein-engine/src/sim.rs`).
- **One source per rule.** The stale predicate and the custody rule are written once
  (`web/src/scene/trackState.ts`); the map, the labels, the lists, the card and the queue all read
  them, so they change on the same tick. A moved-threshold test and a source scan hold every reader
  to it (`trackState.readers.test.ts`).
- **The queue is the operator's in every lens.** No lens hides an alarm; under View as the queue
  names tracks by the drone's own identity, never by station number.

## 2. 2525D frames and SIDCs

MIL-STD-2525D is the joint standard for military symbols. A symbol's **frame** shape gives its
affiliation and domain; fill, modifiers and amplifiers carry the rest. Skein draws three families,
each in a 48 px cell (`BOX_PX`, `web/src/scene/symbolGeometry.ts`):

| Entity | Frame (2525D Table I) | Held state |
|---|---|---|
| A drone | Friend air: an arch 14 × 17 px, open at its base | Filled at 0.35 while it holds custody or hands over; hollow searching; a center dot idle |
| An operator track | Unknown ground: a quatrefoil 18 px across, lobe centers ±4.6, notches 2.8 px deep | Filled at 0.35 while a drone holds it |
| The ground station | Friend installation: a 16 × 10 rectangle with a 4 × 3 px block on top | — |

**The SIDC's digit fields.** 2525D Appendix A identifies a symbol by 20 digits. Skein's three codes
(`SIDC` in `symbolGeometry.ts`):

```
            version  context  identity  symbol set  status  HQ/TF/dummy  amplifier  entity   mod 1  mod 2
drone       10       2        3         01          0       0            00         110400   00     00
track       10       2        1         15          0       0            00         000000   00     00
station     10       2        3         20          0       0            00         000000   00     00
```

- **Context 2, simulation.** Everything on screen comes from a simulation. 2525D's device for that is
  the "S" amplifier beside each frame; Skein leaves it off each symbol (OD23) and marks the whole
  display instead: the classification banner reads `UNCLASSIFIED // EXERCISE — SIMULATED DATA`
  (OD10; banners are MIL-STD-1472H §5.16.6.3's device), and the Layers panel's glossary says the S is
  left off.
- **Identity 3 for ours, 1 for theirs.** The drones and the station are friend; a track is
  **unknown**. Skein never claims an affiliation the sensors cannot give, and it never draws a
  hostile, suspect, joker or faker frame (the project's content boundary).
- **Entity `000000` for a track.** The sensors classify nothing, so the code names no vehicle class:
  "land equipment, entity unspecified". A drone's entity, `110400`, is a military vertical-takeoff
  UAV, which is what the fleet is.
- **Status 0, present.** 2525D draws a present entity with a solid frame and a planned or anticipated
  one dashed (§5.3.6.12.2). A stale track is still present, only old, so its frame stays solid: **age
  is never a dash**. Dashed outlines in Skein mean pending (an operator input not yet applied), as
  2525D means it.

**Frame matches code.** `symbolGeometry.test.ts` reads each frame's family from its geometry, not
its name (`familyOf`), and checks it against the SIDC's identity and symbol set ("every symbol with a
SIDC draws the frame its identity and symbol set name"). A wrong frame of the right size fails: a
square read as unknown, an open box read as the arch. The same file checks every cell for the content
boundary: no diamond, no X or slash, no two strokes that cross, no shape whose points all lie on one
line ("the content boundary over every cell").

**Amplifiers in use.** Label line 1 is field T, the unique designation (`T039`, the station's number;
M1.5b). Line 2 carries the state in upper case, as 2525D writes map amplifiers (`STALE 0:12`,
`1 OF 2`, `HANDOVER · 250 M AGL`); the strip's Zulu date-time group (`301405Z SEP 26`) is field W's
form. A label stands off its symbol on a leader line (2525D §5.3.11), which is how the label solver
keeps labels from overlapping. The area of uncertainty (the 2σ ellipse), the speed leader (10 s) and
the pairing line (custody) are 2525D's devices too, and the Layers panel names each.

**Badges.** 10 px badges sit at the frame's top corners (`BADGE_NW`, `BADGE_NE`): north-west for the
role (handover today; a relay in M2e), north-east for comms (no contact in M2a, degraded in M2b).
`slotMaps.ts` reserves every slot and `slotMaps.test.ts` checks that each live condition changes its
sprite inside its slot and nowhere else.

## 3. Age at constant hue

A track is **stale** once 10 s have passed since its last measurement (`FRESH_S`). The engine counts
age in whole ticks and the frame carries it as f32 seconds, so the predicate allows half a tick:

```
isStale(age) = age ≥ FRESH_S − HALF_TICK_S = 10 − 0.05 s        (trackState.ts)
```

A stale track keeps its hue and loses luminance. The stale ink is the fresh yellow scaled in **linear
light**, not in sRGB:

```
c_lin = ((c/255 + 0.055) / 1.055)^2.4            each channel of #e8c547 decoded
s_lin = 0.48 · c_lin                             the same chromaticity at 48 % luminance
s     = 255 · (1.055 · s_lin^(1/2.4) − 0.055)    encoded again: #a78d31

Y = 0.2126 R + 0.7152 G + 0.0722 B (linear)      Y_fresh 0.5754, Y_stale 0.2749: 2.09 : 1 apart
```

Scaling sRGB values directly would shift the hue and change luminance by a different factor per
channel; scaling linear values keeps the chromaticity, so the two inks read as "the same thing,
older". On lit terrain (`#38424d`) the fresh yellow stands at 6.09:1 and the stale ink at 3.16:1, so a
stale symbol still passes the 3:1 non-text rule at its boundary.

**Why two levels and not a ramp.** MIL-STD-1472H allows brightness coding with at most two levels,
at least 2:1 apart (§5.17.26.2); the two inks are 2.09:1 apart in luminance. A ramp of many steps on a
16 px symbol cannot be read as a value, and a hue ramp (yellow to amber) would collide with the
attention color, which means "needs the operator". So age has two states, the change happens on one
tick, and the precise age is in words where it matters: `STALE 0:12` on the label, `measured 12.5 s
ago` on the card. The mark that something needs attention is a separate channel: a triangle in the
attention ink above the frame (`needsMark`).

**One threshold, every reader.** `isStale` is the only place the threshold lives. `trackState.readers.test.ts`
moves it and checks that the symbol cell, the label, its key, the ink, the list row and the card all
move with it, and a source scan rejects a second comparison anywhere else. The review that found the
interpolated age flipping mid-interval (the map fresh while the card said stale) is why the frame's
age now steps with the newer frame.

## 4. Alerts as a pure function of the log

**Two layers** (`web/src/ui/alerts.ts`). `alertLog(events, hz)` turns the event log into
**episodes**, one per condition of one entity, growing as the log grows. `alertsAt(input)` reads the
episodes at one tick: which entries are open, their states, their words and the count.

```
alertsAt({ log, tick: landed, duration, acks, place, own })  →  { active, earlier, count, worst }
```

Nothing else is an input. The frame on screen, a seek's preview, the wall clock: none of them. That
is the whole design.

**Episodes and the on-delay.** A custody condition (unheld, or short of its slots) or a staleness
begins an episode at its event. The entry opens only if the condition still holds `ON_DELAY_S` = 10 s
later, ISA-18.2's on-delay (`arise`, one function for both causes):

```
onset  = start + 10 s
void   ⇔ the condition ends at or before onset          (never an entry; nothing to reopen)
reopen ⇔ the condition returns within REOPEN_S = 30 s of the entry's clearing (inclusive)
           → the same entry, counted again (×2), unacknowledged, with no second on-delay
```

One custody entry runs through short and unheld (a fall from short to unheld re-annunciates it). A
lost track (a drop with no neighbor) opens an Alert at once and holds until acknowledged. A likely
duplicate (a drop beside another track within 100 m at the last measurement) is Info, a log line,
never counted. A cleared or ended entry stays under Active for 60 s (`KEEP_S`), then moves to
Earlier.

**ISA-18.2's states.** An entry is unacknowledged and counted, acknowledged (kept while the
condition holds, not counted), cleared (returned to normal), or ended (its track's number ended).
An **annunciation** is an entry's onset, a reopen, or a fall to unheld (`annunciations(ep)`). An
acknowledgment names one annunciation, `key@annunciated` (`stale:6:1918@2135`, the reopened
staleness of Valley Watch (M0) seed 12), so a reopened entry is unacknowledged again, as ISA-18.2
asks. Acknowledgments live in view state and survive seeks;
a branch that discards the log after tick *b* drops every acknowledgment annunciated after *b*,
since a new future can reproduce the same key for a different event.

**Restore-invariance.** Two halves make a seek, a branch or a restore raise nothing new:
- in the engine, each transition event compares this tick with the previous one, and the "before"
  state is rebuilt from the restored state, so the events in (S, T] are byte-for-byte those of a
  straight run (the Rust test above, extended to the new kinds);
- in the web app, the queue is computed from the log at the landed tick, so the same log and tick
  give the same queue whichever way the view got there.

**Why previews fire nothing.** A seek shows a nearby snapshot at once (the preview) and then lands on
the exact tick. If the queue read the preview, entries would flicker in and out while a seek
settled. So the queue reads the **landed** tick only, the bell and the panel sample it, and the red
toast fires only when playback, running forward, crosses a lost entry's onset in a stepped, landed
frame (`watchAlertToasts`). A landing that raises the count is not news: no pulse, no announcement.

**The lens rule** (design §5; F37). The Alerts panel, the bell and the rail's badge are the operator's
queue in every lens: no lens hides an entry, the count or the red toast, because ISA-18.2 wants
alarms annunciated whatever the operator is looking at. Under View as, the lens that shows one
drone's own knowledge, the queue names tracks by the identity the drone's events carry
(`D12·#3`), never by station number, and a likely duplicate's second track by no name at all; the
map draws no lost square there (its marks follow the lens the frame was filled for); and Go to
returns to the operator picture first. `alerts.test.ts`, `viewLens.test.ts` and the alerts smoke
test's View-as pass pin each.

## 5. ISA-18.2's rates

ISA-18.2 (ANSI/ISA-18.2, *Management of Alarm Systems for the Process Industries*) gives two lines
for annunciated alarms per operator: about **2 per 10 minutes** on average is the maximum manageable,
and more than **10 in any 10 minutes** is a flood. Skein counts Attention and Alert annunciations
(Info is a log):

```
per10Min(run)   = n · 600 · hz / ticks
busiest10Min    = max over t of #annunciations in [t, t + 6,000 ticks)
```

`web/src/alertCount.test.ts`, under `ALERTS=1`, steps the Node WASM build over seeds 1–20 of every
committed world at full length, reads each run's log through `alertLog` and `annunciations`, and
writes `docs/perf/m1-5/c-alerts.json`. The lines **gate the custody worlds**, whose fleets take
custody as tasked: each world's mean ≤ 2, and no run's window past 10. On every tick it also checks
that the transition events agree with the frame's layers: 0 disagreements over 160 runs.

| World (seeds 1–20) | Annunciated | Per 10 min | Busiest window | Gate |
|---|---|---|---|---|
| Valley Watch | 17 | 0.425 | 4 | pass |
| Valley Watch (radio) | 23 | 0.575 | 6 | pass |
| Cut Off | 38 | 1.583 | 5 | pass |
| Ridge Handoff | 0 | 0 | 0 | pass |
| Crossing | 0 | 0 | 0 | pass |

**The on-delay earned its place by measurement.** The first run, with staleness alarming at once,
put three custody worlds past both lines: Valley Watch 2.375 per 10 minutes with a window of 11,
Valley Watch (radio) 2.525 with 14, Cut Off 4.417 with 11. Stale spells are short, so most "alarms"
were gone before an operator could act. Giving staleness custody's 10 s on-delay, which voids a spell
over inside it, brought every custody world inside both lines (Valley Watch from 2.375 to 0.425), and
only staleness moved. The map still shows a stale track at once (its ink, triangle, `STALE 0:12` and
dotted tail); only the alarm waits, as custody's `1 OF 2` shows before its entry opens.

**The patrol worlds are reported, not gated.** A patrol fleet takes no custody, yet the engine asks
custody of every track it confirms, so each track opens an Unheld entry 10 s after its confirmation:
Valley Watch (M0) 13.375 per 10 minutes with a window of 28, Test Ridges 8.6 with 15, Straight Road
2.25 with 10. The first two flood, past both lines; Straight Road exceeds the mean line only, its
busiest window at the flood line but not over it. The fix, custody demand from tasking, is M3's.

**The T+05:10 queue.** At T+05:10 of Valley Watch seed 1, the five-second test's scene, with nothing
acknowledged, the queue holds nothing: `counted 0`, `active []` (`queueAt0510`). The bell reads
"Alerts: nothing flagged", and the honest answer to "which one is in trouble" is "none: all held"
(OD26). That was measured, not assumed: before the staleness on-delay, the same scene listed T010's
staleness as cleared under Active.

## 6. Dead reckoning

A track coasts between measurements: its filter predicts where the vehicle should be. The symbol sits
at that **estimate**; the last **measurement** may be tens of meters behind it. A display that draws
only the estimate hides the gap and makes a guess look like a sighting.

Skein draws the gap. A stale track's trail since its last measurement is **dotted** (2525D's
dead-reckoning trailer, `DR_STYLE` in `web/src/scene/Trails.tsx`): dots as long as the line is wide,
1.5 px, 3 px apart, so it reads as dotted and never as the dashed line that means "planned". The last
measurement's tick comes from the frame's age:

```
t_m = tick − round(age · hz)            (the frame's age is (now − t_m) · Δt, frame.rs)
```

Each run of joined segments is measured from its **older** end, the first sample after the last
measurement, which stays fixed while the track coasts. Measured from the newer end (the moving
symbol), every distance shifted each frame and the dots crawled, 41.6 px/s at 16×, against spec §9
rule 8 (a review found it; `00d75f9`). Now the dots stay on the ground and only the newest segment
grows. When the track is measured again, the tail is solid; when it is dropped, the tail goes with
it and the lost square marks the last measured position, not where the symbol vanished.

The tail honestly says "this much of the path is a prediction". It inherits the stale ink, faded with
age as the rest of the trail, so at its floor it stands only 1.19:1 against lit terrain: faint at the
default zoom (a known limit, §8).

## 7. Measured results

| Figure | Value | Source |
|---|---|---|
| Custody worlds' alert rate, per 10 min (seeds 1–20) | 0.425 Valley Watch, 0.575 radio, 1.583 Cut Off, 0 Ridge Handoff and Crossing; busiest windows 4, 6, 5, 0, 0 | `docs/perf/m1-5/c-alerts.json` |
| Patrol worlds (reported) | 13.375 / 28, 8.6 / 15, 2.25 / 10 | the same file |
| Events against frames | 0 disagreements on every tick of 160 runs | the same file's `mismatches` |
| The T+05:10 queue | Nothing counted, nothing under Active | `queueAt0510` |
| The stale ink | `#a78d31`, 3.16:1 on lit terrain; fresh 6.09:1; 2.09:1 apart | `readability.test.ts` |
| The dotted tail | Test Ridges seed 1, T001: 10 dotted segments of 240 at the step (tick 1,049), 21 at 1,150, 30 at 1,249; none once dropped at 1,250 | `sceneStats.drSegments`, [measurements](../perf/m1-5/c-measurements.md) |
| The trail colors | 256 tracks at 256 ages: 0.149–0.165 ms a build, no cache evictions (0.267–0.271 before two-level age) | `Trails.test.ts`, [measurements](../perf/m1-5/c-measurements.md) |
| A drop's record | Valley Watch seed 8, tick 1,666: T007 dropped beside T005 at 56.68 m, a likely duplicate | `crates/skein-engine/tests/drop_record.rs` |

The release note gives the bundle, the frame budget and the readability figures.

## 8. Limits

- **"Likely duplicate" is a station heuristic.** The evaluator's figures are the arbiter; the alert
  count reports how many downgraded drops were real losses (0 of 2 in Valley Watch's 20 seeds).
- **The duplicate rule's fallback** compares a coasted estimate, which can lie hundreds of meters
  from the last measurement, so it rarely matches.
- **The lost square is where the track was last measured,** not where its symbol vanished, 30 s later.
- **Custody conditions inherit M1c's departure 5:** the custody rule reads drone state, not what the
  station heard, until M2a's UI part moves it to heartbeats.
- **Custody flaps.** The median short spell is one tick, so `1 OF 2` flashes on a label at 16× while
  no entry opens; the engine fix is M2d's, and M1.5 adds no display dwell (OD41).
- **A rename then a drop in one step raises no lost entry** (no `TrackDropped`, no last measurement);
  never seen in the surveyed runs; M2d's engine fix.
- **Two patrol worlds flood** (Valley Watch (M0) and Test Ridges; Straight Road exceeds the mean line
  only), as §5 says, until M3's custody from tasking.
- **The dotted tail is faint** (1.19:1 at its floor on lit terrain).

## 9. Questions to be able to answer

Answer aloud first, then expand.

<details><summary><b>1. Read the drone's SIDC, 10230100001104000000, field by field.</b></summary>

Version 10 (2525D); context 2, simulation; standard identity 3, friend; symbol set 01, air; status
0, present; HQ/task force/dummy 0; amplifier 00; entity 110400, military vertical-takeoff UAV;
modifiers 00 and 00. The frame follows from identity and symbol set: friend air is the arch, open at
its base.
</details>

<details><summary><b>2. Why does a track's code say "entity unspecified" when the vehicles are cars and trucks?</b></summary>

Because the sensors never classify them, and the code is a claim. The truth file knows what each
vehicle is; the operator's picture does not, and a symbol must not say more than the picture knows.
Entity `000000` with identity "unknown" is the honest code: land equipment, nothing more.
</details>

<details><summary><b>3. Why is a stale track's frame solid, not dashed?</b></summary>

In 2525D a dashed frame means planned or anticipated, and a solid one present (§5.3.6.12.2). A
stale track is a present entity whose position is old, so it stays solid and shows its age by
luminance and words. Skein uses dashes only for pending operator inputs, which are "planned" in
2525D's own sense.
</details>

<details><summary><b>4. Derive #a78d31, and say why the scaling is in linear light.</b></summary>

Decode #e8c547 to linear light, multiply each channel by 0.48, encode again: #a78d31. Linear scaling
keeps the chromaticity, so the hue does not shift; scaling the encoded values would darken each
channel by a different factor and drift toward brown. The luminances are 0.5754 and 0.2749, 2.09:1
apart, which meets 1472H's two-level brightness rule (at least 2:1), and the stale ink keeps 3.16:1
on lit terrain, above the 3:1 non-text line.
</details>

<details><summary><b>5. Why not a ramp from yellow through amber as a track ages?</b></summary>

A ramp is a brightness or hue code with many levels, and people cannot read a value off it on a
16 px symbol; 1472H allows two brightness levels. Amber also already means "needs the operator", so
an ageing track would look like an alarm. Two levels, one step at 10 s, and the exact age in words.
</details>

<details><summary><b>6. What are the inputs to the alert queue, and why exactly those?</b></summary>

The event log up to the landed tick, that tick, the run's length, the acknowledgments, how to write a
position, and whether the lens is View as. Not the frame, not a preview, not a clock. A pure
function of those gives the same queue after a seek, a branch or a restore as after playing, which is
what makes "a seek raises nothing" true by construction rather than by special cases.
</details>

<details><summary><b>7. Walk through an on-delay, a void spell and a reopen.</b></summary>

A track goes stale at tick 1,000. If it is measured again by tick 1,100 (10 s at 10 Hz), the spell
was void: no entry, and nothing to reopen. If it is still stale at 1,100, the entry opens there,
counted, its words "not measured for 0:20" because they count from the stale event. It clears at
1,300. Stale again at 1,550, within 30 s of clearing: the same entry reopens at once, ×2,
unacknowledged, with no second on-delay. Stale again at 1,700 instead: a new episode with its own
on-delay.
</details>

<details><summary><b>8. Why does an acknowledgment name an annunciation, not an entry?</b></summary>

ISA-18.2 wants a returning alarm to be acknowledged again. If the key were the entry's, acknowledging
its first onset would silence every reopen. With `key@annunciated`, a reopen is a new annunciation
with a new key, so it is unacknowledged. The tick in the key also gives the branch rule something to
compare: a branch at *b* keeps acknowledgments of annunciations at or before *b*.
</details>

<details><summary><b>9. Under View as, why keep the queue at all? It is not the drone's knowledge.</b></summary>

Because alarms belong to the operator, not to the lens. A lens that hid the queue would let an
operator miss a loss by looking through a drone's eyes, which ISA-18.2's "annunciated in every view"
forbids. What View as does change is naming: the station's numbers are station knowledge, so rows
and the toast name tracks by the drone's own identity, and the map draws no lost square from a
View-as frame.
</details>

<details><summary><b>10. The first alert count failed its gate. What did you change, and what didn't you?</b></summary>

Staleness had no on-delay, and stale spells are short (given the on-delay, which voids the spells
over inside 10 s, Valley Watch fell from 2.375 to 0.425 per 10 minutes), so three custody worlds
passed both ISA lines. Staleness took custody's 10 s on-delay and reopen rule, by one function. The
thresholds did not move, no entry was hidden, the map still shows staleness at once, and the rates
were re-measured: every custody world inside both lines, only staleness's share moved. The patrol
worlds stayed reported, not gated, with the reason written down.
</details>

<details><summary><b>11. What does the dotted tail promise, and why measure it from its older end?</b></summary>

It promises that the dotted part of the path is prediction, from the last measurement to the
estimate the symbol sits at. Its dot pattern must stay on the ground as the symbol moves; measured
from the moving end, every distance changed each frame and the dots crawled (41.6 px/s at 16×).
From the older end, which is fixed while the track coasts, only the newest segment grows.
</details>

<details><summary><b>12. How do you know the events and the frames never disagree?</b></summary>

Two checks. In Rust, `transition_events_agree_with_the_frame_layers_on_every_tick` steps runs and
compares each event with the frame's custody and age layers. In the web app, the alert count reads
custody and age from the f32 frame as every view reads them (`holdersOf`, `custodyClass`, `isStale`)
and compares them with the events on every tick of 160 runs: 0 disagreements.
</details>

## 10. Try it

```bash
# The frames, the codes and the content boundary; the slot maps
cd web && npx vitest run src/scene/symbolGeometry.test.ts src/scene/slotMaps.test.ts

# One stale threshold for every reader; the queue's rules
npx vitest run src/scene/trackState.test.ts src/scene/trackState.readers.test.ts src/ui/alerts.test.ts

# The transition events: restore-invariant, and in step with the frames
cargo test -p skein-engine -- display_events transition_events

# The alert count over seeds 1-20 of every world (about 20 minutes), after parity builds the Node package
bash tools/parity/parity.sh && cd web && ALERTS=1 npx vitest run src/alertCount.test.ts --reporter=verbose

# The real logs the queue's tests read are current with the engine
node tools/fixtures/alert-logs.mjs --check
```

## 11. Further reading

- MIL-STD-2525D, *Joint Military Symbology*: Table I (frames), Appendix A (symbol identification
  codes), §5.3.6.12.2 (status: solid present, dashed planned or anticipated), §5.3.11 (labels on
  leader lines).
- MIL-STD-1472H, *Human Engineering*: §5.16.6.3 (the classification banner), §5.17.14.2.7 (a
  glossary of the display's terms and symbols, the Layers panel's), §5.17.26.2 (brightness coding:
  two levels at most), §5.2.2.7 (text contrast of 6:1, the muted token's).
- ANSI/ISA-18.2, *Management of Alarm Systems for the Process Industries*: alarm states and
  acknowledgment, on-delays, chattering and its counters, and the annunciated-rate lines used in §5.
- The [M1.5 design](../specs/2026-09-29-m1-5-c2-frame-design.md) §4.5 (symbols), §4.9 (alerts), §5
  (lenses), §10.2 (as built in M1.5c), and its [build notes](../specs/2026-09-29-m1-5-c2-frame-build-notes.md)
  §3 (the events and the derivation) and §11 (limits).
