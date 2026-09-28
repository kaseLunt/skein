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
  key equations, tuning, measured results, limits, and interview questions with answers.

## Commands
- `cargo test --workspace` · `cargo clippy --workspace --all-targets -- -D warnings` · `cargo fmt --all`
- `python tools/check_boundary.py` — information boundary between crates
- `bash tools/parity/parity.sh` — native vs WASM digest parity
- `bash tools/metrics/summaries.sh` — regenerate the committed per-scenario metrics (CI runs `--check`)
- `./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100` — Ridge Handoff
- `./target/release/skein handoff --ridge-height 350 --seeds 100 --min 0` — tall-ridge diagnostic (not gated)
- `./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80`
- `node tools/perf/wasm-tick.mjs scenarios/valley-watch.json` — WASM tick and snapshot size (after parity)
- `cargo run --release -p skein-cli -- web-fixtures --out web/src/transport/fixtures` — the web contract
- `cd web && npm run wasm && npm run dev` — app at http://localhost:5190
- `cd web && npm run wasm && npm test && npm run build && npm run smoke`
- `cd web && npm run wasm && npm run build && CAPTURE=1 npx playwright test --grep @capture` — screenshots in `web/captures/m1c/`
- `cd web && npm run wasm && npm run build && READABILITY=1 npx playwright test --grep @readability` — spec §9 reference scenes
- `cd web && npm run wasm && npm run build && PERF=1 npx playwright test --grep @perf --headed` — frame time and interaction response
- `python tools/terrain/build_tile.py --help` — terrain tiles

## UI work
Follow spec §9 readability rules: color only for meaning, screen-space symbols, the tactical map
as the default view, no label overlap. Review agents (spec §11) are in `.claude/agents/`.
