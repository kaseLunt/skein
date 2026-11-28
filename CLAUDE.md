# Skein — working instructions

Skein is a browser-based C2 interface over a decentralized drone team in a contested
reconnaissance mission. Spec: `docs/specs/2026-09-24-skein-design.md`. Status: `docs/roadmap.md`.

## Non-negotiables
- Content boundary: sensing, tracking, comms, coordination and human supervision only. No
  weapons, targeting-for-engagement, effectors or damage models. Vehicles have unknown affiliation.
- Every change visibly alters the demo or its measurements, or is required by one that does.
- `skein-autonomy` depends only on `skein-model`. Decision code never sees world truth.
- Determinism in model/autonomy/engine: only `+ − × ÷ sqrt` on f64; transcendentals via `libm`;
  no `mul_add`, `powi`, float `%`, HashMap/HashSet, wall clock, threads, I/O or globals.
  Randomness only via `skein_model::rng::draw` (world) or `LocalView::rng()` (agents).
  Clippy (`clippy.toml`) bans the platform math, clocks, env and hash collections it can express;
  float `%` and the rest (threads, I/O, globals, the randomness rule) are enforced by review.
- Native and WASM digests must match (`bash tools/parity/parity.sh`). Never loosen the check.
- No dependency beyond the spec's list (§10) and the M0 plan's approved tooling without owner approval.

## Conventions
- Rust 1.93, edition 2024. Web: React 19, TypeScript, React Three Fiber, zustand.
- Engine uses ENU meters; three.js maps (e, n, u) → (x = e, y = u, z = −n). Headings are
  clockwise from north.
- Tests: algorithm unit tests, property tests, behavior scenarios, parity. Byte-exact
  comparisons only for parity and replay.
- Conventional commits, staged by file name. No Co-Authored-By trailers.
- README and release-note claims cite a test or a measurement in the repository.
- Each milestone adds a study note in `docs/study/` modeled on `m1a-sense-and-track.md`: the idea,
  key equations, tuning, measured results, limits, and questions a reviewer would ask, with answers.

## Commands
- `cargo test --workspace` · `cargo clippy --workspace --all-targets -- -D warnings` · `cargo fmt --all`
- `python tools/check_boundary.py` — information boundary between crates
- `bash tools/parity/parity.sh` — native vs WASM digest parity
- `bash tools/metrics/summaries.sh` — regenerate the committed per-scenario metrics (CI runs `--check`)
- `./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100` — Ridge Handoff
- `./target/release/skein handoff --ridge-height 350 --seeds 100 --min 0` — tall-ridge diagnostic (not gated)
- `./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80`
- `./target/release/skein check-identity --scenario scenarios/valley-watch.json --seeds 20 [--first N] [--out FILE]` — v0.3.2's count against the truth, each seed and the means: duplicate custody (M2 spec §13), drones on duty beyond a vehicle's slots, vehicles with no drone on duty, names on two vehicles; it reports and gates nothing (`check-custody` and `handoff` take `--first N` too)
- `./target/release/skein check-contact --scenario scenarios/cut-off.json --seeds 20` — Cut Off's silence and recovery
- `./target/release/skein check-mast --scenario scenarios/far-valleys.json --seeds 20` — Far Valleys' group out before the mast's raise and heard within 5 s after
- `./target/release/skein check-intent --scenario scenarios/cut-off.json --inputs scenarios/inputs/cut-off-order.json --seeds 34 --max-p90 1` — an order given during Cut Off's cut reaches every cut-off drone after the heal (M2c)
- `./target/release/skein check-reconnect --scenario scenarios/stranded.json --seeds 100 --inputs scenarios/inputs/stranded-order.json --max-median 20 --max-p90 26` — Stranded's team heard again by a climb and never cut off again (M2c); without the bounds it prints the baseline; `--helpers none` and `--altitudes default` give its reported arms in `docs/perf/m2c/`
- `./target/release/skein coverage-map --scenario scenarios/far-valleys.json --out FILE` — the station's reach before and after the mast (`--cells true` adds each cell's margin)
- `./target/release/skein check-interference --scenario scenarios/valley-watch-contested.json --seeds 20 --require-activation true` — M2b's measured-region gate, requiring a detected activation in every seed; use `valley-watch-radio.json` and omit `--require-activation true` for the quiet arm
- `./target/release/skein probe-jammers --scenario scenarios/valley-watch-contested.json --powers 1,10 --out FILE` — source placement and power comparison at 250 m and 400 m AGL
- `node tools/metrics/comms-episodes.mjs scenarios/valley-watch-contested.json 15 --out docs/perf/m2b/comms-episodes-seed15.json` — station-observed causes of each degraded-custodian alarm edge (`--check` verifies the committed report; after parity)
- `./target/release/skein bench-links --scenario scenarios/valley-watch.json` and `node tools/perf/bench-links.mjs scenarios/valley-watch.json` — link-budget cost (after parity)
- Arm flags on `run`, `digest`, `check-custody`, `check-identity`, `check-interference` and `check-reconnect`: `--channel ideal|radio`, `--mast off`, `--cuts off`, `--jammers off`, `--helpers none|climb`, `--altitudes default`, `--allocation central`, `--fallback solo|none` (under `--allocation central`), `--drones N` — a paired arm of a radio scenario; `--allocation` and `--fallback` are v0.3's comparison arms, the station assigning custody, and no committed scenario selects them; `--drones N` runs the scenario with a fleet of N; `run` also takes `--team-watch true`, which adds what the team itself watches and the drone-time with no live order
- `./target/release/skein custody-series --scenario scenarios/cut-off.json --seed 1 --out FILE --svg FILE` — custody per 10 s and its chart
- `./target/release/skein export-run --scenario FILE --seed N --out FILE.jsonl [--every K] [--ticks N] [--inputs FILE] [ARM]` — the run export for the independent verifier (format: the cleanroom package's EXPORT-FORMAT.md, not in this repo)
- `node tools/metrics/arms.mjs [--check]` — the paired arms in `docs/perf/m2a/arms.json`; `node tools/metrics/arms-m2c.mjs [--check]` — M2c's in `docs/perf/m2c/arms.json` (CI runs its `--check`); `node --test 'tools/metrics/*.test.mjs'` — their readings' tests
- `node tools/metrics/why-decentralized.mjs [--check|--sample|--derived|--chart]` — v0.3's four-arm study in `docs/perf/why-decentralized/` (`sweep.json` and three charts): with no flag or `--check` it makes all 3,360 runs again, about two hours; `--sample` reruns two steps on two seeds and recomputes every derived figure and the charts' bytes (CI runs it); `--derived` is the part that needs no run. Its design, its four addenda and the fourth reading as read: `docs/specs/2026-11-22-why-decentralized.md`. Change an arm and every arm runs again, read by a rule committed before the run; `sweep-first.*`, `sweep-second.json` and `sweep-third.json` are superseded readings and are never regenerated
- `node tools/metrics/scarce-fleet.mjs --pilot|--behaviour [--check]` — v0.3.1's pilot (the decentralized team's watch at four fleet sizes, seeds 101–110) and its count of each arm's duties, in `docs/perf/scarce-fleet/`; `--derived` needs no run. Since v0.3.2 the committed pilot and count are readings of code that no longer exists: `--check` refuses to run, and `--pilot` or `--behaviour` without it would overwrite them, so **do not** run either. With no flag it would run the study, 2,880 runs: **do not**, until the design note's addendum (`docs/specs/2026-11-23-scarce-fleet.md`) is followed by a second one that defines the family again on a new pilot
- `node tools/metrics/identity.mjs --verify|--check|--after FILE|--gate AFTER.json` — v0.3.2's identity count in `docs/perf/identity/before.json`, seven cells of Valley Watch read before claims carry position, and the eight-row gate that pairs an "after" with it (`docs/specs/2026-11-24-identity-under-scarcity.md`, its addenda); beside row 7 the gate prints, with no rule, the transfers from a claim under another name. `--verify` needs no run; `--check` makes the 140 runs again and holds only while the code is the commit the file names. With no flag it rewrites the "before": **do not**, once the auction has changed; its tests pin the file's SHA-256
- `node tools/metrics/identity-tuning.mjs --verify|--points S,M,G...|--radio|--verify-radio|--contested|--verify-contested` — the grid the identity rule's three constants were chosen on, in `docs/perf/identity/tuning.json` (Valley Watch's two tuning cells, fifty drones on seeds 21–40 and twelve on 201–220; no seed of the gate's), a probe of the rule on the radio channel in `radio-probe.json`, and one with the jammers on in `contested-probe.json` (its "before" half is of the code before the rule, so `--contested` cannot make it again: **do not**). `--verify`, `--verify-radio` and `--verify-contested` need no run, and CI runs the three; `--points` runs the named points again on the code as it stands and sets each beside the file, writing nothing. With no flag it runs the grid again, about half an hour, and rewrites the file: **do not**, it is the reading the constants were chosen on, made on the commit it names
- `./target/release/skein bench --scenario scenarios/valley-watch-radio.json --warm-up 3000 --ticks 300 --drones 200` — the scale probe at steady state, after an untimed warm-up
- `node tools/perf/wasm-tick-best.mjs --out FILE SCENARIO...` — the WASM tick as the best of five runs with the machine's load beside it, gated at 3.0 ms (M2c; `docs/perf/m2c/measurements.md`)
- `node tools/perf/wasm-tick.mjs scenarios/valley-watch-contested.json` — M2b's WASM tick with the source on, snapshot size and the CONTACT, RADIO_LINK and MESH layers' bytes (after parity; whole-run and source-active means reported separately)
- `node tools/metrics/area-pull.mjs scenarios/valley-watch.json` — the engine's search scores and drones per area (after parity)
- `cargo run --release -p skein-cli -- web-fixtures --out web/src/transport/fixtures` — the web contract
- `node tools/tour/scenes.mjs [--check|--step N]` — the tour's five scenes, each found by the premise the tool states, on seeds 1 to 20 of the step's scenario, written to `docs/perf/tour/scenes.json`, which `web/src/guide/steps.test.ts` holds the steps' captions to (after parity; about two minutes). `--check` fails when a scene has moved: run it after any change of behaviour, then follow the new record in `web/src/guide/steps.ts` and `figures.ts`; `node --test tools/tour/scenes.test.mjs` holds the record to its premises with no run. CI's `parity` job runs both, after the parity script
- `node tools/tour/identity-takes.mjs [SCENARIO] [--seeds A-B]` — the scan behind the smoke suite's selected-track test: each numbered track that takes, by a rename, an identity another number held before it, and how that number left it (after parity; 20 seeds of Cut Off in about four minutes)
- `cd web && npm run wasm && npm run dev` — app at http://localhost:5190
- `cd web && npm run wasm && npm test && npm run build && npm run smoke` (`SKEIN_BASE=skein npm run build` builds for a site under `/skein/`; `/` without it)
- `cd web && npm run wasm && npm run build && CAPTURE=1 npx playwright test --grep @capture --workers=1` — screenshots in `web/captures/m1c/`, `m1d/`, `m1-5/` (M1.5d's `d-*` shots among them, with the five-second pair `d-five-seconds-0100` and `-0510`; one worker: side by side, long seeks time out)
- `cd web && npm run wasm && npm run build && CAPTURE=1 npx playwright test e2e/capture-m2a.spec.ts --workers=1` — M2a's screenshots in `web/captures/m2a/`: OD26's contested five-second scene (`m2a-five-seconds-cut-off-*`, its answers in `m2a-five-seconds.json`), Far Valleys before and after the raise, the station's card, Truth with Comms
- `cd web && npm run wasm && npm run build && READABILITY=1 npx playwright test --grep @readability --workers=1` — spec §9 reference scenes, the Imagery scenes and the MIL-STD-1472H block (reported; one pair gated); `web/captures/readability/results.json` holds the figures
- The three gated suites above (`CAPTURE=1`, the M2a captures, `READABILITY=1`) pin moments of runs as they were at their milestones and are not in CI. Since v0.3.2 every run is another run: on 2026-11-28, 15 of their 72 tests failed, 13 on a moment or a count that moved and 2 on panel rows that had changed before (in no committed file; the roadmap lists finding them again). Their committed outputs are records: do not overwrite them from a run of today's code
- `cd web && npm run wasm && npm run build && PERF=1 npx playwright test --grep @perf --headed` — the §8.2 probe on this desktop
- `cd web && npm run wasm && npm run build && MEDIA=1 npx playwright test e2e/capture-readme.spec.ts --workers=1` — the README's five pictures, written to `docs/media/` (four palette PNGs and `cut-and-heal.gif`, about ten minutes): each test holds the page to what the picture's alt text says before it writes the file, so when one fails the alt text in `README.md` and the assertion are rewritten together
- `?probe=1` on the app (`?probe=light` on a phone; `?coverWait=<s>` bounds its waits) runs the §8.2 probe on any machine; `node tools/perf/probe-table.mjs docs/perf/m1-5/*.json` prints the budgets (M1's in `docs/perf/m1/`, M2a's Cut Off runs in `docs/perf/m2a-ui/`). A timed run needs a quiet machine and the interference guard in `docs/perf/m1-5/measurements.md`
- URL flags for tests and devices: `?lookahead=0` turns the look-ahead off; `?snapshotBudget=<MiB>` sets the snapshot budget (8–64); `?lens=truth` opens in Truth, `?comms=1` turns the Comms layer on, `?at=<s>` seeks to that simulated second and stays paused there (Space or Play plays on); the probe plays from it: `?scenario=/cut-off.json&seed=1&at=360` is OD26's contested scene; `?tour=<n>` (1–5) opens the guide's tour at step n, in that step's own scene
- `cd web && npx playwright test e2e/a11y.spec.ts --no-deps` — axe contrast on the running app
- `python tools/terrain/build_tile.py --help` — terrain tiles
- `python tools/terrain/build_tile.py --imagery scenarios/tiles/valley-of-fire/tile.json` — the Imagery drape: four gray JPEGs and `imagery.json` beside the tile (network; its tests run offline)

## UI work
Follow spec §9 readability rules: color only for meaning, screen-space symbols, the tactical map
as the default view, no label overlap. Review agents (spec §11) are in `.claude/agents/`.
