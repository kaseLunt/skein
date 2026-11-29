# The guide: a welcome card, a five-step tour, and About

Status: design for v0.1, the first public cut. Short on purpose; the code is the detail.

## Why

A first-time visitor lands on a professional console with no explanation. Three cold-visitor runs each missed part
of "what am I looking at" in the first five seconds. The app already holds every scene the story needs, each
reachable by a URL (`?scenario=…&seed=…&at=…&lens=…&comms=1`). The guide puts those scenes in order and says what
to watch.

## What a visitor gets

1. **A welcome card** on a bare visit (no start parameters in the URL, not dismissed before). Not a modal: the
   simulation plays behind it. It says in one sentence what Skein is, names the three things on screen (blue
   frames are drones, yellow are tracked vehicles, the count at the top is vehicles held), and offers
   **Take the tour (5 min)** and **Explore on my own**. A footer line: simulated data; sensing, tracking and
   communications only. The length is computed from the steps (`tourSeconds`): about 200 s of playback at each
   step's speed, 80 s to read each step's last caption and the one the run holds on, and five loads of about 7 s
   (3 to 9 s each on the desktop it was built on).
2. **A tour of five steps**, one per north-star moment as built today. Each step opens its scene, sets the lens,
   layer, selection and speed, plays, and shows a caption that changes as simulated time passes. Back, Next and
   Exit are always there. The last step ends on a closing card: explore, other scenarios, About, the source.
3. **About**: what the model is, what is simulated and what is not, the limits, the content boundary, data and
   font credits, and links. Opened from the card's head. The tool rail has room for one more button at
   1366 × 630, and that one is Guide, so About is two presses from the rail.
4. **A way back**: a Guide button at the tool rail's foot (beside Keys) and the `G` key reopen the card.

## The steps

Scenes and facts come from committed tests and measurements; the implementer confirms each on screen and may
move a start time by a few seconds so the moment reads well. A step that cannot be shown honestly is reported,
not faked.

| # | Title | Scene | What the captions say |
|---|---|---|---|
| 1 | Held at a glance | Valley Watch, seed 1, from T+05:33 at 2×, Picture. The count reads 11/12 from there with no dip, and the twelfth vehicle is found at T+06:19 | 50 drones search five areas and hold custody of moving vehicles. The count is vehicles held by a fresh track. Lists on the left, anything is clickable. |
| 2 | Hand off before losing sight | Valley Watch, seed 9, from T+04:22 at 1×, D47 selected, the map framed on the two drones and the vehicle. D47 has held T018 for 45 s; D28, which had no claim on it, takes it at tick 2772; D47 is outbid at 2773, predicting the loss 12 s ahead, and watches until 2778, when D28 has reported; D28 holds it for 75 s more and the count stays 9/12. The run pauses on 2773, every time playback reaches it, so the half second can be read; then D28 is selected. Chosen by a search of every custody scenario over seeds 1 to 20 for a transfer ahead of a predicted loss of sight between a drone that had held the vehicle for 20 s and one that had not: Valley Watch has five in 20 seeds, Crossing and Ridge Handoff none. Crossing seed 6, used first, is a second drone's claim on a vehicle already held, not a transfer | A drone that predicts losing sight of its vehicle is outbid by another, says so on its card, and keeps watching until the newcomer reports. The row in the list names both for one tick, then the newcomer; the count never dips. Such transfers are rare on purpose: following the vehicle cut custody transfers from 3,921 to 1,193 over 20 seeds. |
| 3 | Jammed | Valley Watch (contested), seed 1, from T+04:48 at 1×, source on at T+05:00 | Links degrade; drones report what their own radios measure; the station draws the region it has evidence for. Then Truth: the source and its footprint, which the operator's picture never receives. |
| 4 | Cut off, still working | Cut Off, seed 1, from T+04:15 at 4×, the cut at T+05:00 to T+07:00. The cut is two minutes of the run, so this step plays fastest and its captions between the cut and the heal are the shortest | Fifteen drones fall silent and are shown as last heard, grouped. They keep working on the intent they hold. Heard again within a second of the heal. |
| 5 | Cut off by terrain, back by itself | Stranded, seed 1, with its order (the scenario's input log, carried in the step's address), from T+00:17 at 1×, the map framed on the team and the Orders panel open; the run holds on the order at T+00:28; Truth with D3 selected from T+00:29; the picture again, nothing selected, from T+00:37.8; at 8× from T+00:49.8; at 1× and D3 selected from T+01:32.8 | Six drones behind a ridge are cut off and an order goes out with nobody to hear it: received by 0 of 6. In Truth one drone climbs, which the picture cannot know. Then the station hears it: the chevron, RELAY, the team back through it, the order received by all 6. The team finds its vehicles, played fast, and the step ends on 3/3 held with the relay's card, which gives the drone's own account of its climb. The design is `2026-11-21-heal-console.md`. Far Valleys and its mast stay among the closing card's scenes. |

Pacing rule: every caption but a step's last stays on screen for at least its words at three a second plus two
seconds, in real time at the step's speed; a caption the run holds on waits for the visitor. A step's speed and its
caption times follow from that and from the run: a caption that names a moment starts on it. A unit test holds the
rule over every caption. The card says what Space does (it pauses, and plays on).

While a step's scene is simulated to its start, three to nine seconds, the card says so and shows no caption:
the status strip reads a run that has barely begun, which a caption's figures would contradict.

Wording rules: plain sentences, no jargon a newcomer would not know, every figure from a committed measurement.
Nothing claims what is not built, and nothing denies what is: v0.2's engine sends an instruction again until every
drone has it and, in Stranded, climbs to relay, while the console shows neither yet. About says exactly that, and a
unit test holds the sentence to its premises (the two gates' baselines, the one scenario that sets the climb, and a
contract that carries no receipt and no climb). Stranded is in no step and not on the closing card.

A caption may change the view as well as the words: the lens, the Comms layer or the selection, for "then Truth"
and "then select a drone". What the visitor changed is left alone unless a caption changes that same thing.

## How it works

- **Steps are data** (`web/src/guide/steps.ts`): scenario, seed, start second, lens, comms, speed, an optional
  selection, an optional frame (the ground the map is fitted to, beside the card; a caption may name another) and
  captions keyed by simulated second. A unit test checks every step against the committed scenarios (file exists, start inside the run,
  caption times in order), and every figure a caption gives against the file it comes from; a figure only the
  run can give (a count, a row, a clock time) is listed in `figures.ts` and read off the running app by the
  browser test at the caption's first tick and its last.
- **One step is one page load.** The app starts one session per load, so Next and Back navigate to the step's URL
  with `tour=<n>` added. `tour` joins the documented start parameters. A step's URL without `tour` is the same
  scene with no card, so every step is also a share link. `?tour=<n>` alone is a short link to that step: the
  address is rewritten to the step's own URL before the session reads it.
- **The site may live under a sub-path** (a project page at `/skein/`). Every URL the guide builds starts from
  the page's own path, and a `?scenario=` value is a file under the app's base, never another origin.
- **After the session starts**, the guide applies what the URL cannot carry: the selection, the speed, and play.
- **Dismissal is remembered** in `localStorage`, read and written inside try/catch; the app works without it.
- **The card is chrome over the stage**, not part of the layout: it does not move the map, the lists or the
  strip, and labels may pass under it while it is open, as they do under a dialog. It is keyboard reachable,
  announced as a region, and passes the axe contrast check. Esc collapses it.
- **Existing tests keep their premise.** The browser suites start with the welcome dismissed (one Playwright
  `storageState` or init script for all projects), so no existing scene changes. New tests: the welcome appears
  on a bare first visit and not after dismissal or with start parameters; the tour's five steps each load, show
  their first caption and their scene's headline figure; Back, Next and Exit; `G`; About opens and closes with
  the focus returned; axe on the card and on About.

## Not in this slice

A scenario switcher in the status strip, an in-app session restart (steps reload the page), narration or sound,
and analytics.

## Addendum, 2026-11-28: the scenes since a claim is read by position

Since v0.3.2 a drone reads a teammate's claim by position (`2026-11-24-identity-under-scarcity.md`), so every run
is another run, and the moments the table above names moved or left their runs. What each step teaches is as the
table has it. Its scene is now the one a stated premise finds: `tools/tour/scenes.mjs` writes each step's premise
in terms of the engine's record, searches seeds 1 to 20 of the step's scenario in order over a run's first eight
minutes, and writes what it finds to `docs/perf/tour/scenes.json`; the steps' unit test holds every caption that
names a moment to that file, and `node tools/tour/scenes.mjs --check` fails when a scene has moved again.

| # | Scene now | What moved |
|---|---|---|
| 1 | Valley Watch, seed 7, from T+07:14 at 1×, Picture. The count reads 11/12 from tick 4,298 with no dip, the twelfth vehicle's track is confirmed at tick 4,570 (T+07:37), and the count stands at 12/12 through tick 5,050, past the end of the step | Seed 1 still finds its twelfth vehicle, at tick 3,866, and confirms a duplicate track 6.5 s later: its count reads 13/12 · duplicates from tick 3,932 until the two are merged at 3,944. No count the captions do not teach may be on screen while the step is read, so the premise asks that 12/12 stand to the end of the step, the last caption read, and seed 7 is the first of seeds 1 to 20 that meets it. The step plays at 1×, not 2× |
| 2 | Valley Watch, seed 5, from T+04:26 at 1×, D19 selected, the map framed on the two drones and the vehicle. D19 has held T017 for 45 s; D35, which had no claim on it, takes it at tick 2,775 and the station's row names both from 2,776; D19 is outbid at 2,781, predicting the loss 18 s ahead, and watches until 2,786, when D35 has reported; D35 holds it on, and the count reads 11/12 from before the step opens to tick 2,915, past the caption that says so. The run pauses on 2,781; D35 is selected from T+04:48.6 | Seed 9 has no such handover left: no custody event between ticks 2,556 and 2,900, and T018 is confirmed only at 5,166. Seed 5 is the first of seeds 1 to 20 with a transfer ahead of a predicted loss of sight between a drone that had held the vehicle for 20 s and one that had not, with all its captions say standing as long as they are read. The first caption no longer reads the row, which names both drones for the half second before the hold |
| 3 | Valley Watch (contested), seed 1, from T+04:48 at 1×, the source on at T+05:00 and the station's first measured cell at tick 3,021 | Nothing: the same scene at the same times |
| 4 | Cut Off, seed 1, from T+04:15 at 4×, the cut at T+05:00 to T+07:00; all fifteen silent at tick 3,049 and heard again at 4,209 | The times are the same. The count no longer rises at the heal: the twelfth track is confirmed at T+06:36.1, during the cut, and twelve are held before it ends. The last caption reads a row instead: D37, one of the fifteen, has held T009 since T+02:09 by its own record; the station gave the track to others while it was silent, and on the tick the last of the fifteen is heard the row reads held · D37 again |
| 5 | Stranded, seed 1, with its order, from T+00:17 at 1×; the run holds on the order at T+00:28; Truth with D3 selected from T+00:32.7; the picture again, nothing selected, from T+00:43.8; at 8× from T+00:55.8; at 1× and D3 selected from T+01:28.9 | The climb is 3.7 s later and the station hears the climber 6.0 s later; its count of the order is whole at T+00:51.0, where it was T+00:41.0. No track is lost: T001 is unheld while the team is out and held again when it is heard, so the 8× caption names no lost vehicle. The team's three vehicles are in the count by T+00:52.7; then two tracks on one vehicle are merged three times, the count reading 2/3 for a second or two each time, and the 8× caption plays that stretch. The step ends on the first tick from which the count reads 3/3 for half a minute |

The tour is still five minutes by `tourSeconds`: 195 s of playback, 98 s to read each step's last caption and the
two the run holds on, and five loads of about 7 s (8.5, 5.8, 8.8, 8.6 and 0.3 s on the desktop the steps were timed
on), 328 s in all.

### Later the same day: step 2 ends where its count ends, and what a load takes

Two things changed after the addendum above was written. Its words stay as they were.

- **Step 2's count.** The step said "the count stayed at 11/12 held" and then played on for 32.7 s after its
  handover, under two more captions. At tick 2,916, three seconds after that caption left, the station's links show
  T007 with no custodian for one tick, and the strip reads 10/12 held · 1 unheld. Step 1's rule, that no count the
  captions do not teach is on screen while the step plays, had not been applied to step 2. `tools/tour/scenes.mjs`
  now states it for the steps whose captions say what the count reads, 1, 2 and 5, and says why steps 3 and 4 are
  not bound by it. On seed 5 the count stands to tick 2,915. Asked to stand for the 33 s the step played, the search
  finds no scene on any seed of 1 to 20. So the scene is unmoved and the step is shorter: its last two captions are
  one, on which the run stops at tick 2,886 (T+04:48.6) with D35 selected, 29 ticks before the count moves. The step
  is four captions, two of them holds. The merged caption says what the two said in fewer words, to fit the card.
- **What a load takes.** Since the merge with `main` each step opens from a checkpoint of the engine's state at its
  start (`web/tour/step-*.bin`, `tools/tour/build-checkpoints.mjs`): 2.0, 1.8, 2.0, 2.0 and 1.5 s on the same
  desktop, the median of three loads each. Step 1's checkpoint was first built for the scene the step had left, seed
  1 from T+06:03; the page refused it and simulated as before. It is built for seed 7 now, a test holds the
  builder's table to the steps, and CI builds all five again and compares them byte for byte.

The tour is still five minutes by `tourSeconds`: 184 s of playback, 106 s of reading and five loads of 2 s, 300 s in
all.
