# M1.5 C2 Frame — study note

2026-11-25: this note's figures are as read when it was written. A file and a test it cites have
been made again since, on later code, and the table at its end,
[Since this note](#since-this-note), lists what moved.

A study note explains one milestone's mechanisms well enough to explain and defend them: the
idea, the key equations, the tuning, the measured results, and where each piece
breaks. M1.5 has one study note, written as its slices closed; this is the closed note. §2–§6 are
M1.5c's (symbols, age, alerts and their rates, dead reckoning). §7–§13 are M1.5d's: the grid's
projection and Go to, the imagery and the rates, with the mechanisms M1.5a and M1.5b carried to it
(the footprint's outline, label placement, contrast and the fonts). Code paths name `main`'s files.
The release notes list the evidence ([M1.5a](../releases/m1-5a.md), [M1.5b](../releases/m1-5b.md),
[M1.5c](../releases/m1-5c.md), [M1.5d](../releases/m1-5d.md)), the
[M1.5 design](../specs/2026-09-29-m1-5-c2-frame-design.md) gives the design, and its
[build notes](../specs/2026-09-29-m1-5-c2-frame-build-notes.md) give the alert rules (§3), the
coordinates (§5) and the assets (§6).

**How to use it.** Read a section, open its code, run its test, then answer the questions in §16
aloud before expanding the answers. If you can't explain a number in §14, reread the section that
produced it.

1. [The idea](#1-the-idea)
2. [2525D frames and SIDCs](#2-2525d-frames-and-sidcs)
3. [Age at constant hue](#3-age-at-constant-hue)
4. [Alerts as a pure function of the log](#4-alerts-as-a-pure-function-of-the-log)
5. [ISA-18.2's rates](#5-isa-182s-rates)
6. [Dead reckoning](#6-dead-reckoning)
7. [Transverse Mercator and MGRS](#7-transverse-mercator-and-mgrs)
8. [Marching squares and Chaikin](#8-marching-squares-and-chaikin)
9. [Label placement under insets and obstacles](#9-label-placement-under-insets-and-obstacles)
10. [Luminance and contrast](#10-luminance-and-contrast)
11. [Font subsetting and layout shift](#11-font-subsetting-and-layout-shift)
12. [Imagery](#12-imagery)
13. [Rates and the crowded strip](#13-rates-and-the-crowded-strip)
14. [Measured results](#14-measured-results)
15. [Limits](#15-limits)
16. [Questions to be able to answer](#16-questions-to-be-able-to-answer)
17. [Try it](#17-try-it)
18. [Further reading](#18-further-reading)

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
  one (`display_events_regenerate_identically_after_a_restore`, `crates/skein-engine/src/sim/tests.rs`).
- **One source per rule.** The stale predicate and the custody rule are written once
  (`web/src/scene/trackState.ts`); the map, the labels, the lists, the card and the queue all read
  them, so they change on the same tick. A moved-threshold test and a source scan hold every reader
  to it (`trackState.readers.test.ts`).
- **The queue is the operator's in every lens.** No lens hides an alarm; under View as the queue
  names tracks by the drone's own identity, never by station number.

And "walk me through what M1.5d added, and how M1.5 was judged":

> M1.5d puts the map on real ground, then audits the whole frame. A gray 2022 aerial drape can replace
> the hillshade, drawn through a fixed tone into the hillshade's own brightness range, so every symbol
> keeps the contrast it had. An MGRS grid can be laid over the map, and a grid reference typed into a
> search flies there. Text figures change once a second and geometry twice, and the status strip gives
> way in one measured order. Then the four checks M1.5 was built to pass ran against it: a readability
> audit, a five-second test with cold visitors, the cold visitors' routed items, and a design review
> against the traits of a professional C2 console, with the budgets measured on the desktop. Each failure
> became a fix or an owner's ruling. The most visible is the area labels. The first visitor could not
> name where the swarm worked, because at the fit the labels gave way to the symbols round them; the
> second read the swarm into an empty area beside it. Now they stand by their own outlines, busiest
> first, and carry the drones inside, the Areas list's figure on the same frame. Three of the four checks
> pass. The five-second test does not: the third visitor, with every area named and counted, still
> answered from the search groups and skipped an area that custody pairs held. Each of three visitors
> missed a different "where", so it is recorded as not met, and the emphasis it needs belongs to M2's
> coverage layer.

Two more rules shape M1.5d:
- **Display only.** The imagery, the grid and Go to never reach the worker or the engine:
  `tile.json` never names the imagery (`budgets.test.ts`), no file under `crates/` changed, and the
  native and WASM digests are M1.5c's.
- **Measure, then choose.** The JPEG quality, the drape's tone, the grid's ink, the footprint's inks
  and the strip's breakpoints are each set from a measurement written beside it, and each has a test
  that fails if the measurement stops holding.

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

The tail honestly says "this much of the path is a prediction". At M1.5c it inherited the stale
ink faded with age, as the rest of the trail is, so at its floor it stood only 1.19:1 against lit
terrain. Since M1.5d it is drawn at the stale ink's full value, never faded for age, 3.16:1 there,
since it is the one cue for where the track was last measured (design §4.6, Q4); the solid trail
keeps its fade (§15).

## 7. Transverse Mercator and MGRS

**UTM in one paragraph.** The Universal Transverse Mercator grid cuts the earth into 6° zones and
projects each onto a cylinder touching it along the zone's central meridian, scaled by
k₀ = 0.9996 there, with a false easting of 500,000 m so every easting is positive. Valley of Fire is
in zone 11 (central meridian 117° W). `build_tile.py` crops the tile in that zone's EPSG:32611, so
the engine's ENU frame **is the UTM grid less the tile's origin**:

```
easting  = 717,195 + e          northing = 4,029,385 + n          (build notes §5)
```

That one fact carries the grid: each kilometer line is a straight line in the map's frame, so
`scene/grid.ts` draws `e = 1,000k − 717,195` and never projects at draw time. Only the readout's
latitude and longitude need the projection's inverse.

**The inverse, Snyder's series** (USGS Professional Paper 1395, pp. 63–64; `utmToLatLon`,
`web/src/ui/mgrs.ts`). From the northing, the rectifying latitude μ and the footpoint latitude φ₁;
then a series in D, the easting's distance from the central meridian in units of the radius of
curvature:

```
μ  = northing / (k₀ a (1 − e²/4 − 3e⁴/64 − 5e⁶/256))
e₁ = (1 − √(1 − e²)) / (1 + √(1 − e²))
φ₁ = μ + (3e₁/2 − 27e₁³/32) sin 2μ + (21e₁²/16 − 55e₁⁴/32) sin 4μ + (151e₁³/96) sin 6μ + (1097e₁⁴/512) sin 8μ
T₁ = tan²φ₁   C₁ = e′² cos²φ₁   N₁ = a / √(1 − e² sin²φ₁)   R₁ = a (1 − e²) / (1 − e² sin²φ₁)^1.5
D  = (easting − 500,000) / (N₁ k₀)
φ  = φ₁ − (N₁ tan φ₁ / R₁) (D²/2 − (5 + 3T₁ + 10C₁ − 4C₁² − 9e′²) D⁴/24
                              + (61 + 90T₁ + 298C₁ + 45T₁² − 252e′² − 3C₁²) D⁶/720)
λ  = λ₀ + (D − (1 + 2T₁ + C₁) D³/6 + (5 − 2C₁ + 28T₁ − 3C₁² + 8e′² + 24T₁²) D⁵/120) / cos φ₁
```

with WGS 84's a = 6,378,137 m and f = 1/298.257223563 (e² = f(2 − f), e′² = e²/(1 − e²)). No
library: about 60 lines. `mgrs.test.ts` checks it against points `build_tile.py` wrote with
`rasterio.warp.transform` (GDAL) over the whole context ring: within 1e-8 degrees (about 1 mm). The
series itself reaches 1.3e-9; dropping the D⁶ latitude term costs 1.9e-8, so the bound pins every
term.

**MGRS letters** (`mgrs`). A reference is the zone, the latitude band, the 100 km square's two
letters, then the easting's and northing's digits within the square:
- **Band:** 8° bands lettered from C at 80° S, skipping I and O: 36.43° N is S.
- **Column:** the 100 km easting's digit, lettered in three sets by zone; zone 11 is set 2, J to R,
  so 722,310 m (digit 7) is Q.
- **Row:** the 100 km northing's digit, cycling through 20 letters from A at the equator in odd zones
  (from F in even ones): 4,034,500 m (40 mod 20 = 0) is A.
- **Digits:** `floor(v / 10) mod 10,000` for 10 m: the ground station at ENU (5,115, 5,115) reads
  `11S QA 2231 3450`.

**Truncation, never rounding.** A 10 m reference names the 10 m square whose south-west corner its
digits give. The point lies in that square; rounded, `22315` would read `2232`, a square the point is
not in. The digits are an address, not a measurement.

**Go to: the inverse within one square** (`parseGridRef`, `web/src/ui/gridRef.ts`). The whole
exercise area lies in zone 11, band S and square QA (every committed tile with a UTM frame is
checked), so a typed reference needs no projection either: k digits a side name a square of side
10^(5−k) m, its corner at 700,000 + digits·10^(5−k) east (Q's 100 km) and 4,000,000 +
digits·10^(5−k) north (A's here), less the tile's origin. Short forms take the
map's zone and square (`2231 3450`, `2234`). A point square is centered; a square of 1 km or more is
framed. A reference with unequal digit counts, more than five a side, another zone or square, or a
square off the exercise area is refused with why; the camera's pan clamp (OD41 D5) holds its focus to
the tile, so a square on the context ring would fly somewhere else. Nothing is marked on the map.

**Grid convergence.** Grid north and true north differ by about

```
γ ≈ (λ − λ₀) sin φ = 2.48° × sin 36.43° ≈ 1.47°
```

here, so bearings on screen are labeled "grid", as a map sheet would label them.

## 8. Marching squares and Chaikin

**The footprint** is the set of search-grid cells the selected drone's sensor would see, from its
query (M1.5b; M2a swaps the source). The fill draws every cell at 0.08; the outline draws its edge.
`smoothOutline` (`web/src/scene/footprintOutline.ts`) is pure and position-independent: cells and a
grid in, closed ground loops out.

**Marching squares on an indicator.** Sample 1 inside the set and 0 outside at each cell's center,
and take the 0.5 contour. Every crossing lies halfway between an inside center and an outside one,
which is the midpoint of the cell edge they share, so the raw loop's vertices are the midpoints of
the boundary edges:

```
vertex = (c₀ + i + half_e[d], r₀ + j + half_n[d]) · cell_m       the edge from corner (i, j) in direction d
```

Each boundary edge is stored once with the inside on its left, and a table of the edges leaving each
corner lets a loop be followed with no search: linear in the cells' bounding box. Loops run
counter-clockwise round an inside and clockwise round a hole.

**The saddle.** Where two inside cells meet only at a corner, two edges leave it. The loop turns
left, which keeps the cells apart: marching squares' separated saddle. Joining them would draw an
isthmus across ground neither cell covers; the outline claims only what was seen.

**Chaikin's corner cutting.** Each pass replaces each edge P_i P_{i+1} by its points at a quarter and
three quarters:

```
Q_2i = ¾ P_i + ¼ P_i+1        Q_2i+1 = ¼ P_i + ¾ P_i+1        (the last edge wraps to the first)
```

A pass doubles the points and keeps the loop closed and turning its own way. Each new point lies on
an old edge and each cut spans a corner, so the curve stays within a quarter of an edge of the raw
outline. Repeated, it converges to the loop's quadratic B-spline. Two passes (`CHAIKIN_PASSES`)
round a single cell's four-point diamond into a disc.

**Small loops go to the fill** (Q3). The shoelace area A = ½ Σ (e_i n_{i+1} − e_{i+1} n_i) of a raw
loop is half a cell for one cell, 1.5 for two side by side, 2.5 for three in a row. A loop under
`MIN_LOOP_CELLS` = 2 cells, island or hole, would draw a ring a few pixels across that reads as a
point mark, so it stays in the fill alone. The rule counts cells, not pixels, so it drops the same
loops at every zoom.

**Draped, whole loops only.** Each vertex is lifted above the ground under it; a loop that would
overrun the segment buffer is left out whole and counted (`clipped`), never drawn open.

**Tuned for the ground it is drawn on** (D11). The outline and the ring are premixed over lit
terrain, where they are drawn: as written, the outline 4.85:1 and the ring 3.09:1 there, 1.57:1
apart; over the footprint's own fill the ring reads 2.43:1, recorded, not gated
(`readability.test.ts`).

## 9. Label placement under insets and obstacles

**The problem.** Up to a few hundred labels must stand by their symbols, never overlap each other,
the symbols or the stage's furniture, stay inside the part of the canvas the operator can see, and
not hop from frame to frame. Optimal map labeling is NP-hard; Skein uses a greedy solver with
priorities, which is predictable, fast and allocation-free, and whose failure mode, the least
important label hiding, is the right one (`solveLabels`, `web/src/ui/labelSolver.ts`).

**Greedy by priority.** Labels are sorted by falling priority (stable). Each takes the first place
that is free:
1. the place it held last frame, while still allowed (the slot memory: labels do not hop);
2. its own anchor's eight slots: right, left, above, below, then the same four farther out, a far
   slot taking a leader line back to the symbol whose way must be clear too;
3. for an area (OD42 1), its other anchors along its own outline, each side's middle then its
   quarter points: near slots first, then far ones with leaders.

"Free" means: inside the visible stage, clear of every obstacle but its own, and `LABEL_GAP_PX` (2 px)
from every placed label, leader and piece of furniture. Near slots keep 6 px from their symbol's box,
far slots 24 px. Boxes go into 64 px buckets, so each test touches a few neighbors.

| Priority | Label |
|---|---|
| 10 | The selection |
| 8 | A high-priority track |
| 7 | An untracked ghost (Truth) |
| 6 | An alert |
| 5 | An area the operator just drew, pending |
| 4 | A held track or drone |
| 3, stepping down | An area, ranked by the drones inside, then P1 over P2 |
| 3 | The ground station |
| 2 | A searching drone |
| 1 | A tracked ghost (Truth) |
| −2 | The exercise boundary |
| −3 | The MGRS grid's figures |

A label the selection dims takes 2 off. **The cover fallback:** a label of priority 6 or more (an
alert) that finds no place tries every place again allowed over symbols, never over the furniture: it
covers a symbol rather than hide. Any other label that finds no place hides, and the layer counts
hidden alerts.

**Insets: the visible stage.** The canvas runs under the docked panels, so "inside the screen" is not
enough: the solver gets the canvas less the panels over it (960 × 744 px at 1600 × 900 with both
open). A symbol whose center lies within 16 px of that stage (`EDGE_PX`) still shows in part, so it
stays an obstacle and keeps its label.

**Obstacles: the furniture.** Every piece of stage furniture marked `data-chrome` (the lens bar,
Map/3D, the zoom pair, the compass and the scale bar, the draw banner, the red toast, the off-screen
chevrons) is an obstacle, grown by the label gap. The layer reads the furniture twice a second and
at once when the stage moves (§13).

**Ranking the areas** (OD42 1). Areas rank by the drones inside, then P1 above P2, so the emptiest
gives way first:

```
areaPriority(rank, count) = 3 − rank / 2^⌈log₂(2·count)⌉
```

The step is a power of two, so every rank is a float32 the solver holds exactly, and the last stays
above 2.5: every area above a searching drone, none above a held track. An area's label may also not
stand in a neighbor: a place is refused where the box's center or a corner lies inside another area
that does not also hold the label's own point.

**The figure inside the label** (OD43 1). Each area's label reads `Highway corridor · P2 · 44`. IBM Plex
is set with tabular figures, so a figure of as many digits keeps the box's width and the label keeps its
remembered place; one more digit widens the box by one figure (7.2 px at 12 px), away from the point it
stands by. The figure comes from one owner (`web/src/ui/areaFigures.ts`) that the Areas list reads too,
so the label and its row change on the same frame. Two readers on two 1 Hz clocks of different phase had
disagreed for up to two seconds while playing (18 of 56 sampled frames at 4×;
[record](../perf/m1-5/d-measurements.md#figures-from-tasks-12c-to-12f)): one clock, one owner. Under View
as the figure waits for the viewed drone's answer: after a switch it shows none until the first figure
tick after the answer, never 0 and then 1 (Task 12e, then the review's fix round). Within the lens, a
frame without the answer (each seek frame drops it) reads nothing, so the figures last read stand;
reading them as none yet there made every figure change twice at each landing of a drag, which the review
found and the fix round removed. The final review found one more path off the clock: a watch area of the
drone's own leaves with its answer at a landing and comes back with it, and the keep looked only at the
list last published, so on its return its figure was read again. The owner now keeps each area's figure
as of the last reading, by the area's key and apart from what it published (`kept`), a figure made for a
new area since kept with them. In the review's probe the drone's watch area then changed 6 times, 1,136
to 2,327 ms apart and with the other areas, against 12 times, 716 to 954 ms apart
([record](../perf/m1-5/d-measurements.md#the-final-review-and-its-code-round)).

## 10. Luminance and contrast

**The WCAG ratio** (`web/src/ui/contrast.ts`). Decode each sRGB channel to linear light, weight by the
eye's sensitivity, and compare with a flare term:

```
lin(c) = c / 12.92                    c ≤ 0.04045
       = ((c + 0.055) / 1.055)^2.4    otherwise
L      = 0.2126 R + 0.7152 G + 0.0722 B                 (linear channels; Rec. 709 primaries)
ratio  = (L_hi + 0.05) / (L_lo + 0.05)                   from 1 to 21
```

WCAG asks 4.5:1 for text and 3:1 for non-text UI; MIL-STD-1472H asks 6:1 for text (§5.2.2.7), which
the muted token meets, 6.94:1 on the panel.

**What a symbol's contrast is measured against** (M1.5c's contrast-scope ruling). A symbol is read
by its edge against what lies around it, so the 3:1 is taken between its stroke and the halo just
outside it, read off the canvas along clear axes (`ghostSides`' method): never between a stroke and
its own fill, which is the symbol's inside, not its ground.

**Where colors mix, and in which space.** three.js holds colors in linear light, so the terrain
shader's `mix(base, lit, shade)` is a mix of linear values (`linearMix` in the tests). Alpha blending
on the canvas composes the encoded sRGB values, so a line drawn at an opacity is premixed in sRGB
(`premixed`, `over`). A ratio computed in the wrong space would not be the ratio the canvas draws: a
custodian's 0.35 fill read off the canvas matches the linear mix, not the sRGB one.

**The imagery's range** (§12). The drape's shade t ∈ [0, 1] goes through Relief's own linear mix, so
for every byte the ground's luminance lies between `terrainBase`'s and `terrainLit`'s, and no symbol
loses the contrast Relief gave it (`readability.test.ts` checks all 256 values).

**1472H's measures** (`web/src/ui/hfe.ts`, the readability suite's 1472H block):
- **A character's visual angle:** 2·atan(h·p / 2d) in minutes of arc, h the character's height (cap
  height plus descender: Plex's 698 + 220 per 1000 em, 11.016 px at 12 px), p the pixel pitch, d
  70 cm. At 12 px: 14.97′, 12.63′ and 10.92′ on a 24″ 1080p, a 27″ 1440p and a 14″ 1080p at 125 %; by
  a capital's height alone, 11.38′, 9.6′ and 8.3′. The standard's 10′ "shall" holds by character
  height everywhere; its 15′ "should" nowhere at 12 px.
- **ΔE(Yu′v′)** = √((155 ΔY / Y_max)² + (367 Δu′)² + (167 Δv′)²), u′ = 4X / (X + 15Y + 3Z),
  v′ = 9Y / (X + 15Y + 3Z), at least 100 for a code read by color: the selection 147 against lit
  terrain; the friendly blue 48.5, short.
- **ΔE L\*u\*v\*** at least 20 between codes: the least pair, truth and intent, 25.9.
- **Two brightness levels at least 2:1 apart** (§5.17.26.2): drones held against hollow 3.22:1 on
  Relief, tracks 4.61:1.

**Tuned:** the label pill rose from 0.85 to 0.86 opacity so the attention words stand at 6.13:1 over
their hardest ground, a fresh track's ellipse outline, gated at 6:1 (`readability.test.ts`).

## 11. Font subsetting and layout shift

**Self-hosted, split by range.** IBM Plex ships as data, not a package (OD11): eight WOFF2 files,
111,888 B committed. Plex Sans comes in three subsets a weight, each declared with its
`unicode-range` (`web/src/ui/app.css`): Latin-1 with the typographic punctuation; Pi (arrows, math,
the primes ′ and ″, ✓); Greek (the σ in 2σ). Plex Mono is Latin-1 only. A browser fetches only
the subsets whose ranges the page uses: 61,688 B at a cold load.

**The coverage test.** `fontCoverage.test.ts` reads each committed file's character map (`cmap`) and
checks that every character the view can show lies in a file whose range covers it, with each file's
Mono count kept, and that Plex Sans's `GSUB` still carries `tnum`. A character no file draws would
fall back to another face mid-word; the test fails first.

**Tabular figures.** With `tnum`, every digit has one advance, so a figure that changes moves nothing
beside it: the strip's counts, the clock and the labels' figures (§9).

**Metric-matched fallbacks.** Until Plex arrives (`font-display: swap`) text sets in the platform's
Arial or Courier New (Liberation, Arimo or Cousine on Linux), declared as their own faces:
`size-adjust` scales them to Plex's widths (measured by the smoke test "the fallback faces keep
Plex's widths"), and the ascent, descent and line-gap overrides are Plex's metrics divided by that
scale:

```
ascent-override = 1025/1000 ÷ 1.0184 = 100.65 %        (Plex Sans regular; size-adjust 101.84 %)
```

so a line has the same height and nearly the same length in either face, and the swap moves nothing.

**Measured:** cumulative layout shift 0.0006 while loading, against the budget's 0.1 (0.0722 over the
probe's whole visit).

## 12. Imagery

**Why luminance only.** Rule 1 keeps color for meaning. Valley of Fire's red-orange sandstone in true
color would collide with amber, red and track yellow, so the drape is gray, and gray inside Relief's
own range (§10).

**The build** (`build_tile.py --imagery`; build notes §6). The tool fetches USDA NAIP 2022 over the
tile, six scenes of 12 June 2022 at 0.6 m, exported at 2.5 m per pixel: roads, washes and
structures, never an identifiable vehicle or person. It keeps Rec. 709 **luma** of the 8-bit bands,
rounded to a byte:

```
Y′ = 0.2126 R′ + 0.7152 G′ + 0.0722 B′          (on the encoded values: luma, not linear luminance)
```

and writes four 2048 px gray JPEGs with `imagery.json` beside the tile.

**The tone, in the shader** (E1, D2). The build records the mosaic's 0.5th and 99.5th luma
percentiles and a gamma, 106.0, 186.0 and 1.5 over Valley of Fire, and the terrain's shader draws

```
t      = clamp((Y′ − lo) / (hi − lo), 0, 1)^1.5
ground = mix(terrainBase, terrainLit, t)                  (linear light, as Relief's own mix)
```

The percentiles throw away the brightest and darkest half percent so a few white roofs do not flatten
the rest; the 1.5 gamma darkens the mid-tones, keeping the drape low under the symbols. **Why not bake
it in:** a stretch baked into the JPEGs spreads each tile's histogram over the whole byte, and the
detail it adds costs bytes, 1,814,870 B even at quality 40, over the 1.6 MB budget. Plain luma at
quality 73 is 1,473,124 B, and M7 can tune the tone without committing the drape again.

**The quality search** (E3): the highest quality from 95 down whose four tiles total at most
1,500,000 B, never over 1,600,000 B: 73.

**In the browser.** Fetched only on the first switch to Imagery (0 B at load), decoded off the main
thread, and uploaded as four R8 mipmapped textures, one byte a texel:

```
GPU:  4 × 2048² × 1 B × 4/3 (mipmaps) ≈ 22 MB
main: 4 × 2048² × 4 B (the decoded RGBA bitmaps, kept for a context restore) = 64 MiB
```

The first switch, fetch to frame, took 105.29 ms; later switches 0.9 ms at the median. `budgets.test.ts`
reads each JPEG's frame header (one gray component, 2048 × 2048) and its bytes and SHA-256 against
`imagery.json`, and checks that `tile.json` never names the imagery.

**The cost.** About +22 % of the 6.7 MB git pack, permanent (D1); the shader's tone keeps it to one
commit.

## 13. Rates and the crowded strip

**Two rates and a clock** (D4; `web/src/ui/rates.ts`, the only place they are written, which
`readability.test.ts`'s cadence scan enforces):
- **Text figures once a second** (`FIGURE_HZ` 1): the human-factors limit for alphanumerics read
  reliably (MIL-HDBK-761A, through the FAA's HFDS §8.5.1.3). The labels' figures, the strip's counts,
  the cards, the Alerts and Orders readings and the Truth count.
- **Geometry and clearance twice a second** (`QUERY_HZ` 2): the drone and View-as queries (the
  footprint, the coverage wash, the NIS), the labels' furniture read, the off-screen chevron. These
  move shapes, not words, and a label must clear a new notice within half a second.
- **The clock four times a second** (`CLOCK_HZ` 4).

**Why the furniture read rides on every figure refresh.** The canvas renders on demand. With two
independent cadences, a paused canvas would owe one frame to the figures and another to the
furniture, by turns, for as long as it stayed paused. So the layer reads the furniture whenever it
refreshes the figures, and twice a second besides (`readsFurniture`): after a change a paused canvas
owes at most two frames, one furniture read and one figure refresh, then none (`labelFrameDue`; the
alternation was found in M1.5c's Task 8b review).

**One figure, one clock** (OD43). The same lesson at the next level: the Areas list and the area labels
read the same count on clocks of their own and disagreed for up to two seconds. One owner now reads the
drones inside every area at the figure tick, and at once on a new list of areas, a lens's first drawn
frame and a landing, and both readers follow its version (§9). A dragged timeline lands its seeks one
after another, so a landing is read at once only a quiet `FIGURE_MS` after the last reading, else at the
figure tick (Task 12f): in a drag with landings about 455 ms apart the figures changed 1,139 and 1,148 ms
apart, against 232 to 461 ms when every landing was read at once (Task 13's run, at the shipped 1 s;
[record](../perf/m1-5/d-measurements.md#figures-from-tasks-12c-to-12f)). The price is a trade between
two rules: after a paused seek the area figures can show the previous reading for up to a second while
the track labels already show the landed tick.

**A test's premise is a race too** (PR #10's CI fix). The drag window above and the jump test proved
their rules only if a seek landed sooner than the 1 s clock: the drag needed landings closer than it, the
jump its landing before the next tick. On CI, where every frame is drawn in software and takes about a
second, landings came 1.45–1.65 s apart and both failed, though no product behavior was wrong. The fix
makes the clock a parameter, a test hook no app code sets (`window.__skeinFigureClock`): the drag windows
run it at 4 s, 2.8× CI's landings, and assert changes at least that apart (4,107, 4,102 and 4,124 ms
here); the jump test holds it and asserts no tick struck, a premise that checks itself. The rule is
relative, figures no faster than the clock whatever its period, so it can be proved at 4 s while
`rates.ts` and the unit tests hold the shipped 1 s. Reproduced first at CI's speed (one efficiency core,
frames 1,412 ms), both tests failed there before the fix and pass after
([record](../perf/m1-5/d-measurements.md#pr-10s-ci-fix)). The second CI run, on a runner about 1.5×
slower, failed three more of the same kind: a glyph read in round trips after the run had ended, a load
state read after the load had given up, and a card's 1 s clock with no answers to hold back. A sweep of
the whole suite at a setting slower than that run found two more. Each now reads in the page, in the
commit that shows the change, or at a period the test sets and asserts took, so the premise holds on
any runner or fails loudly ([record](../perf/m1-5/d-measurements.md#round-2-run-2s-failures)). The third
run showed that a period set in advance can still be outrun: the card's answers are paced by the query's
round trip, one query out at a time, not by the runner's speed alone, and CI landed them 5.9 s apart
against the 8 s clock. So the test now reads the card's clock itself, once after every three answers:
the answers outnumber the reads by construction
([record](../perf/m1-5/d-measurements.md#round-3-run-3s-failure)). The fourth run failed the opposite way:
a fast worker beat a slow page, a small run's far seek landing inside the two frames the test waited before
it read the status pill. The pill is now read in the commit that mounts it, from an observer set before the
seek, and an audit of all 37 sites that sample a moment fixed 14 more
([record](../perf/m1-5/d-measurements.md#round-4-run-4s-failure)).

**A name is not a figure.** A track's station number is its identity on screen, and it can change
between two moments (a merge, a renumbering). After a jump back, labels that waited for the figure
tick kept a later moment's number for up to a second (Task 12e). So the first frame that shows a
landing names every track by the landed number, while its figures (`STALE 0:10`) wait for their tick:
identities follow at once, words that count keep the once-a-second rate.

**The strip's crowding rule as an ordered fold** (R2, OD42 3). When the strip lacks room its parts
give way in one order and no other:
1. the exercise name truncates, to an 80 px floor;
2. the message rate folds into the fleet's tooltip and leaves the row;
3. (M2a) the Mesh readout takes its compact form;
4. (M2a) then its icon-only form;
5. then the exercise name leaves the strip for `SKEIN`'s tooltip, never a stub under its floor.

The bell, `T+` and the date-time group never drop. `stripLayout(width, widths)`
(`web/src/ui/stripLayout.ts`) is pure: the strip measures its parts, the function decides each part's
form from the width alone, with no memory of the last answer, so no answer feeds the next reading and
no resize loop can start. Each break is where the parts that never yield plus the next part's
measured width meet the strip's width: with the Keys button at the rail, the full name is first cut
below 1,490.1 px, and below 1500 px the scenario's name leaves the strip below 1,215.3 px. The tests
read either side of each break (1213 and 1217 px, 1529 and 1533 px), and the M2a lane restates the
Mesh's from its built readout.

## 14. Measured results

| Figure | Value | Source |
|---|---|---|
| Custody worlds' alert rate, per 10 min (seeds 1–20) | 0.425 Valley Watch, 0.575 radio, 1.583 Cut Off, 0 Ridge Handoff and Crossing; busiest windows 4, 6, 5, 0, 0 | `docs/perf/m1-5/c-alerts.json` as at `a40ac7a` (the file now holds M2a's counted report, see `docs/releases/m2a-ui.md`) |
| Patrol worlds (reported) | 13.375 / 28, 8.6 / 15, 2.25 / 10 | the same file |
| Events against frames | 0 disagreements on every tick of 160 runs | the same file's `mismatches`, as at `0fc3197` (`a40ac7a` added Far Valleys' 20 runs) |
| The T+05:10 queue | Nothing counted, nothing under Active | `queueAt0510` |
| The stale ink | `#a78d31`, 3.16:1 on lit terrain; fresh 6.09:1; 2.09:1 apart | `readability.test.ts` |
| The dotted tail | Test Ridges seed 1, T001: 10 dotted segments of 240 at the step (tick 1,049), 21 at 1,150, 30 at 1,249; none once dropped at 1,250 | `sceneStats.drSegments`, [measurements](../perf/m1-5/c-measurements.md) |
| The trail colors | 256 tracks at 256 ages: 0.149–0.165 ms a build, no cache evictions (0.267–0.271 before two-level age) | `Trails.test.ts`, [measurements](../perf/m1-5/c-measurements.md) |
| A drop's record | Valley Watch seed 8, tick 1,666: T007 dropped beside T005 at 56.68 m, a likely duplicate | `crates/skein-engine/tests/drop_record.rs` |
| The inverse transverse Mercator | Within 1e-8 degrees of GDAL over the context ring | `mgrs.test.ts` |
| The ground station's reference | `11S QA 2231 3450` at ENU (5,115, 5,115) | `mgrs.test.ts`; build notes §5 |
| The grid's ink | 1.67:1 on lit terrain, between the contours and the roads; the 100 m step's 42,230 segments, under a twentieth drawn in the test's view | `grid.test.ts`, `readability.test.ts` |
| The footprint's inks | Outline 4.85:1, ring 3.09:1 on lit terrain, 1.57:1 apart; the ring 2.43:1 over the fill | `readability.test.ts` |
| Labels at the close | 0 overlaps, close pairs, hidden alerts, labels outside or under the furniture in 75 reference scenes and 27 Imagery scenes; the most isolated drone 56 friendly pixels (floor 40) | [d-measurements](../perf/m1-5/d-measurements.md) |
| An area label against its list row | 0 frames apart, read on every animation frame playing at 4×, after a paused seek, under View as and while an area pends; before the one owner, 10 of 73, 46 of 210, 20 of 195 and 14 of 222 | the smoke test `where the swarm works is named`; [record](../perf/m1-5/d-measurements.md#figures-from-tasks-12c-to-12f) |
| The attention words on a label's pill | 6.13:1 at the hardest ground, the pill at 0.86 (gated at 6:1) | `readability.test.ts` |
| The scale bar's words while it yields | 10.39:1 against the faded pill (13.47:1 undimmed); a glyph with a drone's stroke behind it 3.81:1 | the readability re-audit, from capture pixels ([record](../perf/m1-5/d-measurements.md#the-readability-re-audit-at-aededa9)) |
| The five-second test | Five of six answers at each of three visits, each missing a different "where": not met | the [M1.5d release note](../releases/m1-5d.md), against [`d-five-seconds.json`](../perf/m1-5/d-five-seconds.json) |
| A character at 12 px, 70 cm | 14.97′, 12.63′, 10.92′ (24″, 27″, 14″ at 125 %); a capital alone 11.38′, 9.6′, 8.3′ | `hfe.test.ts` |
| The fonts | 111,888 B committed, 61,688 B fetched at a cold load; layout shift 0.0006 while loading | [d-measurements](../perf/m1-5/d-measurements.md) |
| The imagery | Quality 73, 1,473,124 B for four 2048 px tiles; the tone 106.0–186.0, gamma 1.5; a baked stretch 1,814,870 B even at quality 40 | `imagery.json`; `budgets.test.ts`; the M1.5d plan's D2 |
| The frame in Imagery | p95 0.9 ms uncapped at 16×; no long animation frame over 50 ms; the first switch 105.29 ms, later ones 0.9 ms | [`d-desktop-uncapped.json`](../perf/m1-5/d-desktop-uncapped.json), [`d-desktop.json`](../perf/m1-5/d-desktop.json) |
| The default cold load | 3,689,342 B, the worker's fetches included (≤ 5 MB) | [`d-desktop.json`](../perf/m1-5/d-desktop.json) |

The [M1.5d release note](../releases/m1-5d.md) gives the bundle, the rest of the budgets, the four
checks' outcomes and the five-second answers beside the visitors'.

## 15. Limits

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
- **The faded trail is faint** (1.19:1 at its floor on lit terrain); since M1.5d the dotted tail is
  not, at the stale ink's full value (3.16:1).
- **The five-second test is not met:** three visitors each missed one "where", the last by reading
  the swarm from its search groups; the emphasis it needs is M2's coverage layer.
- **A yielding instrument over a symbol:** the scale bar's words keep 10.39:1 against their pill, but a
  glyph pixel with a drone's stroke behind it reads 3.81:1
  ([record](../perf/m1-5/d-measurements.md#the-readability-re-audit-at-aededa9)).
- **The imagery is a fixed 2022 grayscale still,** its stretch and gamma chosen once; tuning it (the
  hillshade blend, anisotropy, a brightness control) is M7's. The Imagery scenes prove the drape is
  on, not what it draws: a shader that drew it flat would pass them, and only
  `readability.test.ts`'s range check would catch it.
- **Two hard-edged dark patches in the hillshade** show at close zoom, seen by the closing re-audit:
  a rendering quirk outside main §9, likely older than M1.5d, carried to M7's terrain tuning.
- **The grid** covers the exercise area on the map only, never in 3D. Its figures hide where both
  edges of their pair are taken, and the readability suite's floor guards against their collapse, not
  every figure. Its ink sits between the contours and the roads on lit ground only; on Imagery's dark
  ground the order inverts.
- **Greedy placement can hide a label while room remains:** eight places a label are not every place, and
  area labels rank below held tracks and drones. Junction watch, the P1 area, went unnamed at 1600 × 900
  at T+01:00 with no drone inside (at Task 12d's tip; where a label stands depends on the frames before a
  seek), and at tick 11,000 with five inside at three of the five fits
  ([record](../perf/m1-5/d-measurements.md#the-readability-re-audit-at-aededa9)), where tracks crowd its
  box. A label at its vertex mean may still straddle its own outline.
- **A label can stand for a symbol under the list panel:** a mark within 16 px of the visible stage
  keeps its label.
- **The ground under the pointer** in 3D is found by a bounded march and halving; within a degree of
  the horizon a grazing ray can pass a feature narrower than its step, by 2.5 px at worst
  (`groundPick.ts`).
- **1472H's angles:** at 12 px a capital subtends under 10′ on the 27″ and the 14″, and nothing
  reaches the 15′ "should"; a measured 13 px trial is M7's, against label crowding.
- **The strip with M2a's Mesh** rests on stand-in widths until that lane measures its readout.

## 16. Questions to be able to answer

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

<details><summary><b>13. Why are the grid's lines straight on your map, when MGRS lines are not straight on most maps?</b></summary>

Because the map's frame is already UTM: the tile was cropped in zone 11's EPSG:32611, and ENU is
easting and northing less the tile's origin. A UTM kilometer line is a straight line in UTM, so it is
`e = constant` here. On a map in another projection (web Mercator, say) the same lines curve, and
near a zone's edge they meet the next zone's at an angle. The exercise area is 10 km across, deep
inside one zone, so the question never arises.
</details>

<details><summary><b>14. Why truncate the readout's digits rather than round them?</b></summary>

A reference is an address, not a measurement: `2231 3450` names the 10 m square whose south-west
corner is easting …22,310 and northing …34,500. The point under the pointer lies in that square.
Rounded, a point at …22,315 would read `2232`, the next square east, where it is not. Truncating
also makes a shorter reference a prefix of a longer one: `22 34` is the 1 km square that holds
`2231 3450`.
</details>

<details><summary><b>15. How do you know your 60-line inverse projection is right?</b></summary>

`build_tile.py` writes reference points over the whole context ring with `rasterio.warp.transform`,
which is GDAL, and `mgrs.test.ts` checks the series against them within 1e-8 degrees, about a
millimeter. The bound is set from what the series reaches (1.3e-9) and what dropping its smallest
term costs (1.9e-8), so it pins every term rather than passing anything close.
</details>

<details><summary><b>16. Two seen cells touch only at a corner. Does the footprint's outline join them, and why?</b></summary>

No. Marching squares is ambiguous at that saddle: the 0.5 contour can join the two cells or keep
them apart. The outline turns left there, keeping them apart, because joining would draw a neck of
outline across ground neither cell covers. The fill still draws both cells, so nothing is hidden.
</details>

<details><summary><b>17. Why drop outline loops under two cells, and why count cells, not pixels?</b></summary>

A one-cell loop is half a cell of area after marching squares and a few pixels across after
smoothing: a small closed ring on a tactical map reads as a point mark, which it is not. The fill
draws every seen cell anyway, so the island or the hole is still there. Counting cells makes the
rule the same at every zoom: a pixel rule would change what the outline says as the camera moves.
</details>

<details><summary><b>18. Your label placement is greedy. Why not solve it properly?</b></summary>

Optimal map labeling is NP-hard, and a global optimum would move labels whenever anything changed:
labels that hop are worse than labels that hide. Greedy by priority allocates nothing, measured at
0.19 ms for a label update at the 95th percentile, keeps each label where it stood while that place
stays free, and
fails in the right direction: the least important label hides first, and an alert covers a symbol
rather than hide. The price is that eight places are not every place, so a label can hide while
room remains; the readability suite counts hidden alerts so that price is visible.
</details>

<details><summary><b>19. Three cold visitors each got "where is the swarm working" wrong once. What did each failure teach?</b></summary>

The first could not name the busiest area because area labels, all at one rank, gave way to the
symbols round them at the fit: the area the swarm filled was the one left unnamed. So areas rank by
the drones inside and may stand anywhere along their own outline (OD42 1). The second had every area
named and still pointed at the wrong one: the swarm sat beside a small P1 box whose label stood next
to the cluster. Placement could not fix that, so the label now carries the drones inside,
`Junction watch · P1 · 0` (OD43 1). The lesson: a label tells the reader where something is, so it
must also say what is there. The third visitor read those figures and still missed one: it answered
from the `SEARCHING` badges' groups and skipped Northwest spur, whose four inside were custody
holders. Three different misses, after two remedies that each worked: criterion 2 is recorded as not
met. The emphasis it needs, on where the swarm works, is M2's coverage layer, and M2's review decides
what the key's "where" counts.
</details>

<details><summary><b>20. Why is a symbol's contrast measured against its halo and not its fill?</b></summary>

Because the eye finds a symbol by its edge against what surrounds it. The fill is the symbol's own
inside: a held track's 0.35 fill against its stroke says nothing about whether the track can be seen
on the ground. So the 3:1 is read between the stroke and the halo just outside it, off the canvas,
along clear axes where nothing else is drawn.
</details>

<details><summary><b>21. When you compute a contrast for a mixed color, which color space do you mix in?</b></summary>

The one the pixel was mixed in. The terrain shader mixes uniforms that three.js holds in linear
light, so the ground is a linear mix. Alpha blending on the canvas composes encoded sRGB values, so
a line at an opacity is a premix in sRGB. Computing the other way gives a ratio the screen does not
show; the ghost-fill case found it, where a custodian's fill read off the canvas matched the linear
mix and not the sRGB one.
</details>

<details><summary><b>22. How do you stop the web fonts from moving the page when they arrive?</b></summary>

Three things. Only the subsets a page uses are fetched (`unicode-range`), so the swap comes early.
The fallback faces are the platform's Arial and Courier New scaled to Plex's widths (`size-adjust`)
and set on Plex's ascent, descent and line gap at that scale, so a line keeps its height and nearly
its length. And figures are tabular, so a changing number never moves its neighbors. Measured: a
layout shift of 0.0006 while loading, against a budget of 0.1.
</details>

<details><summary><b>23. Why is the imagery gray, and why is it never brighter than the hillshade?</b></summary>

Gray because color is reserved for meaning: Valley of Fire's red-orange sandstone would collide
with amber, red and the tracks' yellow. Never brighter than the hillshade because every symbol's
contrast was tuned against Relief's range; the drape goes through the same mix,
`mix(terrainBase, terrainLit, t)`, so every symbol keeps at least the contrast it had, and
`readability.test.ts` checks all 256 gray levels.
</details>

<details><summary><b>24. Why apply the tone in the shader instead of baking it into the JPEGs?</b></summary>

Measured: a stretch baked into the tiles spreads each histogram over the whole byte and adds detail
the encoder must pay for, 1,814,870 B even at quality 40, over the 1.6 MB budget. Plain luma at
quality 73 is 1,473,124 B. And a tone in the shader is a uniform: M7 can tune the drape without
committing another 1.5 MB to a git history that keeps every version.
</details>

<details><summary><b>25. Why once a second for text and twice for geometry? Isn't faster better?</b></summary>

Not for words. A figure that changes faster than about once a second cannot be read reliably
(MIL-HDBK-761A, through the FAA's HFDS), and at 16× a count ticking each frame is noise. Geometry is
different: the footprint, the coverage wash and the labels' clearance move shapes, and a label must
leave a new notice within half a second. So two rates, one file that writes them, and a test that
scans the source for any other cadence.
</details>

<details><summary><b>26. How does the status strip decide what to drop, and why can't it oscillate?</b></summary>

From measured widths, in one fixed order: the exercise name truncates to an 80 px floor, the message
rate folds into a tooltip, then M2a's Mesh compacts and goes icon-only, then the name leaves for the
wordmark's tooltip. `stripLayout(width, widths)` is pure and has no memory of its last answer: the
same width always gives the same forms, so a decision cannot change the width it was made from, and
no resize loop can start. The tests read either side of each measured break.
</details>

## 17. Try it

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

# MGRS, the inverse projection against GDAL, Go to and the grid
cd web && npx vitest run src/ui/mgrs.test.ts src/ui/gridRef.test.ts src/scene/grid.test.ts

# The footprint's outline: marching squares, the saddle, Chaikin, the small loops
npx vitest run src/scene/footprintOutline.test.ts

# Label placement, the area labels and their one figure
npx vitest run src/ui/labelSolver.test.ts src/ui/LabelLayer.test.ts src/ui/areaFigures.test.ts

# Contrast, the 1472H measures, font coverage
npx vitest run src/readability.test.ts src/ui/contrast.test.ts src/ui/hfe.test.ts src/fontCoverage.test.ts

# The imagery's header and tone; the strip's crowding rule
npx vitest run src/budgets.test.ts src/scene/imagery.test.ts src/ui/stripLayout.test.ts

# The drape's build, offline with the network mocked
cd tools/terrain && python -m unittest test_build_tile
```

## 18. Further reading

- MIL-STD-2525D, *Joint Military Symbology*: Table I (frames), Appendix A (symbol identification
  codes), §5.3.6.12.2 (status: solid present, dashed planned or anticipated), §5.3.11 (labels on
  leader lines).
- MIL-STD-1472H, *Human Engineering*: §5.16.6.3 (the classification banner), §5.17.14.2.7 (a
  glossary of the display's terms and symbols, the Layers panel's), §5.17.26.2 (brightness coding:
  two levels at most), §5.2.2.7 (text contrast of 6:1, the muted token's), §3.2.28 (a character's
  height), §5.17.25.16 (ΔE(Yu′v′) and ΔE L\*u\*v\*).
- ANSI/ISA-18.2, *Management of Alarm Systems for the Process Industries*: alarm states and
  acknowledgment, on-delays, chattering and its counters, and the annunciated-rate lines used in §5.
- J. P. Snyder, *Map Projections: A Working Manual*, USGS Professional Paper 1395 (1987),
  pp. 63–64: the transverse Mercator's inverse series, §7's.
- The military grid reference system's lettering of bands, 100 km columns and rows, as the US
  National Geospatial-Intelligence Agency publishes it.
- W. E. Lorensen and H. E. Cline, "Marching Cubes" (1987), the 3D form of §8's contour, and its
  ambiguous cases; G. Chaikin, "An algorithm for high-speed curve generation" (1974).
- WCAG 2.x, the relative luminance and contrast ratio definitions; ITU-R BT.709, the luma weights.
- The CSS Fonts Level 4 descriptors `unicode-range`, `size-adjust` and the metric overrides.
- The [M1.5 design](../specs/2026-09-29-m1-5-c2-frame-design.md) §4.5 (symbols), §4.9 (alerts), §5
  (lenses), §10.2 and §10.3 (as built in M1.5c and M1.5d), and its
  [build notes](../specs/2026-09-29-m1-5-c2-frame-build-notes.md) §3 (the events and the
  derivation), §5 (coordinates), §6 (the imagery) and §11 (limits).

## Since this note

Since v0.3.2 a drone reads a teammate's claim by position, so every run is another run, and what
this note cites was made again or found again on that code
([design note](../specs/2026-11-24-identity-under-scarcity.md)).

| The note says | Where | The file says now | File | Last held at |
|---|---|---|---|---|
| The custody worlds' alerts over seeds 1–20: Valley Watch 17 annunciated, 0.425 per 10 min, busiest window 4; Valley Watch (radio) 23, 0.575, 6; Cut Off 38, 1.583, 5 | §5's table and the paragraph under it; §14's table; §16, question 10 | Valley Watch 15, 0.375, 3; Valley Watch (radio) 15, 0.375, 3; Cut Off 36, 1.5, 6. Cut Off is counted with its comms rows and reported, not gated. Ridge Handoff and Crossing read 0, the patrol worlds and the T+05:10 queue as the note has them, and no run's events disagree with its frames | `docs/perf/m1-5/c-alerts.json` | `a40ac7a`, as §14 says. The file had moved before v0.3.2: at `e0aebb2` it read 15, 18 and 57 annunciated |
| A drop's record: Valley Watch seed 8, tick 1,666, T007 dropped beside T005 at 56.68 m | §14's table | That drop was that run's. The test stands on Valley Watch seed 29's drop at tick 1,615 and pins no track, place or distance. It asserts that each drop's last measurement is the station ledger's record as of the tick before, rebuilt from the operator picture; that its neighbor is the nearest other track within `LINK_MATCH_M` at that measurement, rebuilt from the trail layer; and that the drop at tick 1,615 comes after its last measurement and beside another track | `valley_watch_drops_a_track_where_it_was_last_measured_beside_another` in `crates/skein-engine/tests/drop_record.rs` | `d6ce1ee`, the last commit before claims carry position (`1f68ee0`). `6f6e9b2` set the test aside and `bf4f952` found the moment again |
