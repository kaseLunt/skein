# Skein roadmap

Status: **M1 Custody — in progress: M1a Sense and track complete; M1b Search and custody next** ·
[System design](specs/2026-09-24-skein-design.md) · [M0 plan](plans/2026-09-24-m0-foundations.md) ·
[M0 release note](releases/m0.md) · [M1a plan](plans/2026-09-24-m1a-sense-and-track.md) ·
[M1a release note](releases/m1a.md) · [M1a study note](study/m1a-sense-and-track.md)

Every milestone ships a hosted, working demo, a one-page release note and a study note that
explains its mechanisms for interview preparation. Each later milestone gets its own short spec
when the previous one is nearly done; this table keeps all of them in view until then.

| # | Milestone | Headline visible result | Status | Foundations already laid for it |
|---|---|---|---|---|
| M0 | Foundations | Real terrain, 50 drones and 12 vehicles from the Rust engine in the browser; native and WASM produce identical results | Complete | — |
| M1 | Custody | Search, detect and hold moving vehicles; uncertainty ellipses; anticipatory handoff before ridges; operator picture vs truth | In progress (M1a: sensing, tracking, fusion, operator picture) | M0: autonomy trait and `LocalView`, terrain line of sight, public road graph, heartbeat-built fleet picture |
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
- Seek ahead of simulated time misses the 500 ms budget since M1a (see the M1a release note): fix in M1c
  with look-ahead snapshots, or earlier.
