# Skein roadmap

Status: **M1 Custody — in progress: M1a Sense and track and M1b Search and custody complete; M1c
Operator view and release next** ·
[System design](specs/2026-09-24-skein-design.md) · [M0 plan](plans/2026-09-24-m0-foundations.md) ·
[M0 release note](releases/m0.md) · [M1a plan](plans/2026-09-24-m1a-sense-and-track.md) ·
[M1a release note](releases/m1a.md) · [M1a study note](study/m1a-sense-and-track.md) ·
[M1b plan](plans/2026-09-24-m1b-search-and-custody.md) · [M1b release note](releases/m1b.md) ·
[M1b study note](study/m1b-search-and-custody.md)

Every milestone ships a hosted, working demo, a one-page release note and a study note that
explains its mechanisms for interview preparation. Each later milestone gets its own short spec
when the previous one is nearly done; this table keeps all of them in view until then.

| # | Milestone | Headline visible result | Status | Foundations already laid for it |
|---|---|---|---|---|
| M0 | Foundations | Real terrain, 50 drones and 12 vehicles from the Rust engine in the browser; native and WASM produce identical results | Complete | — |
| M1 | Custody | Search, detect and hold moving vehicles; uncertainty ellipses; anticipatory handoff before ridges; operator picture vs truth | In progress (M1a: sensing, tracking, fusion, operator picture; M1b: search, custody auction, anticipatory handoff, custody links) | M0: autonomy trait and `LocalView`, terrain line of sight, public road graph, heartbeat-built fleet picture |
| M2 | Contested | RF mesh with terrain blocking and jamming; partitions; relays form, including a tethered relay mast over the ground station; tracks age; operator orders pend | — | M0: all information travels as messages through a swappable channel; the ground station is a node; line-of-sight cost measured |
| M3 | Command | Operator draws intent, sets the autonomy dial and answers escalations; guided opening; share links | — | M0: typed, tick-stamped, replayable operator inputs; exact seek; timeline branch rule |
| M4 | Attrition | A realistic unarmed fleet — quadcopters, nano multirotors, hand-launched and catapult-launched fixed-wing, VTOL hybrids and small helicopters (spec §5.3) — with drone loss, GPS-denied drift, scouts vs relays, energy and return, allocation repair | — | M0: navigation state separate from truth; per-scenario drone parameters; clearance metric; `DroneBrain` enum for per-type policies |
| M5 | Evidence | Monte Carlo, fair baselines (central with fallback, independent), disruption sweep with crossover, fleet-mix comparison, replay verification, tamper demonstration | — | M0: counter-based randomness for matched worlds, headless CLI summaries, state digests, brain enum for swappable policies |
| M6 | Voice | Plain-language tasking produces a typed task the operator confirms | — | M0: operator inputs as a JSON contract across the engine boundary |
| M7 | Cinematic | Lighting, atmosphere, an airframe model per platform class, effects, 45 s trailer. **Application-ready release** | — | M0: renderer isolated in `web/src/scene`; display-rate interpolation |
| M8 | Optional | Wildfire scenario; multi-operator server mode; Lattice-style export | — | M0: `SimTransport` seam; versioned scenario format |

## Open owner decisions

- ~~Terrain tile for M0~~ — decided: `valley-of-fire` (Valley of Fire, NV).
- ~~GitHub repository creation and CI activation~~ — decided: private repository `kaseLunt/skein`; CI green on PR #1.
- First public URL (at the M1 release).
- Seek ahead of simulated time misses the 500 ms budget since M1a, and M1b's snapshots are 1,111,624
  bytes (see the M1b release note): fix in M1c with look-ahead snapshots that are also thinned.
- ~~M1b owner decisions~~ — decided at the M1b plan review (2026-09-25):
  - Custody counts a vehicle only while an operator track holds it with a contributing measurement at
    most 5 s old: freshness plus accuracy against truth, never the track's own covariance.
  - The Valley Watch custody threshold is 0.80 (the plan's baseline: mean of seeds 1–20 minus two
    standard errors, rounded down).
  - Drone flight values stay as planned, sourced from Blue UAS-cleared aircraft only (Skydio X10D,
    Parrot ANAFI USA).
  - Ridge Handoff is judged by continuous custodian view on the 150 m ridge; the handoff count and a
    350 m tall-ridge diagnostic are reported, not gated.
- Valley Watch custody threshold: keep 0.80 or raise it to 0.81. The shipped code's 20-seed baseline
  gives 0.8104 by the same formula (see the M1b release note).
- Transit-aware positioning for tall ridges (the M1b named limit): M1c or M5.
