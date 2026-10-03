# Far Valleys: how its geometry was chosen

Far Valleys (`scenarios/far-valleys.json`) is the M2a scene in which raising the station's 90 m mast changes contact
(M2 §17 item 1, the M2a exit criterion). It came out of the map `skein coverage-map` measures with the model's own loss.
This record gives the rule, the candidates the plan's search order tried and their figures, why the plan's two-team
layout fails in the running model, and the owner's choice, OD38. R3 was measured on each site's six farthest-apart
pairs of areas (see "Scope", below). Every figure below comes from one of the commands in the next section, named in
brackets.

## The commands

Build first with `cargo build --release -p skein-cli`. The Node package that C4 and C6 read is built by
`bash tools/parity/parity.sh`.

| | Command | What it gives |
|---|---|---|
| C1 | `./target/release/skein coverage-map --scenario scenarios/far-valleys.json --out docs/perf/m2a-ui/coverage-far-valleys.json` | The committed summary: the station's reach before and after the mast, and Far valley's, at +h |
| C2 | `./target/release/skein coverage-map --scenario scenarios/far-valleys.json --out target/far-valleys-cells.json --cells true` | Each 100 m cell's margin, dB, before and after the mast (Far valley's cells; the launch cell) |
| C3 | `python tools/metrics/far-valleys-search.py` | Both readings for the committed scenario, F1's two-team candidate, and the F1 and F2 searches; it writes `target/far-valleys-search/f1-candidate.json` |
| C4 | `node tools/metrics/mesh-timeline.mjs scenarios/far-valleys.json SEED --at 479` | Far Valleys' MESH row over the run: heard/N, groups out, longest silence, antenna |
| C5 | `./target/release/skein run --scenario scenarios/far-valleys.json --seed SEED [--ticks 4800] [--mast off] --out FILE` | `evaluation.mesh_contact` (drone-ticks heard over drone-ticks) and `custody_fraction`, to 480 s or the whole run, with the mast or without it |
| C6 | `node tools/metrics/mesh-timeline.mjs target/far-valleys-search/f1-candidate.json SEED --at 240,479 --links-at 479` | The two-team candidate's MESH row, and its drone links up at 479 s by the areas their ends are in |
| C7 | `./target/release/skein run --scenario target/far-valleys-search/f1-candidate.json --seed SEED --ticks 4800 --out FILE` | The two-team candidate's `mesh_contact` to 480 s |
| C8 | `cargo test -p skein-cli far_valleys` | The committed scenario's rule as tests (see "Tests" below) |

## The rule, and its two readings

The plan's design rule (Task 2, Step 3) is read at every altitude the scenario flies: its search height and its
observation tiers, here 150, 250 and 350 m AGL.
- **R1, the far valley is shadowed at 2 m:** `Far valley`'s `base_share` ≤ 0.10.
- **R2, the mast reaches it:** `Far valley`'s `mast_share` ≥ 0.95.
- **R3, no teammate bridges it:** the `Near`–`Far valley` pair's `linked_share` ≤ 0.02.
- **R4, the near team is heard on the 2 m antenna:** `Near`'s `base_share` ≥ 0.90.
- **R5, there is custody to keep:** roads cross the areas, and vehicles start in them.
- **R6, the team is heard before it goes silent:** its launch center's own cell closes at 2 m at the search altitude,
  within 1.5 km of `Far valley`.

`coverage-map` counts a link as closed when its margin, `L_max − L`, is at least `reach_margin_db`. That margin is the
radio's hysteresis h, 2 dB here. This record reads the rule two ways:
- **+h, as written.** The map exactly as `coverage-map` prints it.
- **−h, the shadow side.** The same map with every drone's transmit power raised by 2h = 4 dB in a scratch radio.
  Both budgets the map reads grow by 4 dB, since each starts with the drone's transmit power:
  - drone to station, 124 dB by default;
  - drone to drone, 120 dB.

  A link the scratch map counts as closed at +h is one whose real margin is at least −h. The radio holds such a link
  once it is up.

  C3 takes h, the drones' transmit power, their search altitude and the cell grid from each map's own JSON
  (`margin_db`, `drone_tx_dbm`, `search_agl`, `cell_m`, `cols`, `rows`), and checks that the scratch map kept h and
  raised the power by exactly 2h.

R5 is geometry, so it reads the same both ways. R6 holds at −h whenever it holds at +h, since −h is the weaker
threshold.

## Far Valleys as committed (OD38: the sparse team, F3)

- **Station:** Valley Watch's site, (5115, 5115).
- **Team:** one group of 6 drones, launched within 150 m of (9250, 7250), policy custody.
- **Area:** one, `Far valley`, the square (8400, 8400)–(10000, 10000).
- **Vehicles:** 6, starting on road edges 1 and 31.
- **Radio and mast:** radio channel, mast 90 m from 481 s, run 960 s, the default drone and radio parameters.

| Rule | +h | −h |
|---|---|---|
| Station reach, 2 m → 90 m, at 150 / 250 / 350 m [C1, C3] | 49.3 → 81.7 %, 53.6 → 90.4 %, 56.8 → 94.1 % | 50.4 → 82.8 %, 54.3 → 91.1 %, 57.2 → 94.6 % |
| R1, Far valley `base_share` at 150 / 250 / 350 m [C1, C3] | 0.000, 0.000, 0.000 | 0.000, 0.000, 0.000 |
| R2, Far valley `mast_share` [C1, C3] | 1.000, 1.000, 1.000 | 1.000, 1.000, 1.000 |
| R3, R4 | none: no near team | none |
| R5 | edges 1 and 31 lie wholly inside Far valley [C8], and the vehicles start on them; edges 1, 4, 20, 21, 25, 27, 28 and 31 cross it [C3's road list for this square] | the same |
| R6 [C2] | the launch cell (9200–9300, 7200–7300) closes at +5.8 dB at 250 m; it is 1,150 m south of Far valley | the same cell |

- **Far valley's 256 cells [C2].** The 2 m margins run from −33.9 to −17.6 dB at 150 m, from −33.7 to −16.6 dB at
  250 m and from −33.6 to −16.0 dB at 350 m, far below −h. A link that came up at launch cannot hold into the valley.
  The 90 m margins run from +7.3 to +10.5 dB at every altitude.
- **The launch island [C2].** The launch sits in a small island of cells that close at 2 m inside the mast's gain
  region. At 250 m, its cells that close at 0 dB or more read +0.1 to +5.8 dB.
- **Valley Watch's own reach.** Far Valleys keeps Valley Watch's site, so its station reach is Valley Watch's. M2 §3.3
  prints it at 0 dB, the margin `station_coverage` uses: 54.0 → 90.8 % at 250 m. At +h it reads 53.6 → 90.4 %, as
  above.

**In the engine [C4], on seeds 1, 2 and 3, the same shape each time:**
- The station hears all 6 by 1.0 s.
- The first falls silent at 25.7, 23.0 and 23.6 s, and the last at 26.6, 24.5 and 24.5 s.
- Through the raise, MESH reads **heard 0/6, groups out 1**: the strip's `Mesh 0/6 · 1 group out`. At 479 s the
  longest silence is 458.4, 461.1 and 460.5 s, so the team was last heard about 18–21 s into the run.
- The antenna reads 90 m from 481.0 s. The first drone is heard again at 481.5 s, and **all 6 by 482.0 s**, 1.0 s after
  the raise. Groups out returns to 0.
- All 6 stay heard to the end of the run.

**Contact and custody [C5]:**
- `mesh_contact` to 480 s is 0.0528, 0.0479 and 0.0483.
- Over the whole run, with the mast: 0.5247, 0.5222 and 0.5224.
- With `--mast off`: 0.0264, 0.0240 and 0.0241.
- `custody_fraction`, with the mast: 0.4920, 0.4894 and 0.4902. With `--mast off`: 0.0 on all three.

## The search the plan specified, and why its two-team layout fails

The plan's layout has two fleet groups: a near team the 2 m antenna hears, and a far team in the mast's gain region
that no teammate can reach. The search order is:
- **F1:** Valley Watch's site; if R3 fails, the fleet lowered to 150 m.
- **F2:** eight other sites.
- **F3:** a sparse team.
- **STOP** if none passes.

**Scope.** At each site and fleet, R3 was measured on the six Far × Near pairs farthest apart (`COMBOS = 6` in C3),
each square used at most once. They are taken as R3's best case: drone links here run near line of sight, so loss grows
with distance, and a closer pair links at least as often. Pairs closer together were not measured.

### F1: Valley Watch's site [C3]

**The map.** The bare site, with no areas, at +h:
- the same reach as the committed scenario;
- 2,906 cells close only after the mast at every altitude: the north half of the tile, behind a ridge just north of the
  station;
- 5,131 cells close at 2 m at every altitude: the south half.

**The candidates:**
- **Far squares:** 98. Each is 1.6 km, every cell in the gain region at every altitude, crossed by a road, with an R6
  launch cell within 1.5 km.
- **Near squares:** 383. Each is 2 km, every cell closed at 2 m, crossed by a road.

The six combinations farthest apart (7.7–8.3 km) all pass the rule at +h, but none passes at −h. The only rule that
fails is R3; R1, R2 and R4 read 0.000, 1.000 and 1.000 at both readings.

| Far | Near | Gap | R3 at +h | R3 at −h |
|---|---|---|---|---|
| (8600, 8600)–(10200, 10200) | (0, 1600)–(2000, 3600) | 8,280 m | 0.000 | 0.993 |
| (8600, 8400)–(10200, 10000) | (0, 1800)–(2000, 3800) | 8,045 m | 0.000 | 0.998 |
| (8400, 8600)–(10000, 10200) | (200, 1600)–(2200, 3600) | 7,965 m | 0.000 | 0.999 |
| (8600, 8200)–(10200, 9800) | (0, 2000)–(2000, 4000) | 7,823 m | 0.000 | 1.000 |
| (8400, 8400)–(10000, 10000) | (200, 1800)–(2200, 3800) | 7,720 m | 0.000 | 1.000 |
| (8200, 8600)–(9800, 10200) | (400, 1600)–(2400, 3600) | 7,658 m | 0.000 | 1.000 |

**F1's two-team candidate** (`target/far-valleys-search/f1-candidate.json`) is the committed scenario plus two things:
- a Near area (0, 2000)–(2000, 4000), crossed by edges 0, 3, 6, 10, 12, 15, 23, 24 and 29;
- a near team of 12 launched at the station, with start edges 10, 15, 1 and 31.

Its readings [C3]:
- **At +h:** R1 0.000, R2 1.000, R3 0.000, R4 1.000. The pair reads 0.000 at 150, 250 and 350 m. It passes.
- **At −h:** R3 reads 0.704, 1.000 and 1.000. It fails.

**The engine bridges it [C6, C7], on seeds 1, 2 and 3:**
- MESH reads **heard 18/18, groups out 0** at both 240 s and 479 s.
- `mesh_contact` to 480 s is 0.9989, 0.9989 and 0.9987.
- At 479 s, the drone links up between a drone in `Near` and a drone in `Far valley` number 50, 44 and 66. Their SINR
  runs from 11.8 to 13.8, 11.5 to 14.0 and 11.5 to 13.7 dB, all flagged weak.

A link comes up at SINR_up = 13 dB and stays up down to SINR_up − h = 11 dB (M2 §3.3, §3.4). So these links run at
margins of **−1.5 to +1.0 dB**, inside the hysteresis band. The +h reading counts that band as unlinked. Some came up
past 0 dB; the rest are held from earlier.

The teams are about 10 km apart. Free-space loss alone reaches the 120 dB drone budget at that range:
`radio::fspl_db` at 2.4 GHz is 20 log10(d / 1 km) + 100.0 dB. Between drones flying at 150 m or higher, the tile's
terrain adds too little loss to move these pairs out of the band.

**The fleet lowered to 150 m [C3].** The six farthest combinations (6.9–7.6 km apart) read R3 0.000–0.018 at +h, and
pass. At −h they read **0.859–0.984**, and fail. Lowering the custodians does not separate the teams.

### F2: the eight other sites [C3]

As written:
- (2558, 2558), (2558, 5115), (2558, 7673), (5115, 7673) and (7673, 7673) have no Far square or no Near square.
- At the other three sites, the farthest combinations fail R3 even at +h:
  - (5115, 2558): 0.551–0.903;
  - (7673, 2558): 0.693–0.895;
  - (7673, 5115): 0.641–0.848.

  At −h they all read 1.000.
- Lowered to 150 m: the same five sites have no square, and the other three read 0.527–0.938 at +h and 1.000 at −h.
- R1, R2 and R4 pass everywhere they are read. For R1 at −h, the worst is 0.035, at (5115, 2558).

No measured F2 pair passes R3 at either reading. Since these are the farthest-apart pairs, the best case above, no F2
layout is expected to pass.

## Why one margin cannot serve the whole rule

R2, R4 and R6 claim **reach**: the station hears a drone reliably. A link counted with h to spare also stays up through
the hysteresis band, so +h is the right reading for them.

R1 and R3 claim **absence**: no link at all. A link comes up at 0 dB and, once up, holds down to −h. A drone that was
heard at launch keeps its link until the margin falls below −h. The same holds for a teammate that was in range. So
absence must be read at −h.

Read at +h, R1 and R3 count the band [−h, +h) as unlinked. In this tile that band holds most of the two teams' pairs:
they sit about 10 km apart, at the drone link's edge. The rule then passed a candidate that the engine bridges the whole
time before the raise.

The committed scenario does not depend on that band:
- its valley's 2 m margins are 14 dB or more below −h;
- with no second team, R3 does not arise.

## The choice: F3 (OD38)

With the shadow side read honestly, no measured two-team layout in F1 or F2 passes, including each site's
farthest-apart pairs (the best case, "Scope" above). Far Valleys is therefore M2 §3.3's other
named case, the sparse team: the far team alone, in Valley Watch's shadow. The owner chose it as OD38: F3 at Valley
Watch's site, from the candidate above.

What it shows:
- The team is heard from launch, then falls silent as one group.
- Before the raise, the strip reads `Mesh 0/6 · 1 group out`.
- The mast brings the whole group back within about a second of the raise, and keeps it.

What it gives up:
- A heard team beside the silent one. The picture before the raise is the whole fleet out.
- A two-group fleet in a committed scene. Fleet groups (D23) stay built and tested, but Far Valleys has one group.

A richer two-team scene, a heard team beside a shadowed one, stays an option for the M7 staging work. It needs teams
that cannot reach each other: terrain that blocks drones at their altitudes, or more room than this 10 km tile gives.

## Tests

Command: `cargo test -p skein-cli far_valleys` [C8], in `crates/skein-cli/src/coverage.rs`.

**`far_valleys_keeps_its_design_rule_at_every_altitude_it_flies`** checks:
- the station's reach at +h as printed above, to the printed digit;
- that C1's committed JSON is this map: its margin, and its layer and area shares within 1e-12;
- the run the timeline was measured on: 960 s, the mast at 90 m from 481 s, 6 drones within 150 m of their launch
  point, 6 vehicles;
- one area, named `Far valley`;
- R1 and R2 as the rule writes them;
- every Far valley cell below −h at 2 m and closed with h to spare at 90 m, at every altitude;
- every start edge wholly inside Far valley (R5);
- one group, launched outside the valley and within 1.5 km of it, from a cell that closes with h to spare at the search
  altitude (R6).

**`far_valleys_team_is_heard_at_launch_then_falls_silent_in_one_group`** runs the engine:
- all 6 heard at 2 s;
- none heard at 60 s, all in one display group.

The command itself is checked too.
- **`coverage_map_writes_the_map_at_the_scenarios_own_margin_and_no_cells_unless_asked`** (`cargo test -p skein-cli
  --bin skein coverage_map`) runs `coverage-map` on a scratch copy of Far Valleys whose hysteresis is 3.5 dB. The
  written `margin_db`, layers and areas must equal `coverage_map` at 3.5 dB, with no cell margins unless `--cells true`
  is given.
- **`the_map_reads_the_scenarios_mast_and_says_what_it_read`** checks:
  - a 60 m mast gives `antenna_m` [2, 60];
  - with no mast, nothing is gained;
  - the map reports the margin, search altitude and drone transmit power it read.
