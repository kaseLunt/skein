# OD26's five-second scene in the contested world: Cut Off at T+06:00

OD26 moves the five-second test's "trouble" to the contested world. Under keep-station, Valley Watch shows nothing in
trouble at T+01:00 or at T+05:10 (`docs/perf/m1-5/d-five-seconds.json` reads "nothing flagged" at both). So the scene that
answers "which one is in trouble" is a silent group: Cut Off, a minute into its cut. This file fixes the scene and the
answers the screen gives. The cold visitor's run of it is the plan's close-out (OD30, Task 14, Step 6).

## The scene

| | |
|---|---|
| World | Cut Off, seed 1 (`scenarios/cut-off.json`: 50 drones and 12 vehicles; D36–D50 cut off by script from 300 to 420 s) |
| Moment | T+06:00, tick 3600, a minute into the cut |
| View | 1600 × 900, Picture, nothing selected, Relief, the default framing (15.4 m/px, the middle label tier) |
| URL (U14) | `/?scenario=/cut-off.json&seed=1&at=360`: it seeks to T+06:00 and stays paused there, on this scene, until Space or the Play control plays on (M2a Task 17) |
| Capture | `@capture m2a-five-seconds-cut-off` in `web/e2e/capture-m2a.spec.ts`: `m2a-five-seconds-cut-off-1600.png`, with `-1366` (1366 × 768) and `-1366x630` beside it, in `web/captures/m2a/` (git ignores the folder) |
| Answers | `web/captures/m2a/m2a-five-seconds.json`, written by that capture from the app at tick 3600, before any visit |

The capture opens the world through the same `openAt` as M1.5c's captures: paused, `?lookahead=0`, at the fixed session
start `?epoch=2026-09-30T13:59:50Z` (so the DTG reads `301405Z SEP 26`), then still. It checks the outline and the labels
before its shot and reads the answers after it, as M1.5d's `d-five-seconds` does.

The answers below are from three runs that read the same: on `ab1c8a6`, on `5d45350`, and on the review's fix round
(Task 13, 2026-10-13), each with this task's test files.
- `5d45350` is the grouped drones' label rank, which changes nothing at this scene's middle and far tiers.
- The fix round measures the outline as drawn (below).

## The three answers (design §1, criterion 2)

| Question | What the screen says at T+06:00 |
|---|---|
| How many vehicles are held | The strip's custody figure: `10/12 held · 2 untracked` |
| Which one is in trouble | A silent group: D36–D50, 15 drones out of contact for a minute. The map shows `15 OUT` over `LAST 1:00` and each member's outline bead. The strip shows `Mesh 35/50 · 1 group out` in amber, its tooltip `35 of 50 drones heard · 1 group out of contact · longest silent 1:01`. The Drones list's first group is `Out of contact 15`. Beside it, one loss: T006 (below). |
| Where the swarm is working | The areas with three or more drones inside, from the Areas list: Highway corridor, North road, Northwest spur |

### Which one is in trouble, in full

- **The silent group.** Its label on the map reads `15 OUT` over `LAST 1:00`. Its members are D36 to D50, the cut's
  nodes, all silent (CONTACT's `contact` 1), and no custody link reaches any of them.
- **The Drones list's first group** is `Out of contact 15`. Its rows run `D36 1:00 · searching 250 m AGL` through
  `D50 1:01 · searching 250 m AGL`. D37, D38, D39 and D48 read `holding`, the rest `searching`. (Read again in the final
  fix wave, after the rows' copy fix: they read `last 1:00 · was searching` before, cut to `was s…` at every width.)
- **The Tracks list's first Needs-attention row** is `T006 lost 0:30`.
- **The queue, in its order:**
  1. `lost:6:3299`, alert, active: T006 lost at T+05:29, no measurement for 30 s, last measured `11S QA 2269 3334` at
     T+04:59, last held by D33.
  2. `silent:42:3298`, attention, active: `D36-D50`, T+05:29, `out of contact for 1:00 · 15 drones`.
  3. `custody:6:3158`, attention, ended: T006, unheld for 0:14.
  4. `stale:6:3098`, attention, ended: T006, not measured for 0:30.

  The bell counts 2 unacknowledged, its worst level the loss.
- **The loss, beside the silent group** (M1.5c Task 8's real case): T006, dropped at tick 3,299 (T+05:29). Its hollow red
  square stands at its last measured position until tick 3,898, labeled `T006` over `LOST · LAST MEASURED T+04:59`. Its
  row is unacknowledged when the scene loads.

The longest silence reads `1:00` or `1:01` (the controller's carry 1). The cut runs from 300 s, so at 360 s a member's
last heartbeat is about a minute old:
- the group label's `LAST 1:00` (its newest heartbeat);
- the Mesh tooltip's `longest silent 1:01` (MESH's `longest_silent_s`, 61.1 s);
- D36's card banner, `Out of contact · last 1:00 — as last heard at the station`;
- the Drones list's `last 1:00` and `last 1:01`.

The plan's `0:5x` predates this reading.

### Where the swarm is working

The Areas list counts drones inside each area: Highway corridor 33, Northwest spur 7, North road 4, Junction watch 1,
Northeast basin 0. The map's area labels at this framing carry the same figures (OD43): `Highway corridor · P2 · 33`,
`North road · P2 · 4`, `Northeast basin · P2 · 0` and `Junction watch · P1 · 1`. Northwest spur's label does not place
at the default 1600 × 900 framing, but it does at 1366 × 768 and 1366 × 630.

## The outline against X1 (the owner's choice; the controller's carry 20)

The scene must not answer "which drones are out of contact?" with an outline that takes in the ground station and the
heard fleet. Task 12c's outline is the union of 16 px discs about each member's mark and its no-contact badge's centre
(15 px right of the mark, 13 px up).

The capture measures the outline as drawn, through the test hook `window.__skeinOutlines`, which gives the layer's last
segments projected to the canvas's px. It measures four things:
- whether the station stands inside the outline (even-odd, a ray from it across the drawn segments);
- the station's distance from the nearest segment;
- the heard drones standing inside it, with each one's distance from the outline;
- how close the outline comes to any member's anchor or badge centre.

It asserts that the station is outside, and that every member's anchor and badge stand at least the pad, less 0.5 px, from
the outline (Task 13 review m-2).

| Viewport | Tier, m/px | Segments | The station | Heard drones inside (distance from the outline) | Members' least clearance |
|---|---|---|---|---|---|
| 1600 × 900 | middle, 15.4 | 369 | outside, 51.7 px from it | D7 (14.9 px), D34 (0.7 px) | 15.75 px |
| 1366 × 768 | far, 19.2 | 360 | outside, 37.5 px | D2 (6.4 px), D7 (15.1 px), D18 (1.3 px), D34 (6.9 px) | 15.76 px |
| 1366 × 630 | far, 23.3 | 339 | outside, 27.7 px | D2 (11.3 px), D7 (15.3 px), D11 (0.9 px), D18 (3.8 px), D21 (2.2 px), D30 (2.0 px), D34 (10.5 px) | 15.75 px |

- **The station stands outside the drawn outline** at all three viewports.
- **Each listed heard drone stands within one pad of a member**, so it stands in that member's bead. The design batch's
  ruling 4 allows this: "a non-member's symbol may stand on an outline, drawn over it".
- **D7 flies 13.7 m from D38**, holding T002 beside it (Task 12c's report), so no pad about D38 can leave it out.
- **The outline is beads, not a region.** It rings each member, or each knot of close members, with its badge, and draws
  no edge across open ground, so it never answers "everything in here".
- **Every member clears the outline by the pad less a chord's sagitta**: 15.75 px against 16.
- **The far-tier views put more heard drones in beads.** The pad is a fixed 16 px, so at more metres per pixel each bead
  covers more ground.
- **Outlines are drawn on the top-down tactical map only**, the default view, so this scene shows them. In 3D, and on a
  map tilted by right-drag, none is drawn (Task 13 review I-2): the badges and `15 OUT` carry the group there.

## Asserted in the same run, before each shot

- **No cluster badge reads `OUT`** at any of the three viewports (design batch Q1). The badges read `3 SEARCHING` and
  `7 SEARCHING` at 1600 × 900.
- **Each viewport places the group's label** (`15 OUT` over `LAST 1:00`) and hides no alert (`data-hidden-high` 0).
