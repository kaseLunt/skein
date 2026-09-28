# Skein roadmap

Status: **M1 Custody — in progress: M1a Sense and track, M1b Search and custody and M1c Operator
view complete; M1d Release next** ·
[System design](specs/2026-09-24-skein-design.md) · [M0 plan](plans/2026-09-24-m0-foundations.md) ·
[M0 release note](releases/m0.md) · [M1a plan](plans/2026-09-24-m1a-sense-and-track.md) ·
[M1a release note](releases/m1a.md) · [M1a study note](study/m1a-sense-and-track.md) ·
[M1b plan](plans/2026-09-24-m1b-search-and-custody.md) · [M1b release note](releases/m1b.md) ·
[M1b study note](study/m1b-search-and-custody.md) · [M1c plan](plans/2026-09-26-m1c-operator-view.md) ·
[M1c release note](releases/m1c.md) · [M1c study note](study/m1c-operator-view.md)

Every milestone ships a hosted, working demo, a one-page release note and a study note that
explains its mechanisms for interview preparation. Each later milestone gets its own short spec
when the previous one is nearly done; this table keeps all of them in view until then.

| # | Milestone | Headline visible result | Status | Foundations already laid for it |
|---|---|---|---|---|
| M0 | Foundations | Real terrain, 50 drones and 12 vehicles from the Rust engine in the browser; native and WASM produce identical results | Complete | — |
| M1 | Custody | Search, detect and hold moving vehicles; uncertainty ellipses; anticipatory handoff before ridges; operator picture vs truth | In progress (M1a: sensing, tracking, fusion, operator picture; M1b: search, custody auction, anticipatory handoff, custody links; M1c: operator view, lenses, "Why?" panel, operator inputs, readability checks; M1d: release) | M0: autonomy trait and `LocalView`, terrain line of sight, public road graph, heartbeat-built fleet picture |
| M2 | Contested | RF mesh with terrain blocking and jamming; partitions; relays form, including a tethered relay mast over the ground station; tracks age; operator orders pend | — | M0: all information travels as messages through a swappable channel; the ground station is a node; line-of-sight cost measured. M1c: operator intent is a versioned message the station broadcasts whole; position-matched custody links and events |
| M3 | Command | Operator draws intent, sets the autonomy dial and answers escalations; guided opening; share links | — | M0: typed, tick-stamped, replayable operator inputs; exact seek; timeline branch rule. M1c: engine-validated inputs (`checkInput`), the draw tool, the timeline's branch notice |
| M4 | Attrition | A realistic unarmed fleet — quadcopters, nano multirotors, hand-launched and catapult-launched fixed-wing, VTOL hybrids and small helicopters (spec §5.3) — with drone loss, GPS-denied drift, scouts vs relays, energy and return, allocation repair | — | M0: navigation state separate from truth; per-scenario drone parameters; clearance metric; `DroneBrain` enum for per-type policies. M1c: symbol frames built by affiliation; the drone query reports the navigation solution |
| M5 | Evidence | Monte Carlo, fair baselines (central with fallback, independent), disruption sweep with crossover, fleet-mix comparison, replay verification, tamper demonstration | — | M0: counter-based randomness for matched worlds, headless CLI summaries, state digests, brain enum for swappable policies |
| M6 | Voice | Plain-language tasking produces a typed task the operator confirms | — | M0: operator inputs as a JSON contract across the engine boundary. M1c: generated contract fixtures and strict decoders |
| M7 | Cinematic | Lighting, atmosphere, an airframe model per platform class, effects, 45 s trailer. **Application-ready release** | — | M0: renderer isolated in `web/src/scene`; display-rate interpolation. M1c: one display frame per render, screen-space sprites, pure camera poses, palette tokens |
| M8 | Optional | Wildfire scenario; multi-operator server mode; Lattice-style export | — | M0: `SimTransport` seam; versioned scenario format |

## Open owner decisions

- ~~Terrain tile for M0~~ — decided: `valley-of-fire` (Valley of Fire, NV).
- ~~GitHub repository creation and CI activation~~ — decided: private repository `kaseLunt/skein`; CI green on PR #1.
- First public URL: at the end of M1d.
- Seek ahead of simulated time misses the 500 ms budget since M1a, snapshots are 1,114,015 bytes,
  and M1c's scrub misses the 100 ms response budget (see the M1c release note): fix in M1d with
  look-ahead snapshots that are also thinned.
- ~~Axe contrast checks on the running app (spec §8.1)~~ — decided by the owner on 2026-09-27: M1d
  adds `@axe-core/playwright` (listed in spec §10) and runs it on the running app. M1c checks
  contrast from the palette tokens; on rendered pixels only the readability auditor's spot
  measurements checked it.
- A bundled font: M1d decides after the cold visitor's run whether to self-host Inter.
- ~~M1b owner decisions~~ — decided at the M1b plan review (2026-09-25):
  - Custody counts a vehicle only while an operator track holds it with a contributing measurement at
    most 5 s old: freshness plus accuracy against truth, never the track's own covariance.
  - The Valley Watch custody threshold is 0.80 (the plan's baseline: mean of seeds 1–20 minus two
    standard errors, rounded down).
  - Drone flight values stay as planned, sourced from Blue UAS-cleared aircraft only (Skydio X10D,
    Parrot ANAFI USA).
  - Ridge Handoff is judged by continuous custodian view on the 150 m ridge; the handoff count and a
    350 m tall-ridge diagnostic are reported, not gated.
- ~~M1c owner decisions~~ — the controller's recommendations, confirmed by the owner on 2026-09-26:
  - The Valley Watch custody threshold stays 0.80 (the shipped code's 20-seed baseline would give
    0.81 by the same formula; M1c leaves the mean unchanged).
  - Decision records carry the unpruned alternatives, computed in every allocation round, at the
    native tick cost the M1c release note measures.
  - No bundled font in M1c.
  - M1c ships with the scrub response over its 100 ms budget; M1d fixes it.
  - `@react-three/drei` is removed (no code used it).
  - High priority against identity divergence: the identity design stays in M2, with the radio mesh.
    M1c's mitigation is that the failure is not silent: the track panel shows `custodians N of M` in
    amber when a track has fewer custodians than slots.
  - Plan departure 5 (drone activity and custody links from drone state under the Picture lens): M2
    makes activity station knowledge, an engine change.
  - Mission-area outlines stay prominent (3:1 or more against the lit terrain, no fill) in M1c; M1d
    revisits them together with the area fill.
- ~~Identity collisions (the M1b named limit)~~ — M2, with the radio mesh and relays (controller
  ruling, 2026-09-26).
- ~~Transit-aware positioning for tall ridges (the M1b named limit)~~ — M5 or later (controller
  ruling, 2026-09-26).
- ~~Removing a watch area (final review of M1c)~~ — a named limit in M1c, built in M1d: removal
  needs a way to select an area and a new input; until then, seeking back and branching is the only
  way (controller ruling, confirmed by the owner on 2026-09-27).

## Next plan: M1d Release

M1c split the M1 work in two (controller ruling, 2026-09-26): M1c built the operator view; M1d
makes it releasable. It gets its own plan after M1c merges. Deployment and the first public URL
remain the owner's decision at the end of M1d.

**Goal.** Every §8.2 budget is measured on the three reference machines and met or recorded as
missed. Seeking meets its budget. A cold visitor passes the five-second test. The README, the
architecture diagram and the "About the model" panel explain the system, each claim citing a test
or a measurement. A Vercel preview configuration exists. The M1 release note checks every §13 exit
criterion against its evidence.

Outline, about nine tasks:
1. **Seek.** Look-ahead snapshots while playing, thinned with distance from the playhead, so a seek
   ahead of playback meets 500 ms; the scrubber shows the nearest snapshot at once and settles on the
   exact tick after (M1c: the scrub misses 100 ms). Measure the worker's snapshot memory per session
   against the phone budget.
2. **Snapshot size.** Shrink the coverage grids that dominate the 1.1 MB snapshot, measured
   (`wasm-tick.mjs` `snapshotBytes`, and parity).
3. **The missing §8.2 probes.** `perf.spec.ts` unchanged on a mid-range laptop with integrated
   graphics and on a phone; engine state to screen at 1×; largest contentful paint and layout shift;
   time to interactive on the laptop, with the two costs the desktop hides (the per-frame copy of
   the event list, the label layer's text measurement). Axe contrast checks on the running app
  (`@axe-core/playwright`, owner decision 2026-09-27).
4. **"About the model" panel.** The §6.9 simplifications, the custody rule and the information
   boundary, each citing its test, opened from the HUD like the keys overlay. With it, removing a
   watch area: selecting an area, and a new input the station applies.
5. **README.** A GIF captured from a pinned scene, one architecture diagram (engine, worker, frame
   cache, lenses), claims that cite tests or measurements.
6. **Vercel preview configuration** and a documented local preview command; nothing deploys. The
   test hooks (`window.__skein*`) are gated out of production builds before any public URL.
7. **The cold-visitor run** against the local preview URL, with the five-second test (spec §13);
   every finding fixed or recorded.
8. **Readability re-audit and the open design items**, after the fixes:
   - the font decision;
   - mission-area prominence together with the area fill;
   - whether the station merges coverage for a Picture-lens tint, or the spec drops it;
   - badge hysteresis (world-anchored buckets) and the drones left unlabelled at the middle tier;
     the branch notice as stage chrome; the five-second scene's overlapping `T12.26` and `T12.28`
     symbols; the playback state shown at the end of the run; the refusal notices' wording; the
     draw tool's end-of-run check while an outline is open (the run can end mid-outline, since
     drawing does not pause playback); the other small review items in the M1c release note.
9. **The M1 release note and study note**: the §13 exit criteria line by line with their evidence,
   and the budgets on all three machines.

**Carried from M1c to later milestones:**
- M2: identity collisions, with high priority resolved across identities, the one-round lag after a
  station rename, and the custody-link residual; the Picture lens's drone activity from what the
  station received; intent under loss, with a rebroadcast or version gossip and the drones'
  acknowledgement of each version; an enforced fixture guard as the message types grow.
- M1d or M3: a per-track NIS history.
- M3: validating a snapshot's pending inputs when it is loaded, before share links load sessions.
- M4: the drone query's position from the drone's own navigation state.
- M5: transit-aware positioning (or later); the evaluator's in-area weighting for operator areas.

**Owner gates:** the first public URL; the font asset if the cold visitor's run calls for it.
