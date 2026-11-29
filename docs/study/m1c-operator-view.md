# M1c Operator View — study note

2026-11-25: this note's figures are as read when it was written. Some of what it cites has changed
since, on later code: an input, the test that reads it, and a gate's reading. The table at its end,
[Since this note](#since-this-note), lists what moved.

2026-11-28: the code links were anchored again. Each opens on its symbol as the tree stands after
the merge with `main` (`ac62861`), which moved code and unit tests into module files; the line
numbers are no longer those of the commit named below.

A study note explains one milestone's mechanisms well enough to explain and defend them: the
idea, the key equations, the tuning, the measured results, and where each piece
breaks. This one describes the M1c branch at `ccf617e`, which after `da2e3a6` corrected four code
comments and changed no code; code links point at `ccf617e`'s line numbers. Every number comes from
the [M1c release note](../releases/m1c.md), a command it cites, a test named where the number
appears, or the code itself (constants, named where they appear).

**How to use it.** Read a section, open its code links, run its test, then answer the questions in
§11 aloud before expanding the answers. The [M1b study note](m1b-search-and-custody.md) covers the
search, auction and handoff whose decisions this milestone puts on screen.

1. [The 60-second answer](#1-the-60-second-answer)
2. [One display frame, end to end](#2-one-display-frame-end-to-end)
3. [Screen-space symbology](#3-screen-space-symbology)
4. [Label placement: the algorithm and its cost](#4-label-placement-the-algorithm-and-its-cost)
5. [Lenses as information boundaries](#5-lenses-as-information-boundaries)
6. [Decision records and the "Why?" panel](#6-decision-records-and-the-why-panel)
7. [Operator inputs through the ground station, and determinism under seek](#7-operator-inputs-through-the-ground-station-and-determinism-under-seek)
8. [Readability, measured](#8-readability-measured)
9. [Numbers to know](#9-numbers-to-know)
10. [Where it breaks and what comes next](#10-where-it-breaks-and-what-comes-next)
11. [Questions to be able to answer](#11-questions-to-be-able-to-answer)
12. [Try it](#12-try-it)
13. [Further reading](#13-further-reading)

---

## 1. The 60-second answer

"Walk me through what you built in M1c":

> M1b gave fifty drones a job: find vehicles and keep each one in sight, with no central planner.
> M1c makes that legible and steerable for an operator in a browser. The screen opens on a tactical
> map with military-style symbols that stay the same size at any zoom, and labels placed by a small
> solver every frame that keeps them from overlapping or touching; in 45 measured reference scenes
> none did. Click a drone and the panel says why it is doing what it does, straight from the
> decision record it wrote: the option it chose and the ones it passed over, each with the factors
> of its score. Three lenses keep the information honest: what the ground station knows, what is
> actually true, and what one drone knows. The last draws only that drone's own query, and a test
> poisons the station, truth and drone-layer sources to show it. The operator can draw a priority
> area or mark a track high priority; the inputs go through the ground station as recorded messages,
> so they replay exactly after a seek and match between native and WebAssembly. Readability is
> measured, not claimed: an independent audit failed two of the nine rules, and both passed a
> re-audit after the fixes.

---

## 2. One display frame, end to end

The engine ticks at 10 Hz in a Web Worker and posts frames: typed arrays of drones, the ground
station's tracks and fleet picture, custody links, true vehicles, and the tick's timeline events
(spec §4.3). The display runs at the monitor's rate, so each rendered frame goes through five
steps:

1. **One display frame.** [`FrameDriver`](../../web/src/scene/frameCache.ts#L340) runs first in the
   render loop and calls [`displayFrame`](../../web/src/scene/frameCache.ts#L277), which fills
   [`frameCache`](../../web/src/scene/frameCache.ts#L131), buffers allocated once, for the lens:
   - Picture and Truth interpolate the two latest engine frames
     ([`updateFrameCache`](../../web/src/scene/frameCache.ts#L151)). Positions interpolate; codes
     and identities (activity, track identity, holder, the HIGH flag, the slot count) are copied
     from the newer frame, because blending an activity code of 2 and 3 gives 2.5. Outside Truth the
     frame holds no vehicle at all.
   - View as Dnn fills the same buffers from that drone's query instead (§5).

   The selection's focus is computed last, from the links the frame now holds.
2. **The camera.** The rig writes a `view` object (mode, metres per pixel, azimuth, camera) that the
   DOM overlays read. It is not React state. A map-to-3D switch interpolates two poses with
   [`lerpPoseInto`](../../web/src/scene/cameraMath.ts#L115), which writes into a pose allocated
   once.
3. **Symbols, links, stalks, tracks.** Each layer reads `frameCache` and rewrites preallocated
   instance buffers. The symbol writer also records where each symbol landed on screen (`marks`),
   which picking and labels use.
4. **Labels.** The label layer turns the marks into label requests and runs the solver (§4).
5. **DOM figures.** HUD and panel figures are sampled at
   [`FIGURE_HZ`](../../web/src/ui/rates.ts#L12) = 2 Hz with
   [`useSampled`](../../web/src/ui/useSampled.ts#L30). The mission clock is one sample at
   [`CLOCK_HZ`](../../web/src/ui/rates.ts#L32) = 4 Hz ([`clock.ts`](../../web/src/ui/clock.ts)),
   shown by the HUD, the timeline and a seek's status alike (M1d). `rates.ts` is the one place
   either rate is written. React re-renders a few times a second, not every frame.

Everything a layer draws comes from the same display frame, so a label, its symbol, its link and the
pick radius agree on where an entity is.

**The camera switch keeps the scale.** A top-down orthographic map and a 45° perspective camera
draw the same picture only near the focus. The switch pivots on the ground under the
focus ([`slideToGround`](../../web/src/scene/cameraMath.ts#L246) slides it along the view ray), and
starts the perspective camera [`SWITCH_DISTANCE_M`](../../web/src/scene/cameraMath.ts#L30) = 100 km
away with the field of view that gives the map's metres per pixel at the focus
([`fovForMpp`](../../web/src/scene/cameraMath.ts#L82)). From that far, relief barely shows
perspective, so the first 3D frame looks like the map. Distance and field of view then close
together to 45°: a dolly zoom. The way back ends the same way, so the cut to the orthographic
camera is invisible: a `the tactical map` test projects ground points through both cameras at the
switch and requires them to agree within half a pixel.

---

## 3. Screen-space symbology

**Why screen space.** In a perspective view a 3D model of a drone shrinks with distance until it is
a sub-pixel dot, and on a map zoomed out to 10 km it is invisible. Spec §9 rule 2 fixes the symbol's
pixel size instead: altitude is shown by a stalk and a number, not by size.

**The frames** follow MIL-STD-2525 / APP-6 frame logic, hand-built in
[`SYMBOLS`](../../web/src/scene/symbolGeometry.ts#L310):
- **Affiliation is shape.** Friendly air is an arch (18 × 14 px), unknown ground a quatrefoil
  (16 px), friendly installation a rectangle (16 × 14 px). Vehicles have unknown affiliation, so
  tracks use the unknown frame.
- **State is fill, stroke and modifiers; the frame keeps its affiliation's shape.** A custodian's
  frame is filled, a drone handing over is dashed, a searcher (or a patrolling drone) is hollow, an
  idle drone carries a dot. A held track is filled, a stale one dashed, an unheld one carries an
  amber triangle, and a high-priority one a double frame. The Truth ghost is a hollow, dashed, grey
  quatrefoil.

**How they are drawn.** [`buildSymbolAtlas`](../../web/src/scene/symbolAtlas.ts#L21) rasterizes
every symbol once, at startup, into one texture: one 40 px cell each, at 2× resolution. The three
colour channels hold three masks:
- red: the frame, drawn in the instance's tint;
- green: the halo, 2 px beyond the 2 px stroke, drawn in the background colour at 85 %;
- blue: the attention mark, drawn in the attention colour.

One instanced draw call renders every symbol. The trick that keeps them a constant size is in
[`spriteMaterial`](../../web/src/scene/spriteMaterial.ts#L10)'s vertex shader:

```glsl
vec4 clip = projectionMatrix * viewMatrix * vec4(anchor, 1.0);
clip.xy += position.xy * size * 2.0 / uResolution * clip.w;
```

The quad's corner offset is added in clip space and multiplied by `clip.w`, so the perspective
divide cancels it: after the divide the offset is exactly `size` pixels, whatever the depth. The
halo is what keeps a blue frame readable over bright rock; the contrast test checks every symbol
colour against both its halo and the lit terrain (3:1, WCAG 1.4.11).

**What the frame loop does.** [`SymbolWriter`](../../web/src/scene/symbolWriter.ts#L10), driven by
[`writeSymbols`](../../web/src/scene/Symbols.tsx#L246), writes each symbol's anchor, atlas cell,
tint, size and dimming into instanced attributes allocated once, and records the symbol's screen
position for picking and labels. [`EXTENTS`](../../web/src/scene/symbolGeometry.ts#L360) gives each
cell's inked box, halo and attention mark included, which is what labels keep clear of. A frame
allocates nothing on this path.

**The audit's catch.** The Truth ghost was first drawn without a halo, on purpose: the evaluator's
view was to be "the poorer layer". The readability audit measured it at 2.81:1 over a track
ellipse's fill, under the 3:1 a graphic needs. Rule 2 gives every symbol a dark halo, so the ghost
got one and stays the poorer layer by its grey ink, its thinner dashed stroke and its hollow inside;
the re-audit measured 5.08:1 to 5.77:1.

---

## 4. Label placement: the algorithm and its cost

**The problem.** Up to a few hundred labels (tracks, drones, badges, areas) must sit next to their
symbols without overlapping one another or other symbols, stay put as the camera moves, and give
way by importance: selected > high priority > alerts > the rest (spec §9 rule 4). Optimal label
placement is NP-hard in general, so display systems place greedily in priority order.

**The algorithm** ([`solveLabels`](../../web/src/ui/labelSolver.ts#L473)):
1. Store the inked box of every symbol the layer passes in (the drones, tracks, ghosts and ground
   station whose centre is on screen; not the stalk feet) and every piece of stage chrome (compass,
   scale bar, buttons) in a grid of 64 px screen buckets. Each bucket keeps a linked list in one
   shared, preallocated pool, so no box is ever dropped from a crowded bucket; if the pool runs out,
   the overlap test reads every box instead.
2. Order labels by falling priority, ties by index, with a stable insertion sort. There are a few
   hundred at most, so insertion sort is cheap and allocates nothing.
3. For each label, [`place`](../../web/src/ui/labelSolver.ts#L442) tries the slot it held last
   frame first, then the other seven in order, eight places in all: right, left, above and below at
   6 px from the box it names, then the same four at 24 px. The first slot that stays on screen and
   [`clears`](../../web/src/ui/labelSolver.ts#L299) every stored box except its own symbol wins. A
   far slot also needs its leader's path clear
   ([`leaderClear`](../../web/src/ui/labelSolver.ts#L352)).
4. The winner's box is stored grown by [`LABEL_GAP_PX`](../../web/src/ui/labelSolver.ts#L70) = 2 px,
   and so is its leader's. The plain overlap test on grown boxes then keeps every later label 2 px
   from every earlier label and leader, at no extra cost per query. Chrome is stored grown too.
5. A label of [`COVER_PRIORITY`](../../web/src/ui/labelSolver.ts#L59) (6) or more that found nothing
   tries the same eight again, this time skipping the symbol boxes: it may cover a symbol, never a
   label, a leader or the chrome.
6. Anything still unplaced hides. Lower priorities are placed later, so they hide first.

What this guarantees, by construction and tested with 64 labels crowded into one bucket: no two
placed labels come within 2 px of each other, no leader runs under or against a label, and no
placed label overlaps a symbol the layer passed in, other than its own, except a covering alert.
What it does not guarantee:
- that a label finds a place whenever one exists: eight candidate places are not every place, so a
  label can hide while room remains elsewhere, and the layer reports hidden alerts in
  `data-hidden-high`;
- that a label avoids what the layer does not pass in: a stalk's foot, or a symbol whose centre is
  just off screen while its halo shows.

**Leaders.** A far slot draws a 2 px leader in the label's own ink (`--text`), with both ends
aligned so the stroke covers whole pixels ([`alignStroke`](../../web/src/ui/labelSolver.ts#L225)).
The first version, a 1.5 px muted line between whole-pixel ends, had no pixel at full ink and read
as a road. A far slot is refused if its leader would cross a label, a leader or (outside the cover
pass) a symbol, since a leader over the neighbour that pushed the label out would make the label
read as that neighbour's.

**Why "previous slot first".** Greedy placement is unstable: a small camera move can reorder which
slots are free, and labels would flip sides every frame. Trying last frame's slot first is
hysteresis. [`SlotMemory`](../../web/src/ui/labelSolver.ts#L641) remembers each label's slot by its
key rather than its buffer index, so labels keep their place when others come and go.

**The cost.** Each label runs at most eight slot tests per pass, sixteen for an alert over its two
passes. Each test reads only the boxes listed in the few buckets the slot touches: a label up to
128 × 64 px touches at most 3 × 2. In the worst case, with the pool exhausted, a test reads every
stored box: at most 1,041 obstacles (every mark the stage can draw, 1,025, and 16 chrome boxes)
plus two boxes per placed label. All buffers (`MAX_LABELS = 320`,
`MAX_OBSTACLES = MAX_MARKS + MAX_CHROME`) are allocated once. Measured at frame level, with the
solver running every frame and the full view on screen, the uncapped frame's p95 was 0.60 ms
(release note).

**What labels say** ([`trackLabel`](../../web/src/ui/labels.ts#L101)): `T12.3` names a track by its
origin drone and sequence, so the name shows its provenance. A second line appears only for an
exception (`unheld`, `stale 17 s`, `HIGH`). Detail follows zoom by metres per pixel
([`tierOf`](../../web/src/ui/labels.ts#L14)):
- far, above 16 m/px: drones become count badges, one per cluster of at least three
  (`4 custody · 2 searching`), and of the drones and tracks only alerts and the selection keep a
  label;
- middle, 5 to 16 m/px: searching drones are badged, custodians labelled where they fit;
- near, 5 m/px or less: every drone is labelled with its altitude, as the selected drone is at every
  tier.

Figures change at most twice a second, badges included, because the text is recomputed every
[`FIGURE_MS`](../../web/src/ui/rates.ts#L14) = 500 ms.

**What the checks caught.** The first hidden-alert scan (seed 1, every 100 ticks) found alerts
hidden at a few ticks, several of them handover drones in the launch crowd around the ground
station; that produced the cover fallback. With it, the 120-tick sweep hides 0 alerts; with it
switched off, 10 at 9 ticks. The readability audit then found seven label pairs touching edge to
edge, which the overlap test (strict overlap) passed: two 78 %-opaque pills side by side read as one
block. That produced the 2 px gap.

---

## 5. Lenses as information boundaries

The engine's crate boundary keeps truth out of decisions: `skein-autonomy` cannot see the world,
only a drone's `LocalView` (spec §4.2). M1c carries the same discipline onto the screen. A lens is a
statement about whose knowledge you are looking at:

| Lens | Source | Draws | Does not draw |
|---|---|---|---|
| Operator picture | The ground station | Its tracks, its fleet picture (heartbeats dead-reckoned to the tick), links resolved against its tracks | Vehicles |
| Truth | The evaluator | Adds a grey ghost at each true vehicle and an error line to the track the evaluator pairs it with | — |
| View as Dnn | One drone's query | Its own confirmed tracks predicted to the display tick, the claims it knows, its coverage, its copy of the operator's watch areas, itself at its navigation position | The station's tracks, fleet, links or event log; truth; teammates' positions |

Two named exceptions in the Picture and Truth lenses:
- each drone's activity (its symbol's fill) and its custody link come from the drone's own state.
  The station receives the drones' allocation gossip but does not keep it (plan departure 5; M2
  makes activity station knowledge);
- the selected drone's footprint centres on the drone's own position from its query, not on its
  symbol at the station's dead-reckoned position.

The lens governs the stage. The HUD, the track panel and the timeline are the operator's
instruments and keep the operator's figures under View as; in Truth the HUD's custody figure
becomes the evaluator's count and says so. The drone panel shows the selected drone's own decision
record in every lens, and outside Picture its caption says so.

**How View as Dnn stays honest.** The engine's query
[`Sim::drone_view`](../../crates/skein-engine/src/query.rs#L181) reads only that drone's perception,
its decision record's claims and activity, its own copy of the operator's intent and its position
(its navigation solution); a companion call returns its coverage grid. Its test
`a_drones_view_is_its_own_knowledge` checks the tracks are exactly the drone's own. In the browser,
[`loadView`](../../web/src/scene/viewLens.ts#L79) puts that answer into the frame layers' layouts,
and [`advanceView`](../../web/src/scene/viewLens.ts#L164) predicts each track forward by its own
velocity estimate to every display tick. The query runs at 2 Hz, and prediction fills the frames
between. `displayFrame` swaps it into the frame cache once per display frame, before any layer
draws. The symbols, links, stalks, tracks, labels and picking draw whatever the frame holds, with
no lens logic of their own. The rest depend on the lens in one of two ways:
- by what the frame holds: the ghosts and error lines draw vehicles, which the frame holds only in
  Truth, and the terrain draws a coverage wash, which the frame holds only under View as;
- by a choice of their own: the selected drone's footprint is hidden under View as, and the watch
  areas come from the drone's own intent under View as and from the station's event log (with the
  pending outlines) in the operator's lenses.

**The sentinel test** (`the View-as frame path reads the drone query and nothing else (D1)`). It
builds engine frames whose station tracks, fleet picture, custody links, drone layer and true
vehicles hold sentinel values (123456.75, identity 777 and so on), plus a station event log and a
pending input holding sentinel areas, and runs the real frame path. Under View as no sentinel
reaches the tracks, fleet, links, drones, focus or areas that the layers read. The same frames under
Picture do leak the sentinels, which shows the test can fail.

Three subtleties the test pins:
- **Never predict backward.** After a seek back from 3,100 to 1,000, a query answered at 3,100 holds
  tracks the drone only has later. [`usableView`](../../web/src/scene/viewLens.ts#L134) draws a
  query only from the frame of its own tick on, and prediction never runs back in time. The rule is
  written once, [`answersFor`](../../web/src/state/queryRule.ts#L12), and the selected drone's
  query, which also carries its tick, follows it too: after a seek, "Why?", the footprint and the
  NIS wait for the answer for the new tick rather than show the old one (the `queryRule` tests).
- **No teammates.** A drone hears teammates' claims but keeps no teammate positions, so only its
  own claims draw a line. The others still mark their tracks as held.
- **Public data is not a leak.** The ground station, the scenario's mission areas, the roads and the
  terrain still draw under View as: they are `MissionPublic` and `PublicMap` data that every drone
  holds in its `LocalView`.

**Coverage as luminance.** The drone's coverage grid is a luminance wash in the terrain shader, full
within 5 s of observation and fading to nothing by 120 s
([`coverageFreshness`](../../web/src/scene/terrainMaterial.ts#L171)), at a strength of 0.025 so the
roads still read over the freshest cell. Luminance, not hue, keeps the staleness ramp the one colour
ramp.

**Why Picture draws drones where the station believes they are.** Spec §4.3 shows true poses only in
the Truth lens. The station's fleet picture is its last heartbeat from each drone, which arrives
once a second; drawn as received, the fleet would jump every second.
[`write_fleet_picture`](../../crates/skein-engine/src/frame.rs#L314) dead-reckons each entry with
the heartbeat's own velocity, which the station has. Its test keeps every entry within 5 m of the
drone after 35 ticks of Test Ridges.

**Why Truth uses the evaluator's pairing.** The vehicle rows carry the operator track the evaluator
counts as holding each vehicle under the custody rule
([`write_vehicles`](../../crates/skein-engine/src/frame.rs#L208)), so the Truth lens and the HUD's
evaluator figure show the pairing the custody metric counts.

---

## 6. Decision records and the "Why?" panel

Spec §6.7 has every `decide()` write a decision record: activity, slot, the last reason for change,
the options weighed with score breakdowns, the claims known and the NIS. The panel renders it.

**The problem M1c fixed.** M1b's bidding skips slots a drone cannot win, which is correct for the
decision but left the record without what the drone passed over. The M1b release note counted, over
Valley Watch (M1), seeds 1–3: a custodian's record held one option in 45,588 of 45,603 custody
rounds, and a search round held a slot option in 213 of 133,282.

**The fix: explain after deciding.**
[`CustodyBrain::explain`](../../crates/skein-autonomy/src/custody.rs#L533) runs after the round's
decision and writes only the record:
- the option chosen: the slot held or handed over, the slot won this round, or the search goal;
- the best slot on another track, from
  [`best_other_slot`](../../crates/skein-autonomy/src/custody.rs#L500), scored without the auction's
  thresholds, pruned only against the best score found so far, and reusing the bids the round
  already made;
- the best search cell other than the chosen one.

They are sorted by score, and [`chosen`](../../crates/skein-model/src/view.rs#L228) records which
one the drone carries out. After the fix, 118,399 of 133,282 search rounds hold a slot option,
43,792 of 45,603 custody rounds hold three options, and 1,088 of 1,115 handover rounds hold three.
The decision is unchanged, and the committed metrics show it: every value except `final_digest` is
the same as at M1b.

**Why `chosen` and not "the top row".** The option carried out is often not the highest score:
- a custodian keeps its slot unless a challenger beats it by the 10 % hysteresis;
- a searcher keeps its goal until a cell scores 1.5× higher.

A panel that marked the top row would misstate the decision exactly when it is most interesting. And
`chosen` can be empty: a custodian whose rebid scores 0 chose nothing that round, and the panel says
so rather than marking a row.

**The round lag.** Options are written once per allocation round (once a second), while the record's
slot changes on any tick. Between rounds the chosen row can describe a slot the drone has since
handed over or seen renamed. [`choiceOf`](../../web/src/ui/reasonText.ts#L196) compares the chosen
row with the drone's current slot and says "Changed since that round" instead of contradicting it.

**Scores as factors.** A bid is priority × visibility × travel × (1 + continuity), and a search
score is priority × urgency ÷ travel cost × teammate penalty. The panel prints every row's factors
([`alternativeText`](../../web/src/ui/reasonText.ts#L162)), and their product is the score, which a
test checks. The record carries a search cell's staleness rather than its urgency, so
[`searchUrgency`](../../web/src/ui/reasonText.ts#L149) derives the urgency from the record's own
numbers instead of restating the engine's half-staleness parameter. A stacked bar would present
multiplicative factors as additive shares.

**The reason sentence** ([`reasonText`](../../web/src/ui/reasonText.ts#L28)) has one wording per
record variant, and a test covers every variant in the generated fixture:
- `Outbid by D7: line of sight predicted lost in 14 s; watching until D7 reports` is M1b's
  anticipatory handoff in words. The engine keeps `Outbid` as the reason after the drone lets go,
  so a drone back in search reads `…; let it go, back to search` instead.
- `D7 never reported; the handover timed out, so it released the slot and returned to search` is
  pinned by `an_outbid_custodian_gives_up_when_the_new_one_never_reports`.

**Keeping the mirror honest.** The panel is TypeScript and the record is Rust. The contract is
pinned three ways:
- fixtures generated from Rust values, with a test that fails when the committed files are stale;
- every fixture decodes to exactly its JSON, and strict decoders
  ([`decodeDroneInfo`](../../web/src/transport/decode.ts#L244)) throw with the field's path, so a
  new Rust field fails a test until the mirror carries it;
- a smoke test through the real WASM build.

The Rust fixture generator uses exhaustive `match`es, so a new enum variant does not compile until
someone adds its arm next to the samples, which prompts a sample; nothing enforces the sample itself
(a parked review item). Once sampled, the TypeScript side fails until it lists the variant.

---

## 7. Operator inputs through the ground station, and determinism under seek

**The inputs.** `AddWatchArea(MissionArea)` draws a priority area;
`SetTrackPriority { track, high }` marks a track high priority, which gives it two custody slots
(spec §7.5). Both are `OperatorInput`s, recorded in the session's input log with the tick they apply
on.

**The path.**
1. The web app sends the input. The worker first asks the engine whether it would take it
   ([`input`](../../web/src/worker/sim.worker.ts#L308) calls `checkInput`, which runs
   [`Sim::check_input`](../../crates/skein-engine/src/sim.rs#L831)): the content must pass
   [`OperatorInput::validate`](../../crates/skein-model/src/msg.rs#L226) (a watch area needs, among
   other things, three vertices and a priority in (0, 100]), the tick must be one the run reaches,
   and a high-priority input must name a track the operator picture holds now. A refused input does
   not branch the timeline, and the view shows the engine's reason.
2. The engine schedules it for the next tick. In that tick's station step,
   [`StationBrain::decide`](../../crates/skein-autonomy/src/station.rs#L194) applies it to one
   [`MissionIntent`](../../crates/skein-model/src/mission.rs#L212) (watch areas, high-priority
   tracks, a version).
3. [`follow_picture`](../../crates/skein-autonomy/src/station.rs#L475) moves high priority through
   the picture's renames and drops it with the track.
4. If the intent changed, the station raises the version and broadcasts the whole intent as
   [`Payload::Intent`](../../crates/skein-model/src/msg.rs#L132).
5. A drone keeps it only if it came from `GROUND_STATION` with a higher version than its own
   (`msg.from == GROUND_STATION`, in `custody.rs` as it then was. An intent is read today in
   [`hear`](../../crates/skein-autonomy/src/intent.rs#L59), which since M2c takes a newer one from a teammate too).
6. [`track_priority`](../../crates/skein-autonomy/src/custody.rs#L67) gives a track the highest
   priority of the scenario's and the operator's areas containing it, raised to at least
   `high_priority` (2) for a high track, and two slots from 2 up. Search cells gain the operator's
   areas ([`MissionIntent::search_cells`](../../crates/skein-model/src/mission.rs#L252)).

`track_priority` is the one slot rule. The drones apply it with their own intent and track
estimates; the station applies it with its own to report each track's slot count in the frame, so
the panel's `custodians N of M` does not restate the rule in TypeScript.

This is a departure from CBBA (Choi, Brunet and How 2009), which assumes every agent bids over the
same task list. Here each drone derives a track's slot count from its own estimate of the track
(since M1b) and its own copy of the operator's intent (M1c), so two drones can disagree about
whether a track has a second slot. The cost is a missing or an extra second custodian; it cannot
make the auction oscillate, because each drone bids and retires by one count, its own.

**Why a message and not a shared mission object.** Spec §4.2 moves all information as messages
through the channel. A mission object every drone reads directly would be a hidden broadcast that
M2's radio model could never delay or drop. Versioned, whole-state broadcasts are also robust:
applying the newest version you have seen is idempotent and order-independent, so duplicates and
reordering are harmless and a stale copy never rolls intent back.

**Where identity bites.** A drone matches a high-priority track by its own identity for it. One
vehicle can carry different identities at different nodes (M1b's identity collisions), and a drone
whose identity differs from the station's does not see the track as high priority. In the Crossing
parity case, high priority on track (2, 5) changes no drone's behaviour for exactly that reason, and
the test asserts it. The same matching can also go the other way: a drone whose identity names a
different vehicle from the station's gives that other vehicle two slots. M1c makes the missing
custodian visible: `custodians 1 of 2` in amber. The fix, resolving claims and intent across
identities, is M2's.

**Pending.** The view shows an input as pending until the event log records the station applying
that input ([`stillPending`](../../web/src/ui/intent.ts#L101)): an `OperatorInput` event with the
same content, at or after the tick the input was scheduled for. In M1 that is the scheduled tick
itself, since the station applies inputs directly; another input's event does not clear it.
"Applied" means the station acted on it: an input it would drop, such as high priority for a track
just renamed, is refused up front. One silent case is left: a track the picture drops on the very
tick the input applies, which follows the rule that high priority ends when the picture drops the
track. M2 adds a later, different state: "applied at the station, not yet acknowledged by the
drones", which each drone's `intent_version` reports. That state is what partitions will delay.

**The float round-trip lesson.** The first version compared the pending input with its event
exactly, and some drawn areas never left pending. The event is the engine's echo of the input, and
the engine reads JSON with `serde_json`'s default number parser, without `float_roundtrip`: the
digits as one integer, then one division by a power of ten. A coordinate of 17 significant digits,
as JavaScript prints a pointer position, can come back one unit in the last place off:
`1008.6588373062195` reads as `1008.6588373062197`
(`the_engine_reads_centimetre_vertices_exactly`). Two fixes, both in the web app:
- the draw tool rounds each vertex to the centimetre
  ([`quantised`](../../web/src/ui/intent.ts#L58)), a value the parse reads exactly, so the event
  echoes what was drawn (it also keeps the vertex on the tile,
  [`drawnVertex`](../../web/src/ui/intent.ts#L68));
- [`sameInput`](../../web/src/ui/intent.ts#L77) matches vertices within 1e-6 m, so an input from any
  other source still clears.

Turning on `float_roundtrip` would have fixed the parse, but it changes how every scenario file is
read, which could move digests and the parity baseline: a change for the owner, not for a fix.

**The end-of-run refusal.** An input sent on the last tick would be scheduled for a tick the run
never reaches, and pend for ever. [`Sim::check_input`](../../crates/skein-engine/src/sim.rs#L831)
and every path into the queue refuse it with `SimError::InputAfterEnd`
(`the run ends at tick 6000; an input for tick 6001 would never be applied`). The view says so
earlier, in clock time, when `W` or `H` is pressed at the last tick. It does not yet catch an
outline still open when the run ends, since drawing does not pause playback: that outline gets the
engine's refusal only when it is placed (M1d).

**Determinism under seek.** The input log plus the seed fully describe a session:
- **Seek.** The worker restores the latest snapshot (one every 100 ticks) at or before the tick
  sought and re-simulates. Inputs are state like any other: in the station's and the brains'
  intent, in the snapshot, in the digest.
- **Branch.** An input issued after seeking back to a tick behind the simulated horizon branches the
  timeline: the recorded future is discarded, later snapshots, events and pending inputs are
  dropped, and a notice says so. An input at the horizon does not branch, so an input still pending
  there stays.
- **Proof.** `operator_inputs_resume_identically_from_a_snapshot` shows a restored run equals the
  direct one with both inputs applied, and differs from a run without them, so the check is not
  vacuous. Parity replays both inputs natively and in WASM over full-length Valley Watch and
  Crossing, and the ablation tests show each kind of input changes the run.

**The event log is not state.** The timeline's events
([`Sim::display_events`](../../crates/skein-engine/src/sim/events.rs#L190)) are derived each tick from the
picture's changes and the drones' custody wins. No simulation code reads them, so they stay out
of snapshots and digests, and a restored simulation regenerates the same ones. The worker's
[`EventLog`](../../web/src/worker/session.ts#L64) keeps each tick once, however often a seek
re-simulates it, and truncates on a branch.

---

## 8. Readability, measured

Spec §9 lists nine rules. M1c turns each into a check where it can, and has an independent agent
judge the rest from screenshots.

**On the tokens, with no browser** (`readability.test.ts`):
- **Colour discipline:** colours are written only in `palette.ts` and `app.css`'s `:root`, the two
  agree, and the canvas is `flat`, so what renders is the token.
- **Contrast** from WCAG 2.x relative luminance: text 4.5:1 on the panel; label text 4.5:1 on its
  pill over any map ground; every symbol colour 3:1 against its halo and the lit terrain; the Truth
  ghost 3:1 against its halo over its worst ground; the terrain below every symbol in luminance.
- **Lines and type:** every line width at least 1.5 px and written only in `lineWidths.ts` or a
  `--line-*` token of at least 2 whole pixels (browsers snap borders to whole device pixels); one
  type family, tabular figures, nothing under 12 px.

**On the app as rendered** (`@readability`, Playwright): 45 reference scenes (five ticks × three
viewports × the map, the map zoomed about 3× and 3D). In each:
- the label boxes the app actually placed are checked pairwise: 0 overlaps and 0 pairs closer than
  2 px;
- the label layer reports hidden alerts: 0;
- computed font sizes: smallest 12 px;
- a PNG crop around the most isolated drone counts friendly-blue pixels (at least 57 on every map
  scene), so no zoom shrinks a drone to a dot.

The reference scenes are not the only evidence: a sweep over the whole run (120 ticks) counts hidden
alerts with the cover fallback and without it (0 against 10). "0 hidden" holds for scenes with no
selection: a selection lowers unrelated labels by 2 priority points, and a dimmed alert does not
cover symbols.

A third test counts text changes over 5 s of 16× playback at the badge tier and the near tier: the
clock within 4 Hz, every other figure, label and badge within 2 Hz. It requires changes to happen,
so it cannot pass vacuously.

**The audit.** The `readability-auditor` agent runs the suites, opens every screenshot and gives a
verdict per rule. On `81c6a86` it passed seven rules and failed two: the Truth ghost had no halo
(rule 2), and seven label pairs touched with no ground between them (rule 4). The suite had measured
neither: it counted strict overlaps, not gaps, and no contrast test covered the ghost over an
ellipse's fill. Three fixes followed: the ghost's halo, the 2 px gap, and a HUD breakdown for the
five-second test (below), each with a test that now measures what the audit saw. A scoped re-audit
on `3a86943` passed rules 2 and 4. The later fix wave changed UI edge cases and was not re-audited;
the automated suite gave the same figures at `da2e3a6`.

**The five-second test** (spec §9 validation) is scripted: the earliest tick from 05:00 on with
exactly one unheld track, tick 4,200.
- *How many vehicles are held?* The HUD's custody figure: `● 10/12 held`.
- *Which one is in trouble?* The unheld track carries an amber mark and an amber `unheld` label.
  Amber is not unique to it: stale tracks ramp to the same amber, so the answer relies on the mark
  and the word.

The first audit answered blind from the screenshot and matched (10 held, T12.28). It also noticed
the HUD was two short while the map flagged one track. The other vehicle has no operator track, so
the Picture lens cannot show it. The HUD now says so: `1 unheld · 1 untracked`, where "untracked"
is a floor, since the station cannot tell a duplicate track from a second vehicle
([`custodyBreakdown`](../../web/src/ui/hudMath.ts#L133)). The re-audit matched too, but not blind.

**Performance, measured the same way.** Frame time and interaction response come from a headed
browser on real hardware; headless Chromium renders in software.
- **Frame time.** With vertical sync, the interval between frames equals the display's refresh
  interval whenever frames keep up, so the probe also runs with vsync off to see the frame's own
  cost: p95 0.60 ms, against 2.89 ms with vsync on a 359 Hz display.
- **Interaction response** is timed from the input event to the first paint showing its effect:
  select 4.29 ms, lens switch 4.09 ms, command 3.80 ms (medians of five, within 100 ms). The
  scrub takes 153.00 ms (§10).
- **The throttle check.** A browser window that loses the foreground is throttled, and its numbers
  are the environment's, not the app's. The probe compares the frame interval during playback with
  the page's own at rest, and fails a run where playback is more than 1.5× slower or the page's
  visibility changed.

---

## 9. Numbers to know

| Quantity | Value | Source |
|---|---|---|
| Symbol cell, stroke, halo | 40 px, 2 px, 2 px | `symbolGeometry.ts`, `lineWidths.ts` |
| Label pool, obstacle capacity, places | 320; 1,041 (1,025 marks and 16 chrome boxes); 8, the previous one first | `labelSolver.ts` |
| Label gap, cover priority | 2 px; 6 | `labelSolver.ts` |
| Label tiers | far > 16 m/px; middle 5–16; near ≤ 5 | `labels.ts` |
| Label priorities | selected 10, high 8, alert 6, pending area 5, held 4, area/station 3, search 2, ghost 1 | `labels.ts` |
| Figure rates | HUD clock 4 Hz; every other figure 2 Hz (`FIGURE_HZ`) | `clock.ts`, `rates.ts` |
| Focus dimming | 40 %, in one frame (no fade) | `palette.ts`, `focus.ts` |
| Coverage wash | 0.025; full within 5 s, none by 120 s | `terrainMaterial.ts` |
| Reference scenes; overlaps; pairs under 2 px; hidden alerts | 45; 0; 0; 0 | `@readability` |
| Hidden-alert sweep, 120 ticks | 0 with the cover fallback, 10 at 9 ticks without | `@readability` |
| Records with a slot option, search rounds, seeds 1–3 | 118,399 of 133,282 (M1b: 213) | `custody_quality` |
| Native tick, Valley Watch (M1) | 1,267.10 and 1,297.80 µs (M1b: 799.36 µs) | release note |
| WASM tick, Node; slowest 100-tick window | 1.4404 ms; 1.9283 ms (budget 3 ms) | `wasm-tick.mjs` |
| Frame p95 uncapped, full view | 0.60 ms | `perf-m1c-uncapped.json` |
| Click to paint, medians: select, lens, command, scrub | 4.29 / 4.09 / 3.80 / 153.00 ms | `perf-m1c.json` |
| Snapshot interval; `SNAPSHOT_FORMAT` | 100 ticks; 4 | `session.ts`; `sim.rs` |
| Drawn vertices; pending match | 0.01 m; within 1e-6 m | `intent.ts` |
| Valley Watch custody, seeds 1–20 | mean 0.828374652777778 (unchanged from M1b) | `skein check-custody` |

---

## 10. Where it breaks and what comes next

- **Scrub latency.** A scrub restores a snapshot and re-simulates up to 99 ticks: 153.00 ms
  median against a 100 ms budget. M1d shows the nearest snapshot at once, then settles on the exact
  tick, and adds look-ahead snapshots so seeking ahead of playback stops re-simulating thousands of
  ticks.
- **The Picture lens is not purely the station's.** Drone activity and custody links come from the
  drones' own state there and in Truth. They agree with what the station received on the ideal
  channel, and M2's losses will separate them.
- **High priority depends on identities agreeing.** Where drones name a vehicle differently, the
  second custodian may never come, or another vehicle may get two slots. The panel shows the
  shortfall; M2's identity design fixes it.
- **A watch area cannot be removed.** Only seeking back before it and branching takes it away;
  removal needs a way to select an area and a new input (M1d).
- **Unpruned alternatives cost native tick time**: 790.61 µs before the commit that added them and
  1,275.05 µs after it, +61 % in one round of Task 16's alternating benches. The record is exact at
  decision time, which a query-time recompute could not guarantee. If the budget tightens (500
  drones, phones), the candidates are scoring the passed-over options every other round, or caching
  forecasts across the round.
- **Greedy labels are not optimal.** They can hide a label that a global solver would fit. Priority
  order makes that acceptable: among labels competing for the same space, the lower priority hides,
  and alerts cover symbols rather than hide.
- **No coverage tint in the Picture lens**, because the station keeps no coverage grid.
- **The viewed drone's position is truth in M1** (perfect navigation, spec §6.9). M4's drift makes
  View as Dnn show the drone where it believes it is.

---

## 11. Questions to be able to answer

<details><summary><b>1. Why screen-space symbols instead of 3D models?</b></summary>

A 3D model shrinks with distance and disappears on a zoomed-out map; an operator needs every drone
visible at every zoom. Spec §9 rule 2 fixes the pixel size and shows altitude with a stalk and a
number. The vertex shader adds each corner's offset in clip space multiplied by `clip.w`, so the
perspective divide leaves exactly `size` pixels at any depth.
</details>

<details><summary><b>2. How do you draw hundreds of symbols in one draw call, with a halo and a separate attention colour?</b></summary>

Every symbol is baked once into a texture atlas, and each instance carries its anchor, atlas cell,
tint, size and alpha. The atlas uses its three colour channels as three masks: the frame in red
(drawn in the tint), the halo in green (drawn in the background colour at 85 %), the attention mark
in blue (drawn amber). The fragment shader mixes them, so one instanced mesh draws everything.
</details>

<details><summary><b>3. Walk through the label solver. Why greedy, why priority order, why try the previous slot first?</b></summary>

Labels go in falling priority. Each tries the slot it held last frame, then the other seven (eight
places in all), and takes the first that stays on screen, clears other symbols and keeps 2 px from
every placed label, leader and piece of chrome; a far slot also needs a clear leader path. A 64 px
bucket grid makes each test local. Optimal placement is NP-hard, and greedy in priority order means
that where labels compete for the same space, the lower priority hides. Trying the previous slot
first is hysteresis: without it, labels flip sides as the camera moves.
</details>

<details><summary><b>4. What does the label solver cost per frame, and how do you know it does not allocate?</b></summary>

At most eight slot tests per label per pass (sixteen for an alert over its two passes), each reading
the boxes listed in the few buckets the slot touches; in the worst case, with the bucket pool
exhausted, every stored box. Every buffer is a typed array sized once (320 labels, 1,041 obstacles,
a shared bucket pool), and the insertion sort works in place. A unit test counts DOM writes: zero
for an identical frame. The frame-level measurement with the full view is the uncapped p95 in the
release note.
</details>

<details><summary><b>5. An alert label has nowhere to go. What happens?</b></summary>

A label of priority 6 or more that finds none of its eight places free tries them all again, this
time allowed over symbols, never over a label, a leader or the stage chrome. So an alert can cover a
drone's frame but does not hide behind another label. It can still hide if all eight collide with
labels or chrome, and the layer reports that in `data-hidden-high`. Over a 120-tick sweep the
fallback took hidden alerts from 10 to 0. One scope: under a selection, unrelated labels drop 2
priority points, so a dimmed alert does not cover.
</details>

<details><summary><b>6. Your overlap test passed, and the audit still failed rule 4. How?</b></summary>

The test counted strict overlap: boxes sharing an edge do not overlap. Two 78 %-opaque pills side by
side, with no ground between them, read as one dark block, and the auditor found seven such pairs
by scanning pixels. The fix stores every placed box grown by 2 px, so the same strict test enforces
a gap; the suite now measures each pair's gap and asserts none is under 2 px. The lesson: test the
property the reader perceives (separation), not the one the code finds convenient (intersection).
</details>

<details><summary><b>7. What is a lens here, and how do you know View as D12 shows only what D12 knows?</b></summary>

A lens names whose knowledge is on screen. View as D12 draws only the engine's drone query, which
reads only that drone's perception, claims, activity, intent and position, plus its coverage grid.
The browser swaps the query into the display frame once, before any layer draws, and most layers
draw whatever the frame holds. A test fills the other sources (the station's tracks, fleet and
links, the drone layer, true vehicles, the station's event log, the operator's pending inputs) with
sentinel values and checks none reaches what the layers read; the same inputs under Picture do
leak, so the test can fail. The few lens-specific layers (ghosts and error lines, the coverage wash,
the footprint, the watch areas) draw only what the frame holds or are covered by the sentinel test
and the lens smoke test.
</details>

<details><summary><b>8. Why is the ground station drawn under View as? Isn't that the station's knowledge?</b></summary>

Its position is scenario data every drone holds in its `LocalView` (`MissionPublic`), like the
mission areas, the roads and the terrain. Drawing public data leaks nothing. What would leak is the
station's picture: its tracks, fleet and links, which the sentinel test shows View as does not read.
</details>

<details><summary><b>9. Why do drones in the Picture lens sit slightly off their true positions?</b></summary>

Because the Picture lens shows what the ground station knows: each drone's last heartbeat,
dead-reckoned with the heartbeat's velocity. True poses belong to the Truth lens (spec §4.3). The
test keeps the dead-reckoned position within 5 m of the drone after 35 ticks of Test Ridges.
</details>

<details><summary><b>10. Why record the options a drone passed over, and why compute them every round rather than on request?</b></summary>

"Why did it do that?" needs the alternatives, and M1b's pruned search rarely scored them. Computing
them in the round explains the decision with the knowledge the drone had when it made it; a
query-time recompute would use later knowledge and could contradict the choice. The cost was
measured commit by commit: the native tick rose from 790.61 to 1,275.05 µs (+61 %) at the commit
that added them, and the WASM tick stays inside its 3 ms budget. The owner chose it.
</details>

<details><summary><b>11. Why does the record need a `chosen` index?</b></summary>

Because the option carried out is often not the top score: a custodian keeps its slot through 10 %
hysteresis, and a searcher keeps its goal until another cell scores 1.5× higher. Marking the top row
would misstate the decision exactly when hysteresis is at work. It can also be empty, when a
custodian's rebid scored 0, and the panel says so.
</details>

<details><summary><b>12. How do you keep the TypeScript types from drifting from the Rust ones?</b></summary>

Three layers:
- Rust writes JSON fixtures from real values, and a test fails if the committed fixtures are stale.
- Exhaustive `match`es make a new variant uncompilable until someone adds its arm beside the
  samples, which prompts a sample; nothing enforces the sample itself (a parked review item).
- Every fixture must decode to exactly its JSON, so a field the mirror drops fails; strict decoders
  reject a shape mismatch with the field's path; and a smoke test round-trips a drone view and
  inputs through the real WASM build.
</details>

<details><summary><b>13. Walk an operator's "high priority" from the key press to a second drone arriving.</b></summary>

1. `H` sends `SetTrackPriority`; the worker asks the engine whether it would take it. The engine
   refuses a track the operator picture no longer holds (one just renamed, say), and the view shows
   why; otherwise it schedules the input for the next tick.
2. The station applies it to its versioned intent, raises the version and broadcasts the intent.
3. The next tick each drone keeps the newer version from the station. A drone that knows the track
   under the station's identity raises its priority to at least 2, so it has two slots, and some
   drone wins the second one through the normal auction. Unlike CBBA's shared task list, each drone
   counts the slots from its own estimate and its own copy of the intent.
4. The panel showed `Pending…` until the event log recorded the station applying that input, then
   `custodians N of 2`, in amber until the second custodian arrives.
</details>

<details><summary><b>14. The operator sets high priority and no second drone ever comes. Why, and what does the operator see?</b></summary>

Most likely the drones know the vehicle under a different identity than the station's: identities
are per node and can diverge (M1b's collisions), and drones match high priority by identity. The
Crossing parity case shows it: high priority on (2, 5) changed no drone's behaviour, and the test
asserts it. The same matching can go the other way, giving two slots to a different vehicle that a
drone knows under the station's identity. The operator sees `custodians 1 of 2` in amber on the
track panel, so the missing custodian is not silent. The fix, resolving claims and intent across
identities, is M2's.
</details>

<details><summary><b>15. Why broadcast the whole intent with a version instead of each change?</b></summary>

Keep-the-newest-version is idempotent and order-independent. Duplicates, reordering and late copies
are harmless, and a drone that missed messages catches up with the next one. Deltas would need
ordered, reliable delivery, which M2's radio will not give. The catch for M2: the station broadcasts
only when the intent changes, so a lossy channel also needs a rebroadcast or version gossip.
</details>

<details><summary><b>16. What does "pending" mean, and why is it only one tick long?</b></summary>

An input is pending until the event log shows the ground station applied that input: its own
content, at or after its scheduled tick. The station applies inputs directly, so in M1 that is the
tick it was scheduled for, one tick of playback. It is not a timer, and another input's event does
not clear it. An input the station would drop is refused up front; the one silent case left is a
track the picture drops on the very tick the input applies. The drones' receipt is a different
state, "applied at the station, not yet acknowledged by the drones", from each drone's
`intent_version`; M2's partitions will delay that one.
</details>

<details><summary><b>17. Some drawn areas stayed pending for ever. What was wrong?</b></summary>

The view matched the pending input to its event exactly, and the event's numbers had been through
the engine's JSON parser. `serde_json` without `float_roundtrip` reads a 17-digit decimal as one
integer divided by a power of ten, which can land one unit in the last place off:
`1008.6588373062195` came back as `1008.6588373062197`. The fix rounds drawn vertices to the
centimetre, which that parse reads exactly, and matches within a micrometre. Enabling
`float_roundtrip` would have changed how every scenario is read, which could move digests and the
parity baseline. Lessons: never compare floats that crossed a serialization boundary with `===`, and
pin the premise with a test on the real parser.
</details>

<details><summary><b>18. How can an operator input survive seek and replay exactly?</b></summary>

The input log is part of the session, and inputs are simulation state: scheduled for a tick,
applied in step order, held in the station's and brains' intent, snapshotted and digested. A seek
restores a snapshot and re-simulates, which replays the same inputs. Parity checks it natively and
in WASM, and a test shows a restored run equals the direct one and differs from a run without the
inputs.
</details>

<details><summary><b>19. What happens if the operator seeks back and issues a new input?</b></summary>

If the tick is behind the simulated horizon, the timeline branches: the recorded future after it is
discarded, including later inputs, snapshots and events, the event strip truncates to the new
horizon, and a notice says so. At the horizon nothing is discarded and no branch is made, so an
input still pending there stays. A refused input is checked before the branch, so it cannot discard
anything; an input for a tick after the run's end is refused.
</details>

<details><summary><b>20. Why are the timeline's events not simulation state?</b></summary>

Nothing in the simulation reads them; they are derived from the picture's changes and custody wins
for display. Keeping them out of the state keeps snapshots and digests smaller, and a restored run
regenerates them identically (tested). The worker's log keeps each tick once however often a seek
re-simulates it.
</details>

<details><summary><b>21. How do you switch from a top-down map to 3D without the picture jumping?</b></summary>

Pivot on the ground at the focus, and start the perspective camera 100 km out with a narrow field of
view that gives the map's metres per pixel at the focus. From there perspective barely shows, so the
first 3D frame matches the map; distance and field of view then close to 45° together (a dolly
zoom). The return ends the same way, so the cut to the orthographic camera is invisible. A test
projects ground points through both cameras at the switch and requires them within half a pixel.
</details>

<details><summary><b>22. One frame-time run gives the display's refresh interval and another well under a millisecond. Which is right?</b></summary>

Both, measuring different things. With vertical sync, frames wait for the display, so the interval
is the refresh interval whenever frames keep up; a p95 at that interval means at least 95 % of
frames kept up. It does not mean every frame did: the worst frame in the measured run took 8.30 ms,
about three refresh intervals at 359 Hz. With vsync off, the interval is the frame's own cost. The
first answers "does it keep up", the second "by how much".
</details>

<details><summary><b>23. How is readability tested? What about contrast?</b></summary>

Overlap and gaps are computed in a real browser from the boxes of the labels the app placed, in 45
reference scenes and a 120-tick sweep, not from a model of the solver. Contrast is computed from the
palette tokens with WCAG relative luminance (text 4.5:1, symbols 3:1 against halo and terrain), a
test enforces that colours are written only in the palette and the CSS `:root`, and the canvas draws
without tone mapping, so the tokens are what renders. The rest (colour meaning, motion, the
five-second test) an audit agent judges from screenshots, and only its spot measurements check
contrast on rendered pixels. There is no axe check on the running app yet; adding it is an owner
decision for M1d.
</details>

<details><summary><b>24. What is the weakest part of M1c?</b></summary>

- The scrub misses its 100 ms budget, and seeking ahead of simulated time misses 500 ms (M1d).
- High priority depends on drones agreeing on a track's identity, which they do not always do (M2).
- The Picture lens still takes drone activity and custody links from drone state rather than from
  what the station received (M2).
- A watch area cannot be removed once placed (M1d).
- The unpruned alternatives made the native tick slower than M1b's: 1,267.10 against 799.36 µs.
</details>

---

## 12. Try it

```bash
# The engine side: records, intent, events, frames and queries
cargo test -p skein-autonomy --test custody --test intent
cargo test -p skein-engine --lib
# What records hold on Valley Watch (M1), seeds 1–3 (reported, not gated)
cargo test --release -p skein-engine --test custody_quality -- --ignored --nocapture
# Each operator input changes its parity run (the Valley Watch one is ignored by default)
cargo test --release -p skein-engine --lib parity_inputs -- --include-ignored
# The web side: solver, text, lenses, HUD, contract, readability on tokens
cd web && npx vitest run && cd ..
# The app, and the opt-in browser suites (they run against `npm run preview`)
cd web && npm run wasm && npm run dev
cd web && npm run wasm && npm run build && READABILITY=1 npx playwright test --grep @readability
cd web && npm run wasm && npm run build && PERF=1 npx playwright test --grep @perf --headed
```

In the app: select a custodian and read its Why?; press `2` for truth and `3` to view as it; press
`W` to draw a watch area and watch searchers re-route; select a track and press `H`.

**Break it on purpose.** In `web/src/ui/labelSolver.ts`, set `LABEL_GAP_PX` to 0 and run
`npx vitest run src/ui/labelSolver.test.ts`: the gap tests fail, and the reference scenes would
again pass while pills touch. In `web/src/scene/frameCache.ts`, make `displayFrame` call
`updateFrameCache` for every lens and run `npx vitest run src/scene/viewLens.test.ts`: the sentinel
test fails.

---

## 13. Further reading

- MIL-STD-2525D, *Joint Military Symbology* (frame shapes by affiliation and dimension).
- Christensen, Marks, Shieber, "An empirical study of algorithms for point-feature label
  placement", *ACM Transactions on Graphics* 14(3), 1995 (greedy and local-search placement).
- W3C, *Web Content Accessibility Guidelines 2.1*, success criteria 1.4.3 and 1.4.11 (contrast).
- web.dev, "RAIL" and "Interaction to Next Paint" (the response budgets of spec §8.2).
- D. Goldberg, "What every computer scientist should know about floating-point arithmetic",
  *ACM Computing Surveys* 23(1), 1991 (why a decimal that crosses a parser can change).
- H.-L. Choi, L. Brunet, J. P. How, "Consensus-Based Decentralized Auctions for Robust Task
  Allocation", *IEEE Transactions on Robotics* 25(4), 2009 (the auction whose decisions the panel
  explains; it assumes a task list all agents share, which per-drone slot counts depart from, §7).

---

## Since this note

Since v0.3.2 a drone reads a teammate's claim by position, so every run is another run, and what
this note cites was made again or found again on that code
([design note](../specs/2026-11-24-identity-under-scarcity.md)).

| The note says | Where | The file says now | File | Last held at |
|---|---|---|---|---|
| In the Crossing parity case, high priority on track (2, 5) changes no drone's behaviour, and the test asserts it | §7, "Where identity bites"; §11, question 14 | The input names track (1, 2), since `04192a4`: at the rule's tuned constants an order on (2, 5) names no track of the picture and is not applied. The test asserts the other side of the same limit. All six drones hold a confirmed track under (1, 2). The order gives that name a second slot, drone 2 takes one at tick 1,008 and drone 1 holds one too, their estimates of the track never within 400 m of each other: two vehicles under one name. The drones behave differently with the order than without it | `scenarios/inputs/crossing-parity.json`; `crossing_parity_inputs_change_the_digest_and_do_what_they_are_for` in `crates/skein-engine/src/sim/tests.rs` | `d6ce1ee`, the last commit before claims carry position (`1f68ee0`). `6f6e9b2` changed the test and `04192a4` the input |
| Valley Watch custody, seeds 1–20: mean 0.828374652777778 | §9's table | 0.83568125. It was 0.8329614583333333 after M2a's keep-station | `docs/perf/m2b/custody.json`, `mean`; `docs/perf/m2a/keep-station.json` has the two earlier means as its `before` and `after` | `60c71d3`, in `keep-station.json` still, as its `before` |
