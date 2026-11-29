# Heal on the console: the climb, the relay and the order's receipt

Status: design for the console's part of v0.2. Short on purpose; the code is the detail. The engine's part is in
`docs/releases/m2c-heal.md`.

## Why

The engine can now do the thing the roadmap's fourth moment promises: a team cut off from its station climbs, is heard
again, and takes the order it missed. None of it shows. A climbed drone that relays for its team reads on the console
as a drone with no task, and an order's log line does not say who has it. A visitor cannot see the best thing the
engine does.

## What the operator sees

Everything below comes from what the ground station has: the heartbeats it received (each carries `climbed`, the intent
version the drone holds, and its guard flag) and its own radio's neighbor table. Nothing is read from the truth, and
no message, brain or decision changes.

1. **A climbed drone is marked.** A small chevron above its frame, from the `climbed` flag of its last heartbeat. The
   legend names it.
2. **The relay is named.** A drone that reports `climbed` and that the station's own radio lists is the team's relay,
   by the station's reading. Its tag and its row read RELAY where another reads CUSTODY or SEARCH, and its card says in
   one plain sentence what that means: it climbed, the station hears it directly, and it holds its place so that the
   team keeps its link. The card does not invent a reason the drone never gave.
3. **View as** a climbed drone shows its own account from its own state: that it climbed and since when, and whether
   it is the relay because the station's heartbeat names it.
4. **An order says who has it.** Each line of the orders log reads "received by n of m", from the versions the drones
   report holding, and "received by all m" when they all do. While a team is cut off the count stands still; when it
   is heard again the count completes.
The relay on the map, its label and its row is the station's reading, while View as shows the drone's own, which also
needs a teammate in hearing: where the two differ, each is shown under its own name. A heard drone's card follows M2's
D12 and reads the drone's own record, so its summary, its Task and its WHY give the drone's own account of its climb,
and the station's reading stands beside it in one line.

5. **The log's clearance guard comes from the heartbeat.** The operator's log names a drone's terrain guard when a
   heartbeat carrying the flag arrives, not on the tick the guard acts. This closes the one truth read the boundary
   review found in the log (`docs/perf/m2c/boundary-review.md`, m1).

## The tour

Step 5 becomes Stranded, the roadmap's fourth moment as built: **cut off by terrain, back by itself**. Seed 1 with the
order's input log (`scenarios/inputs/stranded-order.json`, carried in the step's address). By the gate's own reading
of that run the team is out at 24.9 s, the order is made at 28.0 s, a drone climbs at 29.0 s, the station hears the
team again at 37.8 s and every drone holds the order at 40.1 s (2026-11-25: since v0.3.2 the drone climbs at 32.7 s,
the station hears the team again at 43.8 s and every drone holds the order at 50.1 s;
`docs/perf/m2c/check-reconnect.json`, seed 1).

The story runs in about twenty seconds (2026-11-28: by the reading of 2026-11-25 above the same moments span 25.2 s,
from the team out at 24.9 s to the order on every drone at 50.1 s, where they spanned 15.2 s;
`docs/perf/m2c/check-reconnect.json`, seed 1, `episode_start_s`, `order_s` and `order_landed_s`), so the step plays at
1× and holds where there is something to read:
- the team falls silent and is shown as last heard; the order's line reads received by 0 of 6;
- in Truth, one drone is climbing, which the operator's picture cannot know yet;
- back in the operator's picture: the relay, marked and named, the team heard again, the order received by all 6;
- the relay selected: its card says what it is doing and why that keeps the team in touch.

Far Valleys and its mast leave the tour and stay among the closing card's scenes. The tour stays five steps, and its
stated length is computed as before.

Every figure a caption gives is read off the running app at the caption's first and last tick, as the guide's design
note requires. A moment that cannot be shown honestly is reported, not faked.

## How it works

- **The contract grows, the simulation does not.** The station's per-drone record and the drone's own view each gain
  the climb and the relay reading; the orders gain their receipt (`Sim::receipt`, already there). The frame carries the
  climbed flag for the symbol. No digest should move for items 1 to 4. If one does, stop and say why.
- **Item 5 moves one line of the operator's log, and nothing else.** The log is a display record kept beside the
  simulation. It is not part of the saved state or of the digest, so no digest moves, whether or not a guard acts.
  (This note first said the log was saved state and that digests would move. That was wrong: the review of the change
  found the digest of a run with guards equal with the old path and the new.)
- **Readability rules hold** (main spec §9): color only for meaning, screen-space symbols, no label overlap. The
  chevron and the RELAY tag go through the label solver and the legend like every other mark, and pass the readability
  suite and the contrast check.
- **Tests find moments by premise.** "The first tick at which the station lists a climbed drone", not a tick number,
  wherever the test allows.

## Not in this slice

A receipt badge on a watch area on the map, the alert queue's "order done" and "back in contact" rows, designed
suppression of a silent group's consequential alarms, Comms in View as, and the strip's message rate from what the
station receives. The October plan (`2026-10-21-m2c-heal-ui.md`, kept in the plans folder of the
`archive/build-history` branch since the plans left `main`, a local branch that is not on the remote) describes them; they wait.
