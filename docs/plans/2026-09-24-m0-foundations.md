# M0 Foundations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A deterministic Rust engine that flies 50 drones and drives 12 vehicles over real desert terrain, running identically natively and as WASM in a browser worker, rendered by a React Three Fiber scene with exact seek.

**Architecture:** Five Rust crates: `skein-model` (vocabulary, terrain, roads, the information-boundary types), `skein-autonomy` (decision logic; depends only on `skein-model`), `skein-engine` (world truth, kinematics, vehicles, channel, tick loop, digests, snapshots, frames), `skein-wasm` (browser facade) and `skein-cli` (headless runs, digests, benchmarks). A Vite + React + TypeScript app runs the WASM engine in a Web Worker behind a `SimTransport` interface and interpolates frames at display rate. A Python pipeline turns public-domain USGS elevation and Census roads into tiles.

**Tech Stack:** Rust 1.93.0 (edition 2024), wasm-bindgen 0.2.128 via wasm-pack, React 19, three 0.185, @react-three/fiber 9, zustand 5, Vite 8, Vitest 4, Playwright 1.61, Python 3.13 with numpy and rasterio.

**Spec:** [`docs/specs/2026-09-24-skein-design.md`](../specs/2026-09-24-skein-design.md). Read §4 (architecture), §5 (simulation core), §8 (quality), §10 (dependencies), §13 (M0 scope) before starting.

## Global Constraints

- Repository root: `C:\Users\kasel\source\repos\skein` (Windows; run shell commands in Git Bash unless noted). Line endings LF (`.gitattributes`).
- Rust toolchain `1.93.0`, edition `2024`, `resolver = "3"`, target `wasm32-unknown-unknown` for the WASM crate.
- Tick rate 10 Hz; `DT = 0.1` s. Snapshots every 100 ticks.
- Determinism (in `skein-model`, `skein-autonomy`, `skein-engine`): `f64` with only `+ − × ÷ sqrt`; `sin/cos/atan2/log/exp` from `libm`; never `f64::sin` etc., `mul_add`, `powi`, `%` on floats, `HashMap`/`HashSet`, wall clock, threads, I/O or globals. Clippy enforces the banned APIs.
- Randomness: world draws only via `skein_model::rng::draw`; agent draws only via `LocalView::rng()`.
- `skein-autonomy` must never depend on `skein-engine` (checked by `tools/check_boundary.py`).
- Content boundary: no weapons, targeting-for-engagement, effectors or damage models. Vehicles have unknown affiliation.
- Rust crate versions: `libm = "0.2.16"`, `serde = "1.0.229"`, `serde_json = "1.0.151"`, `postcard = "1.1.3"`, `blake3 = "1.8.7"`, `wasm-bindgen = "0.2.128"`, `js-sys = "0.3.105"`, `proptest = "1.11.0"`, `criterion = "0.8.2"`.
- Web versions: `react`/`react-dom` `^19.2.7`, `three` `^0.185.1`, `@react-three/fiber` `^9.6.1`, `@react-three/drei` `^10.7.7`, `zustand` `^5.0.14`, `vite` `^8.1.1`, `typescript` `~6.0.2`, `vitest` `^4.1.9`, `@playwright/test` `^1.61.1`, `eslint` `^10.6.0`.
- Dev tooling implied by the approved stack and listed here for the owner's approval with this plan: `@vitejs/plugin-react` `^6.0.3`, `@types/react` `^19.2.17`, `@types/react-dom` `^19.2.3`, `@types/three` `^0.185.0`, `@types/node` `^24.13.2`, `@eslint/js` `^10.0.1`, `typescript-eslint` `^8.62.1`; GitHub Actions `actions/checkout@v4`, `actions/setup-node@v4`, `Swatinem/rust-cache@v2`, `taiki-e/install-action@v2`. No other dependency may be added.
- Local dev server port 5190 (`vite` and `vite preview`).
- Run `cargo fmt --all` before every lint step; the code blocks in this plan are not guaranteed to match rustfmt's layout.
- Commits: conventional commits, staged by file name, no `Co-Authored-By` trailers.
- Coordinates: engine ENU meters; three.js maps `(e, n, u) → (x = e, y = u, z = −n)`; headings clockwise from north.

## Review Focus

1. **Corrupt or mismatched scenario/tile files** (wrong byte count, invalid JSON, a point off the tile) must produce a clear message naming the file and problem in the CLI and in the web app's error state, never a panic or blank screen. Tests: Task 3 (terrain sizes), Task 4 (roads), Task 7 (scenario validation), Task 12 (CLI error text), Task 14 (`loadScenario` errors), Task 15 (Playwright error state).
2. **Entities at or beyond the tile edge** (patrol areas partly outside, roads clipped at the boundary) must stay finite and inside: heights clamp, waypoints keep a margin, drones stop at the edge, vehicles U-turn at dead ends. Tests: Task 3, Task 6, Task 8, Task 9.
3. **Rapid or out-of-range seeks** (dragging the slider, seeking past the end or to 0 while playing) must land exactly on the clamped target, equal to direct simulation, without a backlog. Tests: Task 11 (restore equivalence), Task 14 (seek coalescing, clamping), Task 15 (Playwright seek).
4. **An operator input issued after seeking backward** must branch the timeline: the replayed future is discarded, stale snapshots are dropped, and nothing is applied twice. Tests: Task 11 (clear-and-reschedule equals direct run), Task 14 (`InputLog`).
5. **A slow or backgrounded tab** must let the simulation lag rather than spiral into catch-up bursts. Test: Task 14 (`Pacer` cap and rebase).

## Foundations for M1–M8

Each row is a decision made in M0 that a later milestone depends on, and the test that guards it.

| Later milestone | What it relies on | Where it is built and guarded |
|---|---|---|
| M1 Custody | `DroneAutonomy` trait and `LocalView`; terrain line of sight; public road graph | Tasks 3, 4, 6 (LOS property test, boundary check) |
| M2 Contested | Every message goes through `ChannelModel` (one variant now, RF later); the ground station is node 0; the operator's own-fleet picture is built only from heartbeats; pairwise line-of-sight cost measured | Tasks 10, 12 (`bench-los`), 16 (release note) |
| M3 Command | Typed, tick-stamped operator inputs; `schedule`/`clear_pending_inputs`; exact seek; the branch rule | Tasks 10, 11, 14 |
| M4 Attrition | `NavState` separate from truth; drone parameters per scenario; clearance-guard metric | Tasks 6, 8 |
| M5 Evidence | Counter-based randomness keyed to entity and leg; headless CLI summaries; per-tick digests; `DroneBrain` enum for policy variants | Tasks 2, 9, 11, 12 |
| M6 Voice | `OperatorInput` JSON as a stable contract across the engine boundary | Tasks 6, 13 |
| M7 Cinematic | Renderer isolated in `web/src/scene`; interpolation at display rate | Tasks 14, 15 |
| M8 Server mode | `SimTransport` interface | Task 14 |

---

### Task 1: Workspace, toolchain, lint rules and project instructions

**Files:**
- Create: `.gitignore`, `.gitattributes`, `rust-toolchain.toml`, `Cargo.toml`, `clippy.toml`, `CLAUDE.md`, `README.md`
- Create: `crates/skein-model/Cargo.toml`, `crates/skein-model/src/lib.rs`
- Create: `crates/skein-autonomy/Cargo.toml`, `crates/skein-autonomy/src/lib.rs`
- Create: `crates/skein-engine/Cargo.toml`, `crates/skein-engine/src/lib.rs`
- Create: `crates/skein-wasm/Cargo.toml`, `crates/skein-wasm/src/lib.rs`
- Create: `crates/skein-cli/Cargo.toml`, `crates/skein-cli/src/lib.rs`, `crates/skein-cli/src/main.rs`

**Interfaces:**
- Produces: a building workspace with five crates and the determinism lints active. Later tasks add modules with `pub mod <name>;` in each `lib.rs`.

- [ ] **Step 1: Write repository files**

`.gitignore`:
```gitignore
/target/
/build/
**/node_modules/
/web/dist/
/web/src/wasm/pkg/
/crates/skein-wasm/pkg-node/
/web/test-results/
/web/playwright-report/
__pycache__/
*.pyc
.env
.env.*
.claude/settings.local.json
```

`.gitattributes`:
```gitattributes
* text=auto eol=lf
*.u16 binary
*.png binary
```

`rust-toolchain.toml`:
```toml
[toolchain]
channel = "1.93.0"
components = ["rustfmt", "clippy"]
targets = ["wasm32-unknown-unknown"]
```

`Cargo.toml`:
```toml
[workspace]
resolver = "3"
members = [
    "crates/skein-model",
    "crates/skein-autonomy",
    "crates/skein-engine",
    "crates/skein-wasm",
    "crates/skein-cli",
]

[workspace.package]
version = "0.1.0"
edition = "2024"
rust-version = "1.93"
license = "MIT OR Apache-2.0"
publish = false

[workspace.dependencies]
libm = "0.2.16"
serde = { version = "1.0.229", features = ["derive"] }
serde_json = "1.0.151"
postcard = { version = "1.1.3", features = ["alloc"] }
blake3 = "1.8.7"
wasm-bindgen = "0.2.128"
js-sys = "0.3.105"
proptest = "1.11.0"
criterion = "0.8.2"
skein-model = { path = "crates/skein-model" }
skein-autonomy = { path = "crates/skein-autonomy" }
skein-engine = { path = "crates/skein-engine" }

[workspace.lints.rust]
unsafe_code = "forbid"

[workspace.lints.clippy]
disallowed_methods = "deny"
disallowed_types = "deny"

[profile.release]
lto = true
codegen-units = 1
```

`clippy.toml`:
```toml
# Determinism rules (spec §5.4). Platform float functions differ in the last bit between native
# and WASM builds; the simulation uses the pure-Rust `libm` crate instead.
disallowed-methods = [
    { path = "f64::sin", reason = "platform libm; use libm::sin" },
    { path = "f64::cos", reason = "platform libm; use libm::cos" },
    { path = "f64::tan", reason = "platform libm; use libm::tan" },
    { path = "f64::sin_cos", reason = "platform libm; use libm::sincos" },
    { path = "f64::asin", reason = "platform libm; use libm::asin" },
    { path = "f64::acos", reason = "platform libm; use libm::acos" },
    { path = "f64::atan", reason = "platform libm; use libm::atan" },
    { path = "f64::atan2", reason = "platform libm; use libm::atan2" },
    { path = "f64::exp", reason = "platform libm; use libm::exp" },
    { path = "f64::exp2", reason = "platform libm; use libm::exp2" },
    { path = "f64::ln", reason = "platform libm; use libm::log" },
    { path = "f64::log2", reason = "platform libm; use libm::log2" },
    { path = "f64::log10", reason = "platform libm; use libm::log10" },
    { path = "f64::powf", reason = "platform libm; use libm::pow" },
    { path = "f64::powi", reason = "unspecified precision; multiply explicitly" },
    { path = "f64::hypot", reason = "platform libm; use libm::hypot" },
    { path = "f64::cbrt", reason = "platform libm; use libm::cbrt" },
    { path = "f64::mul_add", reason = "fused multiply-add changes results across platforms" },
    { path = "f32::mul_add", reason = "fused multiply-add changes results across platforms" },
    { path = "std::time::Instant::now", reason = "no wall clock in the simulation" },
    { path = "std::time::SystemTime::now", reason = "no wall clock in the simulation" },
    { path = "std::env::var", reason = "no ambient configuration in the simulation" },
    { path = "std::env::var_os", reason = "no ambient configuration in the simulation" },
]
disallowed-types = [
    { path = "std::collections::HashMap", reason = "iteration order is unspecified; use BTreeMap" },
    { path = "std::collections::HashSet", reason = "iteration order is unspecified; use BTreeSet" },
]
```

`CLAUDE.md`:
```markdown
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

## Commands
- `cargo test --workspace` · `cargo clippy --workspace --all-targets -- -D warnings` · `cargo fmt --all`
- `python tools/check_boundary.py` — information boundary between crates
- `bash tools/parity/parity.sh` — native vs WASM digest parity
- `cd web && npm run wasm && npm run dev` — app at http://localhost:5190
- `cd web && npm test && npm run build && npm run smoke`
- `python tools/terrain/build_tile.py --help` — terrain tiles

## UI work
Follow spec §9 readability rules: color only for meaning, screen-space symbols, the tactical map
as the default view, no label overlap.
```

`README.md`:
```markdown
# Skein

Commanding a decentralized drone team through contested comms. Work in progress.

- Design: [docs/specs/2026-09-24-skein-design.md](docs/specs/2026-09-24-skein-design.md)
- Roadmap: [docs/roadmap.md](docs/roadmap.md)
```

- [ ] **Step 2: Write the crate skeletons**

`crates/skein-model/Cargo.toml`:
```toml
[package]
name = "skein-model"
version.workspace = true
edition.workspace = true
rust-version.workspace = true
license.workspace = true
publish.workspace = true

[dependencies]
libm.workspace = true
serde.workspace = true
serde_json.workspace = true
blake3.workspace = true

[dev-dependencies]
proptest.workspace = true

[lints]
workspace = true
```

`crates/skein-model/src/lib.rs`:
```rust
//! Shared vocabulary for Skein: geometry, deterministic randomness, the public map, messages,
//! and the information-boundary types that decision code is limited to.
```

`crates/skein-autonomy/Cargo.toml`:
```toml
[package]
name = "skein-autonomy"
version.workspace = true
edition.workspace = true
rust-version.workspace = true
license.workspace = true
publish.workspace = true

# Only skein-model. Depending on skein-engine would let decision code see world truth.
[dependencies]
skein-model.workspace = true
serde.workspace = true

[lints]
workspace = true
```

`crates/skein-autonomy/src/lib.rs`:
```rust
//! Decision logic for drones and the ground station.
//!
//! This crate depends only on `skein-model`, so it cannot name world truth. Everything a
//! decision uses arrives through a `LocalView` or a `StationView`.
```

`crates/skein-engine/Cargo.toml`:
```toml
[package]
name = "skein-engine"
version.workspace = true
edition.workspace = true
rust-version.workspace = true
license.workspace = true
publish.workspace = true

[dependencies]
skein-model.workspace = true
skein-autonomy.workspace = true
libm.workspace = true
serde.workspace = true
serde_json.workspace = true
postcard.workspace = true
blake3.workspace = true

[dev-dependencies]
proptest.workspace = true
criterion.workspace = true

[lints]
workspace = true
```

`crates/skein-engine/src/lib.rs`:
```rust
//! The Skein simulation engine: world truth, physics, the channel, the tick loop and frames.

/// Engine version reported to the UI and recorded with sessions.
pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");
```

`crates/skein-wasm/Cargo.toml`:
```toml
[package]
name = "skein-wasm"
version.workspace = true
edition.workspace = true
rust-version.workspace = true
license.workspace = true
publish.workspace = true

[lib]
crate-type = ["cdylib", "rlib"]

[dependencies]
skein-engine.workspace = true
skein-model.workspace = true
serde_json.workspace = true
wasm-bindgen.workspace = true
js-sys.workspace = true

# wasm-bindgen's generated glue contains `unsafe`, so this crate cannot inherit
# `unsafe_code = "forbid"`. The facade's own code contains none.
[lints.clippy]
disallowed_methods = "deny"
disallowed_types = "deny"
```

`crates/skein-wasm/src/lib.rs`:
```rust
//! Browser facade over the Skein engine. Thin by design: all behavior lives in `skein-engine`.
```

`crates/skein-cli/Cargo.toml`:
```toml
[package]
name = "skein-cli"
version.workspace = true
edition.workspace = true
rust-version.workspace = true
license.workspace = true
publish.workspace = true

[[bin]]
name = "skein"
path = "src/main.rs"

[dependencies]
skein-engine.workspace = true
skein-model.workspace = true
serde.workspace = true
serde_json.workspace = true

[lints]
workspace = true
```

`crates/skein-cli/src/lib.rs`:
```rust
//! Native tools: headless runs, digest streams, benchmarks and test-world files.
```

`crates/skein-cli/src/main.rs`:
```rust
fn main() {
    println!("skein: commands arrive in M0 Task 12");
}
```

- [ ] **Step 3: Install the WASM target and build**

Run:
```bash
cd /c/Users/kasel/source/repos/skein
rustup target add wasm32-unknown-unknown --toolchain 1.93.0
cargo build --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo fmt --all --check
```
Expected: all four succeed with no warnings.

- [ ] **Step 4: Prove the determinism lint is active**

Temporarily append to `crates/skein-model/src/lib.rs`:
```rust
pub fn lint_probe(x: f64) -> f64 {
    x.sin()
}
```
Run: `cargo clippy -p skein-model -- -D warnings`
Expected: FAIL with `use of a disallowed method `f64::sin`` and the reason "platform libm; use libm::sin". Remove the probe and re-run; expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add .gitignore .gitattributes rust-toolchain.toml Cargo.toml Cargo.lock clippy.toml CLAUDE.md README.md crates
git commit -m "chore: scaffold the Skein workspace with determinism lints"
```

---

### Task 2: Geometry and counter-based randomness

**Files:**
- Create: `crates/skein-model/src/geom.rs`, `crates/skein-model/src/rng.rs`
- Modify: `crates/skein-model/src/lib.rs` (add `pub mod geom; pub mod rng;`)

**Interfaces:**
- Produces: `geom::{Vec2, Vec3, wrap_angle}` with `new`, `ZERO`, `dot`, `norm`, `with_up`, `horiz`, `heading`, `from_heading`, and `+ − × (f64) neg`; `rng::{mix64, draw, unit, unit_open, normal, Stream, AgentKey, AgentRng}`.
  - `draw(key: u64, stream: Stream, entity: u64, tick: u64, index: u64) -> u64`
  - `AgentKey::derive(world_seed: u64, agent: u32) -> AgentKey`; `AgentRng::new(key, tick)`, `.next_u64()`, `.unit()`.

- [ ] **Step 1: Write the geometry module with its tests**

`crates/skein-model/src/geom.rs`:
```rust
//! Vectors in the local east-north-up (ENU) frame, meters.

use core::f64::consts::{PI, TAU};
use core::ops::{Add, AddAssign, Mul, Neg, Sub};
use serde::{Deserialize, Serialize};

/// Horizontal position or vector: east and north, meters.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Vec2 {
    pub e: f64,
    pub n: f64,
}

/// Position or vector: east, north and up, meters.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Vec3 {
    pub e: f64,
    pub n: f64,
    pub u: f64,
}

impl Vec2 {
    pub const ZERO: Self = Self { e: 0.0, n: 0.0 };

    pub const fn new(e: f64, n: f64) -> Self {
        Self { e, n }
    }

    pub fn dot(self, o: Self) -> f64 {
        self.e * o.e + self.n * o.n
    }

    pub fn norm(self) -> f64 {
        self.dot(self).sqrt()
    }

    pub fn with_up(self, u: f64) -> Vec3 {
        Vec3::new(self.e, self.n, u)
    }

    /// Heading in radians, clockwise from north, in (-π, π].
    pub fn heading(self) -> f64 {
        libm::atan2(self.e, self.n)
    }

    /// Unit vector for a heading measured clockwise from north.
    pub fn from_heading(heading: f64) -> Self {
        Self::new(libm::sin(heading), libm::cos(heading))
    }
}

impl Vec3 {
    pub const ZERO: Self = Self { e: 0.0, n: 0.0, u: 0.0 };

    pub const fn new(e: f64, n: f64, u: f64) -> Self {
        Self { e, n, u }
    }

    pub fn dot(self, o: Self) -> f64 {
        self.e * o.e + self.n * o.n + self.u * o.u
    }

    pub fn norm(self) -> f64 {
        self.dot(self).sqrt()
    }

    pub fn horiz(self) -> Vec2 {
        Vec2::new(self.e, self.n)
    }
}

/// Wrap an angle into (-π, π]. Non-finite input returns 0.
pub fn wrap_angle(a: f64) -> f64 {
    if !a.is_finite() {
        return 0.0;
    }
    let mut x = a;
    while x > PI {
        x -= TAU;
    }
    while x <= -PI {
        x += TAU;
    }
    x
}

impl Add for Vec2 {
    type Output = Self;
    fn add(self, o: Self) -> Self {
        Self::new(self.e + o.e, self.n + o.n)
    }
}
impl Sub for Vec2 {
    type Output = Self;
    fn sub(self, o: Self) -> Self {
        Self::new(self.e - o.e, self.n - o.n)
    }
}
impl Mul<f64> for Vec2 {
    type Output = Self;
    fn mul(self, k: f64) -> Self {
        Self::new(self.e * k, self.n * k)
    }
}
impl Neg for Vec2 {
    type Output = Self;
    fn neg(self) -> Self {
        Self::new(-self.e, -self.n)
    }
}
impl AddAssign for Vec2 {
    fn add_assign(&mut self, o: Self) {
        *self = *self + o;
    }
}
impl Add for Vec3 {
    type Output = Self;
    fn add(self, o: Self) -> Self {
        Self::new(self.e + o.e, self.n + o.n, self.u + o.u)
    }
}
impl Sub for Vec3 {
    type Output = Self;
    fn sub(self, o: Self) -> Self {
        Self::new(self.e - o.e, self.n - o.n, self.u - o.u)
    }
}
impl Mul<f64> for Vec3 {
    type Output = Self;
    fn mul(self, k: f64) -> Self {
        Self::new(self.e * k, self.n * k, self.u * k)
    }
}
impl Neg for Vec3 {
    type Output = Self;
    fn neg(self) -> Self {
        Self::new(-self.e, -self.n, -self.u)
    }
}
impl AddAssign for Vec3 {
    fn add_assign(&mut self, o: Self) {
        *self = *self + o;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::f64::consts::FRAC_PI_2;

    #[test]
    fn heading_is_clockwise_from_north() {
        assert!(Vec2::new(0.0, 1.0).heading().abs() < 1e-12);
        assert!((Vec2::new(1.0, 0.0).heading() - FRAC_PI_2).abs() < 1e-12);
        assert!((Vec2::new(0.0, -1.0).heading() - PI).abs() < 1e-12);
        assert!((Vec2::new(-1.0, 0.0).heading() + FRAC_PI_2).abs() < 1e-12);
    }

    #[test]
    fn from_heading_round_trips() {
        for i in -31..=31 {
            let h = f64::from(i) * 0.1;
            let v = Vec2::from_heading(h);
            assert!((v.norm() - 1.0).abs() < 1e-12);
            assert!(wrap_angle(v.heading() - h).abs() < 1e-12);
        }
    }

    #[test]
    fn wrap_angle_stays_in_range() {
        assert!((wrap_angle(2.5 * PI) - FRAC_PI_2).abs() < 1e-12);
        assert_eq!(wrap_angle(-PI), PI);
        assert_eq!(wrap_angle(0.5), 0.5);
        assert_eq!(wrap_angle(f64::NAN), 0.0);
    }

    #[test]
    fn vector_arithmetic() {
        let a = Vec3::new(1.0, 2.0, 3.0);
        let b = Vec3::new(4.0, 6.0, 3.0);
        assert_eq!((b - a).norm(), 5.0);
        assert_eq!(a.horiz().with_up(9.0), Vec3::new(1.0, 2.0, 9.0));
        assert_eq!(-Vec2::new(1.0, -2.0) * 2.0, Vec2::new(-2.0, 4.0));
    }
}
```

- [ ] **Step 2: Write the randomness module with its tests**

`crates/skein-model/src/rng.rs`:
```rust
//! Counter-based deterministic randomness.
//!
//! Every draw is a pure function of `(key, stream, entity, tick, index)`. Adding a draw in one
//! subsystem never shifts another, and different policies run on the same seed face the same
//! world. Stream numbers and the mixing function are part of the determinism contract: never
//! renumber a stream.

use serde::{Deserialize, Serialize};

const GOLDEN: u64 = 0x9E37_79B9_7F4A_7C15;
const TWO_POW_53: f64 = 9_007_199_254_740_992.0;

/// SplitMix64 finalizer: a fast bijective 64-bit mixer.
pub fn mix64(mut z: u64) -> u64 {
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

/// Named random streams.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u64)]
pub enum Stream {
    VehicleSpawn = 1,
    VehicleRoute = 2,
    VehicleSpeed = 3,
    VehicleDwell = 4,
    DroneLaunch = 5,
    Autonomy = 100,
}

/// 64 random bits for one coordinate of the world.
pub fn draw(key: u64, stream: Stream, entity: u64, tick: u64, index: u64) -> u64 {
    let mut h = mix64(key ^ GOLDEN);
    h = mix64(h ^ (stream as u64).wrapping_mul(GOLDEN));
    h = mix64(h ^ entity);
    h = mix64(h ^ tick);
    mix64(h ^ index)
}

/// Uniform in [0, 1). Exact: the conversion is below 2^53 and the scale is a power of two.
pub fn unit(bits: u64) -> f64 {
    (bits >> 11) as f64 / TWO_POW_53
}

/// Uniform in (0, 1).
pub fn unit_open(bits: u64) -> f64 {
    ((bits >> 11) as f64 + 0.5) / TWO_POW_53
}

/// Standard normal from two draws (Box–Muller) using vendored `libm`.
pub fn normal(b1: u64, b2: u64) -> f64 {
    let radius = (-2.0 * libm::log(unit_open(b1))).sqrt();
    radius * libm::cos(core::f64::consts::TAU * unit(b2))
}

/// An agent's own randomness key. Derived one-way with BLAKE3, so decision code cannot recover
/// the world seed, and with it hidden vehicle routes, from its own key.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgentKey(u64);

impl AgentKey {
    pub fn derive(world_seed: u64, agent: u32) -> Self {
        let mut material = [0u8; 12];
        material[..8].copy_from_slice(&world_seed.to_le_bytes());
        material[8..].copy_from_slice(&agent.to_le_bytes());
        let out = blake3::derive_key("skein agent rng v1", &material);
        let mut first = [0u8; 8];
        first.copy_from_slice(&out[..8]);
        Self(u64::from_le_bytes(first))
    }
}

/// Sequential draws for one agent within one tick.
pub struct AgentRng {
    key: u64,
    tick: u64,
    next: u64,
}

impl AgentRng {
    pub fn new(key: AgentKey, tick: u64) -> Self {
        Self { key: key.0, tick, next: 0 }
    }

    pub fn next_u64(&mut self) -> u64 {
        let v = draw(self.key, Stream::Autonomy, 0, self.tick, self.next);
        self.next += 1;
        v
    }

    pub fn unit(&mut self) -> f64 {
        unit(self.next_u64())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn draws_are_pure() {
        assert_eq!(
            draw(7, Stream::VehicleRoute, 3, 10, 0),
            draw(7, Stream::VehicleRoute, 3, 10, 0)
        );
    }

    #[test]
    fn every_coordinate_changes_the_draw() {
        let base = draw(7, Stream::VehicleRoute, 3, 10, 0);
        assert_ne!(base, draw(8, Stream::VehicleRoute, 3, 10, 0));
        assert_ne!(base, draw(7, Stream::VehicleSpeed, 3, 10, 0));
        assert_ne!(base, draw(7, Stream::VehicleRoute, 4, 10, 0));
        assert_ne!(base, draw(7, Stream::VehicleRoute, 3, 11, 0));
        assert_ne!(base, draw(7, Stream::VehicleRoute, 3, 10, 1));
    }

    #[test]
    fn unit_is_in_range_and_centered() {
        let n = 100_000u64;
        let mut sum = 0.0;
        for i in 0..n {
            let u = unit(draw(1, Stream::VehicleSpeed, 0, i, 0));
            assert!((0.0..1.0).contains(&u));
            sum += u;
        }
        let mean = sum / n as f64;
        assert!((mean - 0.5).abs() < 0.01, "mean {mean}");
    }

    #[test]
    fn normal_has_zero_mean_and_unit_variance() {
        let n = 100_000u64;
        let samples: Vec<f64> = (0..n)
            .map(|i| normal(draw(2, Stream::VehicleSpeed, 0, i, 0), draw(2, Stream::VehicleSpeed, 0, i, 1)))
            .collect();
        let mean = samples.iter().sum::<f64>() / n as f64;
        let var = samples.iter().map(|x| (x - mean) * (x - mean)).sum::<f64>() / n as f64;
        assert!(mean.abs() < 0.02, "mean {mean}");
        assert!((var - 1.0).abs() < 0.03, "variance {var}");
    }

    #[test]
    fn agent_keys_are_distinct_repeatable_and_not_the_seed() {
        let a = AgentKey::derive(42, 1);
        assert_eq!(a, AgentKey::derive(42, 1));
        assert_ne!(a, AgentKey::derive(42, 2));
        assert_ne!(a, AgentKey::derive(43, 1));
        assert_ne!(a.0, 42);
    }

    #[test]
    fn agent_rng_repeats_within_a_tick_and_changes_across_ticks() {
        let k = AgentKey::derive(1, 1);
        let mut r1 = AgentRng::new(k, 5);
        let mut r2 = AgentRng::new(k, 5);
        let first = r1.next_u64();
        assert_eq!(first, r2.next_u64());
        assert_ne!(first, r1.next_u64());
        assert_ne!(first, AgentRng::new(k, 6).next_u64());
    }
}
```

Add to `crates/skein-model/src/lib.rs`:
```rust
pub mod geom;
pub mod rng;
```

- [ ] **Step 3: Run the tests**

Run: `cargo test -p skein-model`
Expected: PASS, 10 tests.

- [ ] **Step 4: Lint and format**

Run: `cargo clippy -p skein-model --all-targets -- -D warnings && cargo fmt --all --check`
Expected: PASS (run `cargo fmt --all` first if formatting differs).

- [ ] **Step 5: Commit**

```bash
git add crates/skein-model/src/lib.rs crates/skein-model/src/geom.rs crates/skein-model/src/rng.rs
git commit -m "feat(model): add ENU geometry and counter-based randomness"
```

---

### Task 3: Terrain grid and line of sight

**Files:**
- Create: `crates/skein-model/src/terrain.rs`
- Modify: `crates/skein-model/src/lib.rs` (add `pub mod terrain;`)

**Interfaces:**
- Consumes: `geom::{Vec2, Vec3}`.
- Produces:
  - `TERRAIN_FORMAT: &str = "skein-terrain-v1"`; `TerrainHeader { format, name, cols, rows, cell_m, height_scale_m, height_offset_m, heights, provenance }` (serde).
  - `Terrain::from_heights(name: &str, cols: u32, rows: u32, cell_m: f64, heights: Vec<f64>) -> Result<Terrain, TerrainError>`
  - `Terrain::from_parts(header_json: &str, height_bytes: &[u8]) -> Result<Terrain, TerrainError>`
  - `name()`, `cols()`, `rows()`, `cell_m()`, `width_m()`, `depth_m()`, `contains(Vec2)`, `clamp(Vec2)`, `clamp_with_margin(Vec2, f64)`, `sample(c, r)`, `height_at(Vec2) -> f64`, `normal_at(Vec2) -> Vec3`, `line_of_sight(Vec3, Vec3) -> bool`, `height_range() -> (f64, f64)`
  - `encode_heights(heights: &[f64], offset_m: f64, scale_m: f64) -> Vec<u8>`

- [ ] **Step 1: Write the failing tests**

Create `crates/skein-model/src/terrain.rs` containing only the test module:
```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::geom::{Vec2, Vec3};
    use proptest::prelude::*;

    /// h = 100 + 3e + 2n, sampled on the grid. Bilinear interpolation of a plane is exact.
    fn plane() -> Terrain {
        let (cols, rows, cell) = (11u32, 7u32, 10.0);
        let mut h = Vec::new();
        for r in 0..rows {
            for c in 0..cols {
                h.push(100.0 + 3.0 * f64::from(c) * cell + 2.0 * f64::from(r) * cell);
            }
        }
        Terrain::from_heights("plane", cols, rows, cell, h).unwrap()
    }

    fn ridges() -> Terrain {
        let (cols, rows, cell) = (64u32, 64u32, 20.0);
        let mut h = Vec::new();
        for r in 0..rows {
            for c in 0..cols {
                let (e, n) = (f64::from(c) * cell, f64::from(r) * cell);
                h.push(
                    800.0
                        + 50.0 * libm::sin(core::f64::consts::TAU * e / 1270.0)
                        + 30.0 * libm::sin(core::f64::consts::TAU * n / 1905.0),
                );
            }
        }
        Terrain::from_heights("ridges", cols, rows, cell, h).unwrap()
    }

    #[test]
    fn bilinear_is_exact_on_a_plane() {
        let t = plane();
        for (e, n) in [(0.0, 0.0), (12.5, 33.3), (100.0, 60.0), (57.1, 0.2)] {
            let expected = 100.0 + 3.0 * e + 2.0 * n;
            assert!((t.height_at(Vec2::new(e, n)) - expected).abs() < 1e-9, "at ({e}, {n})");
        }
    }

    #[test]
    fn queries_outside_the_tile_clamp_to_the_edge() {
        let t = plane();
        assert_eq!(t.height_at(Vec2::new(-50.0, 30.0)), t.height_at(Vec2::new(0.0, 30.0)));
        assert_eq!(t.height_at(Vec2::new(500.0, 500.0)), t.height_at(Vec2::new(100.0, 60.0)));
        assert_eq!(t.clamp(Vec2::new(-1.0, 99.0)), Vec2::new(0.0, 60.0));
        assert!(t.contains(Vec2::new(100.0, 60.0)));
        assert!(!t.contains(Vec2::new(100.1, 60.0)));
    }

    #[test]
    fn clamp_with_margin_keeps_points_inside_a_band() {
        let t = plane(); // 100 × 60 m
        assert_eq!(t.clamp_with_margin(Vec2::new(-5.0, 70.0), 10.0), Vec2::new(10.0, 50.0));
        // A margin wider than half the tile collapses to the center line.
        assert_eq!(t.clamp_with_margin(Vec2::new(0.0, 0.0), 500.0), Vec2::new(50.0, 30.0));
    }

    #[test]
    fn normal_of_a_plane() {
        let n = plane().normal_at(Vec2::new(50.0, 30.0));
        let k = 14.0f64.sqrt();
        assert!((n.e + 3.0 / k).abs() < 1e-9);
        assert!((n.n + 2.0 / k).abs() < 1e-9);
        assert!((n.u - 1.0 / k).abs() < 1e-9);
    }

    #[test]
    fn rejects_bad_dimensions_and_sizes() {
        assert_eq!(
            Terrain::from_heights("x", 1, 5, 10.0, vec![0.0; 5]),
            Err(TerrainError::Dimensions { cols: 1, rows: 5 })
        );
        assert_eq!(
            Terrain::from_heights("x", 2, 2, 10.0, vec![0.0; 3]),
            Err(TerrainError::HeightCount { expected: 4, actual: 3 })
        );
        assert_eq!(
            Terrain::from_heights("x", 2, 2, 0.0, vec![0.0; 4]),
            Err(TerrainError::Cell(0.0))
        );
        let header = r#"{"format":"skein-terrain-v1","name":"t","cols":2,"rows":2,"cell_m":10,
            "height_scale_m":0.1,"height_offset_m":0,"heights":"height.u16"}"#;
        assert_eq!(
            Terrain::from_parts(header, &[0, 0, 0]),
            Err(TerrainError::HeightBytes { expected: 8, actual: 3 })
        );
        let wrong = header.replace("skein-terrain-v1", "other");
        assert!(matches!(Terrain::from_parts(&wrong, &[0; 8]), Err(TerrainError::Header(_))));
        assert!(matches!(Terrain::from_parts("{", &[0; 8]), Err(TerrainError::Header(_))));
    }

    #[test]
    fn from_parts_decodes_quantized_heights() {
        let header = r#"{"format":"skein-terrain-v1","name":"t","cols":2,"rows":2,"cell_m":10,
            "height_scale_m":0.1,"height_offset_m":500,"heights":"height.u16"}"#;
        let heights = [500.0, 510.5, 520.0, 530.2];
        let t = Terrain::from_parts(header, &encode_heights(&heights, 500.0, 0.1)).unwrap();
        for (i, h) in heights.iter().enumerate() {
            let (c, r) = ((i % 2) as u32, (i / 2) as u32);
            assert!((t.sample(c, r) - h).abs() < 0.051);
        }
        assert_eq!(t.name(), "t");
    }

    #[test]
    fn line_of_sight_over_flat_ground_and_through_a_wall() {
        let flat = Terrain::from_heights("flat", 21, 21, 10.0, vec![0.0; 441]).unwrap();
        assert!(flat.line_of_sight(Vec3::new(0.0, 0.0, 10.0), Vec3::new(200.0, 0.0, 10.0)));
        let mut h = vec![0.0; 441];
        for r in 0..21 {
            for c in 5..=6 {
                h[r * 21 + c] = 100.0;
            }
        }
        let wall = Terrain::from_heights("wall", 21, 21, 10.0, h).unwrap();
        assert!(!wall.line_of_sight(Vec3::new(0.0, 100.0, 10.0), Vec3::new(200.0, 100.0, 10.0)));
        assert!(wall.line_of_sight(Vec3::new(0.0, 100.0, 150.0), Vec3::new(200.0, 100.0, 150.0)));
    }

    proptest! {
        #[test]
        fn line_of_sight_matches_dense_sampling(
            ae in 0.0f64..1260.0, an in 0.0f64..1260.0, du in 1.0f64..300.0,
            be in 0.0f64..1260.0, bn in 0.0f64..1260.0, dv in 1.0f64..300.0,
        ) {
            let t = ridges();
            let a = Vec3::new(ae, an, t.height_at(Vec2::new(ae, an)) + du);
            let b = Vec3::new(be, bn, t.height_at(Vec2::new(be, bn)) + dv);
            let mut min_clearance = f64::INFINITY;
            for i in 1..2000 {
                let p = a + (b - a) * (f64::from(i) / 2000.0);
                min_clearance = min_clearance.min(p.u - t.height_at(p.horiz()));
            }
            // Skip grazing rays, where coarse and dense sampling may legitimately differ.
            prop_assume!(min_clearance.abs() > 5.0);
            prop_assert_eq!(t.line_of_sight(a, b), min_clearance > 0.0);
        }
    }
}
```

Add `pub mod terrain;` to `crates/skein-model/src/lib.rs`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-model terrain`
Expected: FAIL to compile with "cannot find type `Terrain` in this scope".

- [ ] **Step 3: Implement the terrain module**

Insert above the test module in `crates/skein-model/src/terrain.rs`:
```rust
//! Height-map terrain on a regular grid in the local ENU frame.
//!
//! Sample (c, r) sits at east = c·cell, north = r·cell. Row 0 is the southern edge. Queries
//! outside the tile clamp to the nearest edge.

use crate::geom::{Vec2, Vec3};
use serde::{Deserialize, Serialize};

pub const TERRAIN_FORMAT: &str = "skein-terrain-v1";

/// The `tile.json` header that accompanies a little-endian u16 height file.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TerrainHeader {
    pub format: String,
    pub name: String,
    pub cols: u32,
    pub rows: u32,
    pub cell_m: f64,
    pub height_scale_m: f64,
    pub height_offset_m: f64,
    /// Height file name, relative to the header file.
    pub heights: String,
    /// Source datasets and projection. Informational; the engine ignores it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provenance: Option<serde_json::Value>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum TerrainError {
    Header(String),
    Dimensions { cols: u32, rows: u32 },
    Cell(f64),
    HeightCount { expected: usize, actual: usize },
    HeightBytes { expected: usize, actual: usize },
    NonFinite,
}

impl std::fmt::Display for TerrainError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Header(m) => write!(f, "terrain header: {m}"),
            Self::Dimensions { cols, rows } => {
                write!(f, "terrain must be at least 2 × 2 samples, found {cols} × {rows}")
            }
            Self::Cell(c) => write!(f, "terrain cell size must be positive, found {c}"),
            Self::HeightCount { expected, actual } => {
                write!(f, "expected {expected} height samples, found {actual}")
            }
            Self::HeightBytes { expected, actual } => {
                write!(f, "expected {expected} bytes of heights, found {actual}")
            }
            Self::NonFinite => write!(f, "terrain contains a non-finite height"),
        }
    }
}

impl std::error::Error for TerrainError {}

#[derive(Clone, Debug, PartialEq)]
pub struct Terrain {
    name: String,
    cols: u32,
    rows: u32,
    cell: f64,
    heights: Vec<f64>,
}

impl Terrain {
    pub fn from_heights(
        name: &str,
        cols: u32,
        rows: u32,
        cell_m: f64,
        heights: Vec<f64>,
    ) -> Result<Self, TerrainError> {
        if cols < 2 || rows < 2 {
            return Err(TerrainError::Dimensions { cols, rows });
        }
        if !(cell_m.is_finite() && cell_m > 0.0) {
            return Err(TerrainError::Cell(cell_m));
        }
        let expected = cols as usize * rows as usize;
        if heights.len() != expected {
            return Err(TerrainError::HeightCount { expected, actual: heights.len() });
        }
        if heights.iter().any(|h| !h.is_finite()) {
            return Err(TerrainError::NonFinite);
        }
        Ok(Self { name: name.to_owned(), cols, rows, cell: cell_m, heights })
    }

    pub fn from_parts(header_json: &str, height_bytes: &[u8]) -> Result<Self, TerrainError> {
        let h: TerrainHeader =
            serde_json::from_str(header_json).map_err(|e| TerrainError::Header(e.to_string()))?;
        if h.format != TERRAIN_FORMAT {
            return Err(TerrainError::Header(format!(
                "expected format {TERRAIN_FORMAT}, found {}",
                h.format
            )));
        }
        let expected = h.cols as usize * h.rows as usize * 2;
        if height_bytes.len() != expected {
            return Err(TerrainError::HeightBytes { expected, actual: height_bytes.len() });
        }
        let heights = height_bytes
            .chunks_exact(2)
            .map(|b| h.height_offset_m + f64::from(u16::from_le_bytes([b[0], b[1]])) * h.height_scale_m)
            .collect();
        Self::from_heights(&h.name, h.cols, h.rows, h.cell_m, heights)
    }

    pub fn name(&self) -> &str {
        &self.name
    }
    pub fn cols(&self) -> u32 {
        self.cols
    }
    pub fn rows(&self) -> u32 {
        self.rows
    }
    pub fn cell_m(&self) -> f64 {
        self.cell
    }
    pub fn width_m(&self) -> f64 {
        f64::from(self.cols - 1) * self.cell
    }
    pub fn depth_m(&self) -> f64 {
        f64::from(self.rows - 1) * self.cell
    }

    pub fn contains(&self, p: Vec2) -> bool {
        (0.0..=self.width_m()).contains(&p.e) && (0.0..=self.depth_m()).contains(&p.n)
    }

    pub fn clamp(&self, p: Vec2) -> Vec2 {
        Vec2::new(p.e.clamp(0.0, self.width_m()), p.n.clamp(0.0, self.depth_m()))
    }

    /// Clamp into the tile shrunk by `margin` on every side (collapsing to the center line when
    /// the margin exceeds half the tile).
    pub fn clamp_with_margin(&self, p: Vec2, margin: f64) -> Vec2 {
        let me = margin.min(self.width_m() * 0.5);
        let mn = margin.min(self.depth_m() * 0.5);
        Vec2::new(p.e.clamp(me, self.width_m() - me), p.n.clamp(mn, self.depth_m() - mn))
    }

    pub fn sample(&self, c: u32, r: u32) -> f64 {
        self.heights[r as usize * self.cols as usize + c as usize]
    }

    /// Bilinear height, clamped to the tile.
    pub fn height_at(&self, p: Vec2) -> f64 {
        let q = self.clamp(p);
        let fx = q.e / self.cell;
        let fy = q.n / self.cell;
        let c0 = (fx.floor() as u32).min(self.cols - 2);
        let r0 = (fy.floor() as u32).min(self.rows - 2);
        let tx = fx - f64::from(c0);
        let ty = fy - f64::from(r0);
        let h00 = self.sample(c0, r0);
        let h10 = self.sample(c0 + 1, r0);
        let h01 = self.sample(c0, r0 + 1);
        let h11 = self.sample(c0 + 1, r0 + 1);
        let south = h00 + (h10 - h00) * tx;
        let north = h01 + (h11 - h01) * tx;
        south + (north - south) * ty
    }

    /// Unit surface normal from central differences.
    pub fn normal_at(&self, p: Vec2) -> Vec3 {
        let d = self.cell;
        let dx = (self.height_at(Vec2::new(p.e + d, p.n)) - self.height_at(Vec2::new(p.e - d, p.n)))
            / (2.0 * d);
        let dy = (self.height_at(Vec2::new(p.e, p.n + d)) - self.height_at(Vec2::new(p.e, p.n - d)))
            / (2.0 * d);
        let n = Vec3::new(-dx, -dy, 1.0);
        n * (1.0 / n.norm())
    }

    /// True when no terrain lies on or above the segment between the endpoints, tested every
    /// half cell (endpoints excluded).
    pub fn line_of_sight(&self, from: Vec3, to: Vec3) -> bool {
        let d = to - from;
        let steps = (d.horiz().norm() / (self.cell * 0.5)).ceil().max(1.0) as u32;
        for i in 1..steps {
            let p = from + d * (f64::from(i) / f64::from(steps));
            if p.u <= self.height_at(p.horiz()) {
                return false;
            }
        }
        true
    }

    pub fn height_range(&self) -> (f64, f64) {
        self.heights
            .iter()
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), &h| (lo.min(h), hi.max(h)))
    }
}

/// Encode heights as little-endian u16 samples (for tile writers and tests).
pub fn encode_heights(heights: &[f64], offset_m: f64, scale_m: f64) -> Vec<u8> {
    heights
        .iter()
        .flat_map(|h| {
            let q = ((h - offset_m) / scale_m).round().clamp(0.0, 65535.0) as u16;
            q.to_le_bytes()
        })
        .collect()
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-model terrain`
Expected: PASS, 8 tests (the proptest runs 256 cases).

- [ ] **Step 5: Lint, format, commit**

```bash
cargo clippy -p skein-model --all-targets -- -D warnings && cargo fmt --all --check
git add crates/skein-model/src/lib.rs crates/skein-model/src/terrain.rs
git commit -m "feat(model): add height-map terrain with bilinear queries and line of sight"
```

---

### Task 4: Road graph

**Files:**
- Create: `crates/skein-model/src/roads.rs`
- Modify: `crates/skein-model/src/lib.rs` (add `pub mod roads;`)

**Interfaces:**
- Consumes: `geom::Vec2`.
- Produces:
  - `RoadClass { Primary, Secondary, Local, Trail }` (serde lowercase) with `nominal_speed() -> f64` (20, 15, 10, 6 m/s).
  - `ROADS_FORMAT = "skein-roads-v1"`; JSON shape `{"format", "nodes": [[e, n]], "edges": [{"a", "b", "class", "points": [[e, n]]}]}`.
  - `RoadEdge { pub a: u32, pub b: u32, pub class: RoadClass }` with `length()`, `points()`, `point_at(s) -> (Vec2 position, Vec2 unit tangent a→b)`.
  - `RoadGraph::{empty, from_parts(nodes: Vec<Vec2>, edges: Vec<(u32, u32, RoadClass, Vec<Vec2>)>), from_json(&str), to_json()}`, `nodes()`, `edges()`, `edge(id)`, `incident(node) -> &[u32]`, `other_end(edge, node)`, `is_empty()`, `total_length()`.

- [ ] **Step 1: Write the failing tests**

Create `crates/skein-model/src/roads.rs` with only:
```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::geom::Vec2;

    fn l_shape() -> RoadGraph {
        RoadGraph::from_parts(
            vec![Vec2::new(0.0, 0.0), Vec2::new(100.0, 0.0), Vec2::new(100.0, 50.0)],
            vec![
                (0, 1, RoadClass::Local, vec![Vec2::new(0.0, 0.0), Vec2::new(50.0, 0.0), Vec2::new(100.0, 0.0)]),
                (1, 2, RoadClass::Trail, vec![Vec2::new(100.0, 0.0), Vec2::new(100.0, 50.0)]),
            ],
        )
        .unwrap()
    }

    fn close(a: Vec2, b: Vec2) -> bool {
        (a - b).norm() < 1e-9
    }

    #[test]
    fn point_at_walks_the_polyline_and_clamps() {
        let g = l_shape();
        let (p, t) = g.edge(0).point_at(75.0);
        assert!(close(p, Vec2::new(75.0, 0.0)) && close(t, Vec2::new(1.0, 0.0)));
        let (p, t) = g.edge(1).point_at(20.0);
        assert!(close(p, Vec2::new(100.0, 20.0)) && close(t, Vec2::new(0.0, 1.0)));
        assert!(close(g.edge(0).point_at(-5.0).0, Vec2::new(0.0, 0.0)));
        assert!(close(g.edge(0).point_at(500.0).0, Vec2::new(100.0, 0.0)));
    }

    #[test]
    fn lengths_and_incidence() {
        let g = l_shape();
        assert_eq!(g.edge(0).length(), 100.0);
        assert_eq!(g.edge(1).length(), 50.0);
        assert_eq!(g.incident(0), &[0]);
        assert_eq!(g.incident(1), &[0, 1]);
        assert_eq!(g.other_end(1, 1), 2);
        assert_eq!(g.total_length(), 150.0);
        assert!(!g.is_empty());
        assert!(RoadGraph::empty().is_empty());
    }

    #[test]
    fn json_round_trip_is_exact() {
        let g = l_shape();
        assert_eq!(RoadGraph::from_json(&g.to_json()).unwrap(), g);
    }

    #[test]
    fn duplicate_points_are_dropped() {
        let g = RoadGraph::from_parts(
            vec![Vec2::new(0.0, 0.0), Vec2::new(10.0, 0.0)],
            vec![(0, 1, RoadClass::Primary, vec![Vec2::new(0.0, 0.0), Vec2::new(0.0, 0.0), Vec2::new(10.0, 0.0)])],
        )
        .unwrap();
        assert_eq!(g.edge(0).points().len(), 2);
        assert_eq!(g.edge(0).length(), 10.0);
    }

    #[test]
    fn rejects_invalid_edges() {
        let nodes = vec![Vec2::new(0.0, 0.0), Vec2::new(10.0, 0.0)];
        let line = vec![Vec2::new(0.0, 0.0), Vec2::new(10.0, 0.0)];
        assert_eq!(
            RoadGraph::from_parts(nodes.clone(), vec![(0, 5, RoadClass::Local, line.clone())]),
            Err(RoadError::NodeIndex { edge: 0, node: 5 })
        );
        assert_eq!(
            RoadGraph::from_parts(nodes.clone(), vec![(0, 1, RoadClass::Local, vec![Vec2::new(0.0, 0.0)])]),
            Err(RoadError::TooFewPoints { edge: 0 })
        );
        assert_eq!(
            RoadGraph::from_parts(nodes.clone(), vec![(0, 0, RoadClass::Local, vec![Vec2::new(0.0, 0.0), Vec2::new(0.0, 0.0)])]),
            Err(RoadError::ZeroLength { edge: 0 })
        );
        assert_eq!(
            RoadGraph::from_parts(nodes, vec![(0, 1, RoadClass::Local, vec![Vec2::new(0.0, 0.0), Vec2::new(30.0, 0.0)])]),
            Err(RoadError::EndpointMismatch { edge: 0 })
        );
        assert!(matches!(
            RoadGraph::from_json(r#"{"format":"other","nodes":[],"edges":[]}"#),
            Err(RoadError::Format(_))
        ));
        assert!(matches!(RoadGraph::from_json("["), Err(RoadError::Json(_))));
    }
}
```

Add `pub mod roads;` to `lib.rs`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-model roads`
Expected: FAIL to compile ("cannot find type `RoadGraph`").

- [ ] **Step 3: Implement the road graph**

Insert above the tests in `crates/skein-model/src/roads.rs`:
```rust
//! Road network in the local ENU frame. Part of the public map every participant knows.

use crate::geom::Vec2;
use serde::{Deserialize, Serialize};

pub const ROADS_FORMAT: &str = "skein-roads-v1";
const ENDPOINT_TOLERANCE_M: f64 = 0.5;
const DUPLICATE_POINT_M: f64 = 1e-9;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RoadClass {
    Primary,
    Secondary,
    Local,
    Trail,
}

impl RoadClass {
    /// Typical travel speed for vehicles, m/s.
    pub fn nominal_speed(self) -> f64 {
        match self {
            Self::Primary => 20.0,
            Self::Secondary => 15.0,
            Self::Local => 10.0,
            Self::Trail => 6.0,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum RoadError {
    Json(String),
    Format(String),
    NodeIndex { edge: usize, node: u32 },
    TooFewPoints { edge: usize },
    ZeroLength { edge: usize },
    EndpointMismatch { edge: usize },
}

impl std::fmt::Display for RoadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Json(m) => write!(f, "roads JSON: {m}"),
            Self::Format(m) => write!(f, "roads: {m}"),
            Self::NodeIndex { edge, node } => write!(f, "road edge {edge} refers to missing node {node}"),
            Self::TooFewPoints { edge } => write!(f, "road edge {edge} has fewer than two points"),
            Self::ZeroLength { edge } => write!(f, "road edge {edge} has zero length"),
            Self::EndpointMismatch { edge } => {
                write!(f, "road edge {edge} does not start and end at its nodes")
            }
        }
    }
}

impl std::error::Error for RoadError {}

#[derive(Clone, Debug, PartialEq)]
pub struct RoadEdge {
    pub a: u32,
    pub b: u32,
    pub class: RoadClass,
    points: Vec<Vec2>,
    cum: Vec<f64>,
}

impl RoadEdge {
    pub fn length(&self) -> f64 {
        self.cum[self.cum.len() - 1]
    }

    pub fn points(&self) -> &[Vec2] {
        &self.points
    }

    /// Position at distance `s` from end `a` (clamped), and the unit tangent pointing toward `b`.
    pub fn point_at(&self, s: f64) -> (Vec2, Vec2) {
        let s = s.clamp(0.0, self.length());
        let i = self.cum.partition_point(|&c| c < s).clamp(1, self.points.len() - 1);
        let (p0, p1) = (self.points[i - 1], self.points[i]);
        let seg = self.cum[i] - self.cum[i - 1];
        let d = p1 - p0;
        (p0 + d * ((s - self.cum[i - 1]) / seg), d * (1.0 / seg))
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct RoadGraph {
    nodes: Vec<Vec2>,
    edges: Vec<RoadEdge>,
    incident: Vec<Vec<u32>>,
}

#[derive(Serialize, Deserialize)]
struct RoadsFile {
    format: String,
    nodes: Vec<[f64; 2]>,
    edges: Vec<EdgeFile>,
}

#[derive(Serialize, Deserialize)]
struct EdgeFile {
    a: u32,
    b: u32,
    class: RoadClass,
    points: Vec<[f64; 2]>,
}

impl RoadGraph {
    pub fn empty() -> Self {
        Self::default()
    }

    pub fn from_parts(
        nodes: Vec<Vec2>,
        edges: Vec<(u32, u32, RoadClass, Vec<Vec2>)>,
    ) -> Result<Self, RoadError> {
        let mut built = Vec::with_capacity(edges.len());
        for (i, (a, b, class, raw)) in edges.into_iter().enumerate() {
            for node in [a, b] {
                if node as usize >= nodes.len() {
                    return Err(RoadError::NodeIndex { edge: i, node });
                }
            }
            if raw.len() < 2 {
                return Err(RoadError::TooFewPoints { edge: i });
            }
            let mut points: Vec<Vec2> = Vec::with_capacity(raw.len());
            for p in raw {
                if points.last().is_none_or(|q| (p - *q).norm() > DUPLICATE_POINT_M) {
                    points.push(p);
                }
            }
            if points.len() < 2 {
                return Err(RoadError::ZeroLength { edge: i });
            }
            let last = points[points.len() - 1];
            if (points[0] - nodes[a as usize]).norm() > ENDPOINT_TOLERANCE_M
                || (last - nodes[b as usize]).norm() > ENDPOINT_TOLERANCE_M
            {
                return Err(RoadError::EndpointMismatch { edge: i });
            }
            let mut cum = Vec::with_capacity(points.len());
            cum.push(0.0);
            for w in points.windows(2) {
                cum.push(cum[cum.len() - 1] + (w[1] - w[0]).norm());
            }
            built.push(RoadEdge { a, b, class, points, cum });
        }
        let mut incident = vec![Vec::new(); nodes.len()];
        for (i, e) in built.iter().enumerate() {
            incident[e.a as usize].push(i as u32);
            if e.b != e.a {
                incident[e.b as usize].push(i as u32);
            }
        }
        Ok(Self { nodes, edges: built, incident })
    }

    pub fn from_json(json: &str) -> Result<Self, RoadError> {
        let file: RoadsFile = serde_json::from_str(json).map_err(|e| RoadError::Json(e.to_string()))?;
        if file.format != ROADS_FORMAT {
            return Err(RoadError::Format(format!(
                "expected format {ROADS_FORMAT}, found {}",
                file.format
            )));
        }
        let nodes = file.nodes.iter().map(|p| Vec2::new(p[0], p[1])).collect();
        let edges = file
            .edges
            .into_iter()
            .map(|e| (e.a, e.b, e.class, e.points.iter().map(|p| Vec2::new(p[0], p[1])).collect()))
            .collect();
        Self::from_parts(nodes, edges)
    }

    pub fn to_json(&self) -> String {
        let file = RoadsFile {
            format: ROADS_FORMAT.to_owned(),
            nodes: self.nodes.iter().map(|p| [p.e, p.n]).collect(),
            edges: self
                .edges
                .iter()
                .map(|e| EdgeFile {
                    a: e.a,
                    b: e.b,
                    class: e.class,
                    points: e.points.iter().map(|p| [p.e, p.n]).collect(),
                })
                .collect(),
        };
        serde_json::to_string(&file).expect("road graph always serializes")
    }

    pub fn nodes(&self) -> &[Vec2] {
        &self.nodes
    }
    pub fn edges(&self) -> &[RoadEdge] {
        &self.edges
    }
    pub fn edge(&self, id: u32) -> &RoadEdge {
        &self.edges[id as usize]
    }
    pub fn incident(&self, node: u32) -> &[u32] {
        &self.incident[node as usize]
    }
    pub fn other_end(&self, edge: u32, node: u32) -> u32 {
        let e = self.edge(edge);
        if e.a == node { e.b } else { e.a }
    }
    pub fn is_empty(&self) -> bool {
        self.edges.is_empty()
    }
    pub fn total_length(&self) -> f64 {
        self.edges.iter().map(RoadEdge::length).sum()
    }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-model roads`
Expected: PASS, 5 tests.

- [ ] **Step 5: Lint, format, commit**

```bash
cargo clippy -p skein-model --all-targets -- -D warnings && cargo fmt --all --check
git add crates/skein-model/src/lib.rs crates/skein-model/src/roads.rs
git commit -m "feat(model): add the public road graph"
```

---

### Task 5: Terrain pipeline and tile shortlist

This task has an **owner decision** at the end. Continue with Task 6 while the owner reviews the shortlist; Task 16 needs the chosen tile.

**Files:**
- Create: `tools/terrain/build_tile.py`, `tools/terrain/test_build_tile.py`, `tools/terrain/candidates.json`
- After the owner's choice: `scenarios/tiles/<id>/tile.json`, `height.u16`, `roads.json`, `preview.png`

**Interfaces:**
- Produces files readable by `Terrain::from_parts` (Task 3) and `RoadGraph::from_json` (Task 4): 1024 × 1024 samples at 10 m, heights quantized at 0.1 m, row 0 at the south edge, origin at the south-west sample.

- [ ] **Step 1: Install Python dependencies**

Run: `python -m pip install numpy rasterio`
Expected: installs (rasterio ships Windows wheels for Python 3.13). Verify with `python -c "import numpy, rasterio; print(rasterio.__version__)"`.

- [ ] **Step 2: Write the failing tests**

`tools/terrain/test_build_tile.py`:
```python
"""Offline tests for the tile pipeline (no network)."""
import math
import unittest

import numpy as np

import build_tile as bt


class QuantizeTest(unittest.TestCase):
    def test_round_trip_within_half_a_step(self):
        rng = np.random.default_rng(1)
        heights = rng.uniform(500.0, 1400.0, size=(8, 8))
        offset, blob = bt.quantize(heights)
        q = np.frombuffer(blob, dtype="<u2").reshape(8, 8)
        back = offset + q.astype(np.float64) * bt.HEIGHT_SCALE_M
        self.assertLessEqual(float(np.abs(back - heights).max()), bt.HEIGHT_SCALE_M / 2 + 1e-9)
        self.assertEqual(offset, math.floor(float(heights.min())))


class ClipTest(unittest.TestCase):
    def test_clips_a_crossing_polyline(self):
        runs = bt.clip_polyline([(-10.0, 5.0), (5.0, 5.0), (5.0, 20.0)], 10.0, 10.0)
        self.assertEqual(len(runs), 1)
        run = runs[0]
        self.assertAlmostEqual(run[0][0], 0.0)
        self.assertAlmostEqual(run[-1][1], 10.0)

    def test_drops_a_polyline_outside_the_box(self):
        self.assertEqual(bt.clip_polyline([(20.0, 20.0), (30.0, 30.0)], 10.0, 10.0), [])

    def test_splits_a_polyline_that_leaves_and_returns(self):
        runs = bt.clip_polyline([(2.0, 2.0), (2.0, 15.0), (8.0, 15.0), (8.0, 2.0)], 10.0, 10.0)
        self.assertEqual(len(runs), 2)


class GraphTest(unittest.TestCase):
    def test_snaps_shared_endpoints_and_drops_small_components(self):
        polylines = [
            ("local", [(0.0, 0.0), (800.0, 0.0)]),
            ("local", [(800.3, 0.2), (800.0, 800.0)]),  # shares an endpoint within 1 m
            ("trail", [(5000.0, 5000.0), (5200.0, 5000.0)]),  # isolated, 200 m
        ]
        g = bt.build_graph(polylines)
        self.assertEqual(g["format"], "skein-roads-v1")
        self.assertEqual(len(g["edges"]), 2)
        self.assertEqual(len(g["nodes"]), 3)
        a, b = g["edges"]
        self.assertIn(a["b"], (b["a"], b["b"]))
        for edge in g["edges"]:
            self.assertEqual(edge["points"][0], g["nodes"][edge["a"]])
            self.assertEqual(edge["points"][-1], g["nodes"][edge["b"]])

    def test_duplicate_edges_are_removed(self):
        line = [(0.0, 0.0), (1500.0, 0.0)]
        g = bt.build_graph([("primary", line), ("primary", list(line))])
        self.assertEqual(len(g["edges"]), 1)


class HillshadeTest(unittest.TestCase):
    def test_shape_and_range(self):
        heights = np.fromfunction(lambda r, c: 10.0 * np.sin(c / 5.0), (32, 32))
        shade = bt.hillshade(heights)
        self.assertEqual(shade.shape, (32, 32))
        self.assertEqual(shade.dtype, np.uint8)
        self.assertGreater(int(shade.max()), int(shade.min()))


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `cd tools/terrain && python -m unittest test_build_tile -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'build_tile'`.

- [ ] **Step 4: Implement the pipeline**

`tools/terrain/build_tile.py`:
```python
#!/usr/bin/env python3
"""Build a Skein terrain tile from public-domain US data.

Elevation: USGS 3DEP 1/3 arc-second (~10 m) through the 3DEPElevation ImageServer.
Roads:     US Census TIGER/Line through the TIGERweb Transportation MapServer.

Writes <out>/<id>/tile.json, height.u16, roads.json, preview.png and stats.json.

    python tools/terrain/build_tile.py --id red-rock --name "Red Rock, NV" --lat 36.14 --lon -115.47 --out build/tiles
    python tools/terrain/build_tile.py --candidates tools/terrain/candidates.json --out build/tiles
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import urllib.parse
import urllib.request
import warnings
from pathlib import Path

import numpy as np

CELL_M = 10.0
SIZE = 1024
HEIGHT_SCALE_M = 0.1
EXTENT_M = (SIZE - 1) * CELL_M
DEM_URL = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage"
ROADS_URL = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer/{layer}/query"
ROAD_LAYERS = (2, 6, 8)  # Primary Roads, Secondary Roads (72k scale), Local Roads
ROAD_CLASSES = {"S1100": "primary", "S1200": "secondary", "S1400": "local", "S1500": "trail"}
ROAD_COLORS = {"primary": (255, 214, 102), "secondary": (240, 190, 90), "local": (220, 170, 110), "trail": (170, 140, 110)}
MIN_COMPONENT_M = 1000.0
SNAP_M = 1.0
USER_AGENT = "skein-terrain-pipeline/0.1"


def utm_epsg(lat: float, lon: float) -> tuple[int, int]:
    zone = int((lon + 180.0) // 6.0) + 1
    return (32600 if lat >= 0 else 32700) + zone, zone


def tile_frame(lat: float, lon: float) -> dict:
    from rasterio.warp import transform

    epsg, zone = utm_epsg(lat, lon)
    xs, ys = transform("EPSG:4326", f"EPSG:{epsg}", [lon], [lat])
    half = SIZE * CELL_M / 2.0
    x0 = math.floor((xs[0] - half) / CELL_M) * CELL_M
    y0 = math.floor((ys[0] - half) / CELL_M) * CELL_M
    return {
        "epsg": epsg,
        "zone": zone,
        "x0": x0,
        "y0": y0,
        "x1": x0 + SIZE * CELL_M,
        "y1": y0 + SIZE * CELL_M,
        # Pixel centers: sample (0, 0) is the center of the south-west pixel.
        "origin_e": x0 + CELL_M / 2.0,
        "origin_n": y0 + CELL_M / 2.0,
    }


def fetch(url: str, params: dict) -> bytes:
    request = urllib.request.Request(url + "?" + urllib.parse.urlencode(params), headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=180) as response:
        return response.read()


def fetch_dem(frame: dict) -> np.ndarray:
    """Elevation in meters, shape (SIZE, SIZE), row 0 at the south edge."""
    from rasterio.io import MemoryFile

    data = fetch(DEM_URL, {
        "bbox": f"{frame['x0']},{frame['y0']},{frame['x1']},{frame['y1']}",
        "bboxSR": frame["epsg"],
        "imageSR": frame["epsg"],
        "size": f"{SIZE},{SIZE}",
        "format": "tiff",
        "pixelType": "F32",
        "interpolation": "RSP_BilinearInterpolation",
        "f": "image",
    })
    if data[:1] == b"{":
        raise RuntimeError(f"3DEP returned an error: {data[:300]!r}")
    with MemoryFile(data) as mem, mem.open() as ds:
        arr = ds.read(1).astype(np.float64)
        nodata = ds.nodata
    if arr.shape != (SIZE, SIZE):
        raise RuntimeError(f"expected a {SIZE}x{SIZE} DEM, got {arr.shape}")
    if nodata is not None and bool((arr == nodata).any()):
        raise RuntimeError("DEM contains nodata cells; choose a tile fully inside 3DEP coverage")
    if not bool(np.isfinite(arr).all()):
        raise RuntimeError("DEM contains non-finite values")
    return np.flipud(arr)


def quantize(heights: np.ndarray) -> tuple[float, bytes]:
    offset = float(math.floor(float(heights.min())))
    q = np.round((heights - offset) / HEIGHT_SCALE_M)
    if float(q.max()) > 65535.0:
        raise ValueError("relief exceeds the 16-bit height range")
    return offset, q.astype("<u2").tobytes()


def fetch_roads(frame: dict) -> list[tuple[str, list[tuple[float, float]]]]:
    """Road polylines in local tile coordinates (meters from the south-west sample)."""
    from rasterio.warp import transform

    src = f"EPSG:{frame['epsg']}"
    lons, lats = transform(src, "EPSG:4326",
                           [frame["x0"], frame["x1"], frame["x1"], frame["x0"]],
                           [frame["y0"], frame["y0"], frame["y1"], frame["y1"]])
    bbox = f"{min(lons)},{min(lats)},{max(lons)},{max(lats)}"
    out: list[tuple[str, list[tuple[float, float]]]] = []
    for layer in ROAD_LAYERS:
        doc = json.loads(fetch(ROADS_URL.format(layer=layer), {
            "where": "1=1",
            "geometry": bbox,
            "geometryType": "esriGeometryEnvelope",
            "inSR": 4326,
            "spatialRel": "esriSpatialRelIntersects",
            "outFields": "MTFCC",
            "returnGeometry": "true",
            "outSR": 4326,
            "f": "json",
        }))
        if "error" in doc:
            raise RuntimeError(f"TIGERweb layer {layer}: {doc['error']}")
        if doc.get("exceededTransferLimit"):
            raise RuntimeError(f"TIGERweb layer {layer}: too many features for one query")
        for feature in doc.get("features", []):
            cls = ROAD_CLASSES.get((feature.get("attributes") or {}).get("MTFCC"))
            if cls is None:
                continue
            for path in (feature.get("geometry") or {}).get("paths", []):
                xs, ys = transform("EPSG:4326", src, [p[0] for p in path], [p[1] for p in path])
                out.append((cls, [(x - frame["origin_e"], y - frame["origin_n"]) for x, y in zip(xs, ys)]))
    return out


def clip_segment(p, q, xmax: float, ymax: float):
    """Liang–Barsky clip of segment p→q to [0, xmax] × [0, ymax]; None when outside."""
    (x0, y0), (x1, y1) = p, q
    dx, dy = x1 - x0, y1 - y0
    t0, t1 = 0.0, 1.0
    for pk, qk in ((-dx, x0), (dx, xmax - x0), (-dy, y0), (dy, ymax - y0)):
        if pk == 0.0:
            if qk < 0.0:
                return None
            continue
        t = qk / pk
        if pk < 0.0:
            t0 = max(t0, t)
        else:
            t1 = min(t1, t)
        if t0 > t1:
            return None
    return (x0 + t0 * dx, y0 + t0 * dy), (x0 + t1 * dx, y0 + t1 * dy)


def clip_polyline(points, xmax: float, ymax: float) -> list[list[tuple[float, float]]]:
    runs: list[list[tuple[float, float]]] = []
    current: list[tuple[float, float]] = []
    for p, q in zip(points, points[1:]):
        clipped = clip_segment(p, q, xmax, ymax)
        if clipped is None:
            if current:
                runs.append(current)
                current = []
            continue
        a, b = clipped
        if current and math.dist(current[-1], a) < 1e-6:
            current.append(b)
        else:
            if current:
                runs.append(current)
            current = [a, b]
    if current:
        runs.append(current)
    return runs


def _length(points) -> float:
    return sum(math.dist(a, b) for a, b in zip(points, points[1:]))


def build_graph(polylines) -> dict:
    """Snap endpoints into nodes, drop duplicates and components shorter than MIN_COMPONENT_M."""
    nodes: list[tuple[float, float]] = []
    index: dict[tuple[int, int], int] = {}

    def node_id(p) -> int:
        key = (round(p[0] / SNAP_M), round(p[1] / SNAP_M))
        if key not in index:
            index[key] = len(nodes)
            nodes.append((round(p[0], 2), round(p[1], 2)))
        return index[key]

    edges = []
    seen = set()
    for cls, raw in polylines:
        pts = [(round(x, 2), round(y, 2)) for x, y in raw]
        pts = [p for i, p in enumerate(pts) if i == 0 or math.dist(p, pts[i - 1]) >= 0.01]
        if len(pts) < 2 or _length(pts) < 1.0:
            continue
        a, b = node_id(pts[0]), node_id(pts[-1])
        pts[0], pts[-1] = nodes[a], nodes[b]
        if len(pts) < 2 or _length(pts) < 1.0:
            continue
        key = (min(a, b), max(a, b), round(_length(pts)))
        if key in seen:
            continue
        seen.add(key)
        edges.append({"a": a, "b": b, "class": cls, "points": pts})

    parent = list(range(len(nodes)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for e in edges:
        parent[find(e["a"])] = find(e["b"])
    total: dict[int, float] = {}
    for e in edges:
        root = find(e["a"])
        total[root] = total.get(root, 0.0) + _length(e["points"])
    kept = [e for e in edges if total[find(e["a"])] >= MIN_COMPONENT_M]

    remap: dict[int, int] = {}
    out_nodes: list[list[float]] = []
    for e in kept:
        for end in ("a", "b"):
            if e[end] not in remap:
                remap[e[end]] = len(out_nodes)
                out_nodes.append(list(nodes[e[end]]))
    out_edges = [{
        "a": remap[e["a"]],
        "b": remap[e["b"]],
        "class": e["class"],
        "points": [list(p) for p in e["points"]],
    } for e in kept]
    return {"format": "skein-roads-v1", "nodes": out_nodes, "edges": out_edges}


def hillshade(heights: np.ndarray, azimuth_deg: float = 315.0, altitude_deg: float = 45.0) -> np.ndarray:
    """uint8 hillshade; input and output rows run south to north."""
    gy, gx = np.gradient(heights, CELL_M)
    slope = np.arctan(np.hypot(gx, gy))
    aspect = np.arctan2(-gx, gy)
    az, alt = math.radians(azimuth_deg), math.radians(altitude_deg)
    shade = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect)
    return (np.clip(shade, 0.0, 1.0) * 255.0).astype(np.uint8)


def write_preview(path: Path, heights: np.ndarray, graph: dict) -> None:
    import rasterio
    from rasterio.errors import NotGeoreferencedWarning

    shade = hillshade(heights)
    rgb = np.stack([shade, shade, shade], axis=-1)
    rows, cols = heights.shape
    for edge in graph["edges"]:
        color = ROAD_COLORS[edge["class"]]
        for (x0, y0), (x1, y1) in zip(edge["points"], edge["points"][1:]):
            steps = max(1, int(math.dist((x0, y0), (x1, y1)) / (CELL_M / 2)))
            for i in range(steps + 1):
                t = i / steps
                c = int(round((x0 + (x1 - x0) * t) / CELL_M))
                r = int(round((y0 + (y1 - y0) * t) / CELL_M))
                if 0 <= r < rows and 0 <= c < cols:
                    rgb[r, c] = color
    image = np.flipud(rgb)  # north up
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", NotGeoreferencedWarning)
        with rasterio.open(path, "w", driver="PNG", width=cols, height=rows, count=3, dtype="uint8") as dst:
            dst.write(image.transpose(2, 0, 1))


def stats(heights: np.ndarray, graph: dict) -> dict:
    degree: dict[int, int] = {}
    km: dict[str, float] = {}
    for e in graph["edges"]:
        for end in ("a", "b"):
            degree[e[end]] = degree.get(e[end], 0) + 1
        km[e["class"]] = km.get(e["class"], 0.0) + _length(e["points"]) / 1000.0
    relief = float(heights.max() - heights.min())
    road_km = sum(km.values())
    return {
        "relief_m": round(relief, 1),
        "min_m": round(float(heights.min()), 1),
        "max_m": round(float(heights.max()), 1),
        "road_km": round(road_km, 1),
        "road_km_by_class": {k: round(v, 1) for k, v in sorted(km.items())},
        "junctions": sum(1 for d in degree.values() if d >= 3),
        "dead_ends": sum(1 for d in degree.values() if d == 1),
        "meets_relief": 300.0 <= relief <= 900.0,
        "meets_roads": road_km >= 40.0,
    }


def build(tile_id: str, name: str, lat: float, lon: float, out_dir: Path) -> dict:
    frame = tile_frame(lat, lon)
    heights = fetch_dem(frame)
    offset, blob = quantize(heights)
    runs = []
    for cls, line in fetch_roads(frame):
        runs.extend((cls, run) for run in clip_polyline(line, EXTENT_M, EXTENT_M))
    graph = build_graph(runs)
    directory = out_dir / tile_id
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "height.u16").write_bytes(blob)
    header = {
        "format": "skein-terrain-v1",
        "name": name,
        "cols": SIZE,
        "rows": SIZE,
        "cell_m": CELL_M,
        "height_scale_m": HEIGHT_SCALE_M,
        "height_offset_m": offset,
        "heights": "height.u16",
        "provenance": {
            "elevation": "USGS 3DEP 1/3 arc-second via 3DEPElevation ImageServer (public domain)",
            "roads": "US Census TIGER/Line via TIGERweb Transportation (public domain)",
            "epsg": frame["epsg"],
            "origin_easting": frame["origin_e"],
            "origin_northing": frame["origin_n"],
            "center_lat": lat,
            "center_lon": lon,
        },
    }
    (directory / "tile.json").write_text(json.dumps(header, indent=2) + "\n", encoding="utf-8")
    (directory / "roads.json").write_text(json.dumps(graph, separators=(",", ":")) + "\n", encoding="utf-8")
    write_preview(directory / "preview.png", heights, graph)
    result = {"id": tile_id, "name": name, "lat": lat, "lon": lon, **stats(heights, graph)}
    (directory / "stats.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    return result


def write_summary(out_dir: Path, results: list[dict]) -> Path:
    lines = [
        "# Terrain tile shortlist",
        "",
        "Criteria (spec §5.6): relief 300–900 m, at least 40 km of roads, at least three road-connected valleys (check the preview).",
        "",
        "| id | name | relief m | roads km | junctions | dead ends | relief ok | roads ok | preview |",
        "|---|---|---:|---:|---:|---:|:-:|:-:|---|",
    ]
    for r in results:
        lines.append(
            f"| {r['id']} | {r['name']} | {r['relief_m']} | {r['road_km']} | {r['junctions']} | {r['dead_ends']} | "
            f"{'yes' if r['meets_relief'] else 'no'} | {'yes' if r['meets_roads'] else 'no'} | {r['id']}/preview.png |"
        )
    path = out_dir / "summary.md"
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--candidates", type=Path)
    parser.add_argument("--id")
    parser.add_argument("--name")
    parser.add_argument("--lat", type=float)
    parser.add_argument("--lon", type=float)
    args = parser.parse_args(argv)
    if args.candidates:
        entries = json.loads(args.candidates.read_text(encoding="utf-8"))
    elif args.id and args.lat is not None and args.lon is not None:
        entries = [{"id": args.id, "name": args.name or args.id, "lat": args.lat, "lon": args.lon}]
    else:
        parser.error("give --candidates, or --id with --lat and --lon")
    results = []
    for entry in entries:
        print(f"building {entry['id']} …", flush=True)
        results.append(build(entry["id"], entry["name"], entry["lat"], entry["lon"], args.out))
        print(json.dumps(results[-1]), flush=True)
    print(f"summary: {write_summary(args.out, results)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
```

`tools/terrain/candidates.json`:
```json
[
  { "id": "red-rock", "name": "Red Rock escarpment, NV", "lat": 36.14, "lon": -115.47 },
  { "id": "queen-valley", "name": "Queen Valley, CA", "lat": 33.97, "lon": -116.12 },
  { "id": "valley-of-fire", "name": "Valley of Fire, NV", "lat": 36.43, "lon": -114.52 },
  { "id": "panamint", "name": "Panamint Valley, CA", "lat": 36.34, "lon": -117.47 }
]
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cd tools/terrain && python -m unittest test_build_tile -v`
Expected: PASS, 7 tests.

- [ ] **Step 6: Build the shortlist**

Run from the repository root: `python tools/terrain/build_tile.py --candidates tools/terrain/candidates.json --out build/tiles`
Expected: four `building …` lines, each followed by a stats JSON line, then `summary: build/tiles/summary.md`. Each `build/tiles/<id>/` holds `tile.json`, `height.u16` (2,097,152 bytes), `roads.json`, `preview.png`, `stats.json`.

Verify the files are consistent (the Rust loader is exercised on the chosen tile in Task 16):
```bash
python - <<'EOF'
import json, pathlib
for d in sorted(pathlib.Path("build/tiles").iterdir()):
    if d.is_dir():
        h = json.loads((d / "tile.json").read_text())
        assert (d / "height.u16").stat().st_size == h["cols"] * h["rows"] * 2, d
        r = json.loads((d / "roads.json").read_text())
        print(d.name, "edges", len(r["edges"]), "nodes", len(r["nodes"]))
EOF
```
Expected: one line per tile with non-zero edge counts.

- [ ] **Step 7: Commit the pipeline**

```bash
git add tools/terrain/build_tile.py tools/terrain/test_build_tile.py tools/terrain/candidates.json
git commit -m "feat(tools): add the USGS 3DEP and TIGER terrain tile pipeline"
```

- [ ] **Step 8: Owner decision — choose the tile**

Show the owner `build/tiles/summary.md` and the four `preview.png` images (read them as images and present them side by side). Ask which tile to use, or for another center point. For a new center point, run `python tools/terrain/build_tile.py --id <id> --name "<name>" --lat <lat> --lon <lon> --out build/tiles` and repeat this step.

When the owner chooses `<id>`:
```bash
mkdir -p scenarios/tiles/<id>
cp build/tiles/<id>/tile.json build/tiles/<id>/height.u16 build/tiles/<id>/roads.json build/tiles/<id>/preview.png scenarios/tiles/<id>/
git add scenarios/tiles/<id>/tile.json scenarios/tiles/<id>/height.u16 scenarios/tiles/<id>/roads.json scenarios/tiles/<id>/preview.png
git commit -m "feat(scenarios): add the <id> terrain tile"
```
Record the chosen `<id>` and its tile name in `docs/roadmap.md` under "Open owner decisions" (mark it decided) and commit that change with the tile.

---

### Task 6: Messages, parameters, the information boundary and first decision logic

**Files:**
- Create: `crates/skein-model/src/msg.rs`, `crates/skein-model/src/params.rs`, `crates/skein-model/src/view.rs`
- Modify: `crates/skein-model/src/lib.rs` (add `pub mod msg; pub mod params; pub mod view;`)
- Create: `crates/skein-autonomy/src/patrol.rs`, `crates/skein-autonomy/src/station.rs`, `crates/skein-autonomy/tests/brains.rs`
- Modify: `crates/skein-autonomy/src/lib.rs`
- Create: `tools/check_boundary.py`

**Interfaces:**
- Consumes: `geom`, `rng::{AgentKey, AgentRng}`, `terrain::Terrain`, `roads::RoadGraph`.
- Produces:
  - `msg::{NodeId = u32, GROUND_STATION = 0, Dest { Broadcast, Node(NodeId) }, PatrolArea { center: Vec2, radius: f64 }, Payload { Heartbeat { pos: Vec3, vel: Vec3 }, PatrolArea { area: PatrolArea, seq: u64 } }, Message { from, to, sent_tick, payload }, OperatorInput { SetPatrolArea(PatrolArea) }, ScheduledInput { tick, input }}`
  - `params::DroneParams { cruise_speed, max_speed, max_accel, max_turn_rate, max_climb, max_descent, min_agl, search_agl, max_agl }` with `Default` and `validate() -> Result<(), String>`.
  - `view::{PublicMap<'a> { terrain, roads }, MissionPublic { ground_station, initial_patrol }, NavState { pos, vel }, LocalView<'a> { tick, dt, id, nav, inbox, map, mission, params, rng_key } + rng(), MotionCommand { goal, agl, speed }, Activity { Idle, Patrol }, Reason { None, Started, ReachedWaypoint, NewPatrolArea }, DecisionRecord { activity, target, reason, last_change_tick }, Outgoing { to, payload }, Intents { motion, outbox, record } + clear(), StationView<'a> { tick, dt, inbox, operator_inputs, map, mission }, StationIntents { outbox }}`
  - `skein_autonomy::{DroneAutonomy (trait: fn decide(&mut self, &LocalView, &mut Intents)), PatrolBrain::new(PatrolArea) + area() + waypoint(), StationBrain (Default) + decide(&StationView, &mut StationIntents) + fleet() -> &BTreeMap<NodeId, FleetEntry>, FleetEntry { pos, vel, reported_tick }}`; constants `ARRIVAL_RADIUS_M = 40`, `HEARTBEAT_PERIOD_TICKS = 10`, `EDGE_MARGIN_M = 200`.

- [ ] **Step 1: Write the model modules**

`crates/skein-model/src/msg.rs`:
```rust
//! Messages between participants and operator inputs. All information moves as messages.

use crate::geom::{Vec2, Vec3};
use serde::{Deserialize, Serialize};

pub type NodeId = u32;

/// The ground station is node 0; drones are nodes 1..=N.
pub const GROUND_STATION: NodeId = 0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Dest {
    Broadcast,
    Node(NodeId),
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct PatrolArea {
    pub center: Vec2,
    pub radius: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Payload {
    /// A drone's own-state report at 1 Hz. The operator's picture of its fleet comes only from these.
    Heartbeat { pos: Vec3, vel: Vec3 },
    /// Operator intent relayed by the ground station. Higher `seq` supersedes lower.
    PatrolArea { area: PatrolArea, seq: u64 },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Message {
    pub from: NodeId,
    pub to: Dest,
    pub sent_tick: u64,
    pub payload: Payload,
}

/// Operator commands. Serialized as serde's externally tagged JSON, which the web app mirrors:
/// `{"SetPatrolArea":{"center":{"e":1.0,"n":2.0},"radius":3.0}}`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum OperatorInput {
    SetPatrolArea(PatrolArea),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ScheduledInput {
    pub tick: u64,
    pub input: OperatorInput,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn operator_input_json_is_the_web_contract() {
        let input = OperatorInput::SetPatrolArea(PatrolArea { center: Vec2::new(1.0, 2.0), radius: 3.0 });
        assert_eq!(
            serde_json::to_string(&input).unwrap(),
            r#"{"SetPatrolArea":{"center":{"e":1.0,"n":2.0},"radius":3.0}}"#
        );
        let parsed: OperatorInput =
            serde_json::from_str(r#"{"SetPatrolArea":{"center":{"e":1,"n":2},"radius":3}}"#).unwrap();
        assert_eq!(parsed, input);
    }
}
```

`crates/skein-model/src/params.rs`:
```rust
//! Per-type drone parameters (spec §5.3). Scenario files may override any field.

use core::f64::consts::FRAC_PI_3;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct DroneParams {
    /// m/s
    pub cruise_speed: f64,
    /// m/s
    pub max_speed: f64,
    /// m/s², horizontal
    pub max_accel: f64,
    /// rad/s
    pub max_turn_rate: f64,
    /// m/s
    pub max_climb: f64,
    /// m/s
    pub max_descent: f64,
    /// m above ground: the terrain-following guard
    pub min_agl: f64,
    /// m above ground while searching
    pub search_agl: f64,
    /// m above ground
    pub max_agl: f64,
}

impl Default for DroneParams {
    fn default() -> Self {
        Self {
            cruise_speed: 18.0,
            max_speed: 25.0,
            max_accel: 4.0,
            max_turn_rate: FRAC_PI_3,
            max_climb: 5.0,
            max_descent: 5.0,
            min_agl: 60.0,
            search_agl: 250.0,
            max_agl: 400.0,
        }
    }
}

impl DroneParams {
    pub fn validate(&self) -> Result<(), String> {
        let fields = [
            ("cruise_speed", self.cruise_speed),
            ("max_speed", self.max_speed),
            ("max_accel", self.max_accel),
            ("max_turn_rate", self.max_turn_rate),
            ("max_climb", self.max_climb),
            ("max_descent", self.max_descent),
            ("min_agl", self.min_agl),
            ("search_agl", self.search_agl),
            ("max_agl", self.max_agl),
        ];
        for (name, value) in fields {
            if !(value.is_finite() && value > 0.0) {
                return Err(format!("drone.{name} must be positive, found {value}"));
            }
        }
        if self.cruise_speed > self.max_speed {
            return Err("drone.cruise_speed must not exceed drone.max_speed".into());
        }
        if !(self.min_agl < self.search_agl && self.search_agl <= self.max_agl) {
            return Err("drone altitudes must satisfy min_agl < search_agl <= max_agl".into());
        }
        Ok(())
    }
}
```

`crates/skein-model/src/view.rs`:
```rust
//! The information boundary. Decision code receives only these views and writes only intents.

use crate::geom::{Vec2, Vec3};
use crate::msg::{Dest, Message, NodeId, OperatorInput, PatrolArea, Payload};
use crate::params::DroneParams;
use crate::rng::{AgentKey, AgentRng};
use crate::roads::RoadGraph;
use crate::terrain::Terrain;
use serde::{Deserialize, Serialize};

/// Knowledge every participant holds before the mission: the terrain and the road network.
#[derive(Clone, Copy)]
pub struct PublicMap<'a> {
    pub terrain: &'a Terrain,
    pub roads: &'a RoadGraph,
}

/// Public mission data.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct MissionPublic {
    pub ground_station: Vec2,
    pub initial_patrol: PatrolArea,
}

/// A drone's own navigation solution. M0 fills it from truth; M4 adds drift and GPS denial.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct NavState {
    pub pos: Vec3,
    pub vel: Vec3,
}

/// Everything a drone's decision may use.
pub struct LocalView<'a> {
    pub tick: u64,
    pub dt: f64,
    pub id: NodeId,
    pub nav: NavState,
    /// Messages delivered to this drone this tick.
    pub inbox: &'a [Message],
    pub map: PublicMap<'a>,
    pub mission: &'a MissionPublic,
    pub params: &'a DroneParams,
    pub rng_key: AgentKey,
}

impl LocalView<'_> {
    /// This drone's randomness for this tick.
    pub fn rng(&self) -> AgentRng {
        AgentRng::new(self.rng_key, self.tick)
    }
}

/// Horizontal goal, height above ground and speed for the flight controller.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct MotionCommand {
    pub goal: Vec2,
    pub agl: f64,
    pub speed: f64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Activity {
    #[default]
    Idle,
    Patrol,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Reason {
    #[default]
    None,
    Started,
    ReachedWaypoint,
    NewPatrolArea,
}

/// Why a drone is doing what it is doing. Powers the "why?" panel.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DecisionRecord {
    pub activity: Activity,
    pub target: Option<Vec2>,
    pub reason: Reason,
    pub last_change_tick: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Outgoing {
    pub to: Dest,
    pub payload: Payload,
}

/// A drone's outputs for one tick.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Intents {
    pub motion: Option<MotionCommand>,
    pub outbox: Vec<Outgoing>,
    pub record: DecisionRecord,
}

impl Intents {
    pub fn clear(&mut self) {
        self.motion = None;
        self.outbox.clear();
        self.record = DecisionRecord::default();
    }
}

/// Everything the ground station may use.
pub struct StationView<'a> {
    pub tick: u64,
    pub dt: f64,
    pub inbox: &'a [Message],
    /// Operator inputs applied this tick, in order.
    pub operator_inputs: &'a [OperatorInput],
    pub map: PublicMap<'a>,
    pub mission: &'a MissionPublic,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct StationIntents {
    pub outbox: Vec<Outgoing>,
}
```

Add to `crates/skein-model/src/lib.rs`:
```rust
pub mod msg;
pub mod params;
pub mod view;
```

- [ ] **Step 2: Write the failing autonomy tests**

`crates/skein-autonomy/tests/brains.rs`:
```rust
use skein_autonomy::{DroneAutonomy, HEARTBEAT_PERIOD_TICKS, PatrolBrain, StationBrain};
use skein_model::geom::{Vec2, Vec3};
use skein_model::msg::{Dest, GROUND_STATION, Message, OperatorInput, PatrolArea, Payload};
use skein_model::params::DroneParams;
use skein_model::rng::AgentKey;
use skein_model::roads::RoadGraph;
use skein_model::terrain::Terrain;
use skein_model::view::{
    Intents, LocalView, MissionPublic, NavState, PublicMap, Reason, StationIntents, StationView,
};

struct World {
    terrain: Terrain,
    roads: RoadGraph,
    mission: MissionPublic,
    params: DroneParams,
}

fn world() -> World {
    // 1,000 m square, flat at 500 m.
    let area = PatrolArea { center: Vec2::new(500.0, 500.0), radius: 250.0 };
    World {
        terrain: Terrain::from_heights("flat", 101, 101, 10.0, vec![500.0; 101 * 101]).unwrap(),
        roads: RoadGraph::empty(),
        mission: MissionPublic { ground_station: Vec2::new(500.0, 500.0), initial_patrol: area },
        params: DroneParams::default(),
    }
}

fn view<'a>(w: &'a World, tick: u64, id: u32, pos: Vec2, inbox: &'a [Message]) -> LocalView<'a> {
    LocalView {
        tick,
        dt: 0.1,
        id,
        nav: NavState { pos: pos.with_up(750.0), vel: Vec3::ZERO },
        inbox,
        map: PublicMap { terrain: &w.terrain, roads: &w.roads },
        mission: &w.mission,
        params: &w.params,
        rng_key: AgentKey::derive(9, id),
    }
}

fn area_msg(from: u32, seq: u64, center: Vec2) -> Message {
    Message {
        from,
        to: Dest::Broadcast,
        sent_tick: 1,
        payload: Payload::PatrolArea { area: PatrolArea { center, radius: 100.0 }, seq },
    }
}

#[test]
fn patrol_picks_waypoints_inside_the_area() {
    let w = world();
    for tick in 0..200 {
        let mut brain = PatrolBrain::new(w.mission.initial_patrol);
        let mut out = Intents::default();
        brain.decide(&view(&w, tick, 3, Vec2::new(500.0, 500.0), &[]), &mut out);
        let wp = brain.waypoint().unwrap();
        assert!((wp - Vec2::new(500.0, 500.0)).norm() <= 250.0 + 1e-9);
        assert_eq!(out.motion.unwrap().goal, wp);
        assert_eq!(out.motion.unwrap().agl, w.params.search_agl);
    }
}

#[test]
fn patrol_waypoints_keep_a_margin_from_the_tile_edge() {
    let w = world();
    let mut brain = PatrolBrain::new(PatrolArea { center: Vec2::new(0.0, 0.0), radius: 400.0 });
    for tick in 0..200 {
        let mut out = Intents::default();
        let here = brain.waypoint().unwrap_or(Vec2::new(10.0, 10.0));
        brain.decide(&view(&w, tick, 4, here, &[]), &mut out);
        let wp = brain.waypoint().unwrap();
        assert!((200.0..=800.0).contains(&wp.e) && (200.0..=800.0).contains(&wp.n), "{wp:?}");
    }
}

#[test]
fn patrol_adopts_only_newer_areas_from_the_ground_station() {
    let w = world();
    let mut brain = PatrolBrain::new(w.mission.initial_patrol);
    let mut out = Intents::default();
    let from_peer = [area_msg(3, 5, Vec2::new(100.0, 100.0))];
    brain.decide(&view(&w, 1, 1, Vec2::new(500.0, 500.0), &from_peer), &mut out);
    assert_eq!(brain.area(), w.mission.initial_patrol);

    let newer = [area_msg(GROUND_STATION, 5, Vec2::new(300.0, 300.0))];
    brain.decide(&view(&w, 2, 1, Vec2::new(500.0, 500.0), &newer), &mut out);
    assert_eq!(brain.area().center, Vec2::new(300.0, 300.0));
    assert_eq!(out.record.reason, Reason::NewPatrolArea);
    assert_eq!(out.record.last_change_tick, 2);

    let older = [area_msg(GROUND_STATION, 4, Vec2::new(700.0, 700.0))];
    brain.decide(&view(&w, 3, 1, Vec2::new(500.0, 500.0), &older), &mut out);
    assert_eq!(brain.area().center, Vec2::new(300.0, 300.0));
}

#[test]
fn arriving_selects_a_new_waypoint() {
    let w = world();
    let mut brain = PatrolBrain::new(w.mission.initial_patrol);
    let mut out = Intents::default();
    brain.decide(&view(&w, 1, 2, Vec2::new(500.0, 500.0), &[]), &mut out);
    let first = brain.waypoint().unwrap();
    brain.decide(&view(&w, 2, 2, first, &[]), &mut out);
    assert_ne!(brain.waypoint().unwrap(), first);
    assert_eq!(out.record.reason, Reason::ReachedWaypoint);
}

#[test]
fn heartbeat_once_per_period() {
    let w = world();
    let mut brain = PatrolBrain::new(w.mission.initial_patrol);
    let mut beats = 0;
    for tick in 0..100 {
        let mut out = Intents::default();
        brain.decide(&view(&w, tick, 7, Vec2::new(500.0, 500.0), &[]), &mut out);
        beats += out.outbox.iter().filter(|o| matches!(o.payload, Payload::Heartbeat { .. })).count();
    }
    assert_eq!(beats as u64, 100 / HEARTBEAT_PERIOD_TICKS);
}

#[test]
fn station_keeps_the_newest_heartbeat_and_relays_operator_intent() {
    let w = world();
    let map = PublicMap { terrain: &w.terrain, roads: &w.roads };
    let beat = |sent_tick, e| Message {
        from: 4,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::Heartbeat { pos: Vec3::new(e, 0.0, 0.0), vel: Vec3::ZERO },
    };
    let mut station = StationBrain::default();
    let mut out = StationIntents::default();
    let inbox = [beat(20, 2.0), beat(10, 1.0)];
    let first = OperatorInput::SetPatrolArea(PatrolArea { center: Vec2::new(1.0, 1.0), radius: 10.0 });
    let second = OperatorInput::SetPatrolArea(PatrolArea { center: Vec2::new(2.0, 2.0), radius: 10.0 });
    let inputs = [first, second];
    station.decide(
        &StationView { tick: 21, dt: 0.1, inbox: &inbox, operator_inputs: &inputs, map, mission: &w.mission },
        &mut out,
    );
    let entry = station.fleet()[&4];
    assert_eq!((entry.reported_tick, entry.pos.e), (20, 2.0));
    let seqs: Vec<u64> = out
        .outbox
        .iter()
        .map(|o| match o.payload {
            Payload::PatrolArea { seq, .. } => seq,
            Payload::Heartbeat { .. } => panic!("station sends no heartbeats"),
        })
        .collect();
    assert_eq!(seqs, vec![1, 2]);
    assert!(out.outbox.iter().all(|o| o.to == Dest::Broadcast));
}
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `cargo test -p skein-autonomy`
Expected: FAIL to compile ("unresolved imports `skein_autonomy::DroneAutonomy`").

- [ ] **Step 4: Implement the decision logic**

`crates/skein-autonomy/src/lib.rs`:
```rust
//! Decision logic for drones and the ground station.
//!
//! This crate depends only on `skein-model`, so it cannot name world truth. Everything a
//! decision uses arrives through a `LocalView` or a `StationView`.

pub mod patrol;
pub mod station;

pub use patrol::{ARRIVAL_RADIUS_M, EDGE_MARGIN_M, HEARTBEAT_PERIOD_TICKS, PatrolBrain};
pub use station::{FleetEntry, StationBrain};

use skein_model::view::{Intents, LocalView};

/// A drone decision policy, called once per tick with the drone's local view.
pub trait DroneAutonomy {
    fn decide(&mut self, view: &LocalView<'_>, out: &mut Intents);
}
```

`crates/skein-autonomy/src/patrol.rs`:
```rust
//! M0 patrol: fly random waypoints inside the current patrol area and report position at 1 Hz.

use crate::DroneAutonomy;
use core::f64::consts::TAU;
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::msg::{Dest, GROUND_STATION, PatrolArea, Payload};
use skein_model::view::{Activity, DecisionRecord, Intents, LocalView, MotionCommand, Outgoing, Reason};

pub const ARRIVAL_RADIUS_M: f64 = 40.0;
pub const HEARTBEAT_PERIOD_TICKS: u64 = 10;
pub const EDGE_MARGIN_M: f64 = 200.0;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PatrolBrain {
    area: PatrolArea,
    area_seq: Option<u64>,
    waypoint: Option<Vec2>,
    record: DecisionRecord,
}

impl PatrolBrain {
    pub fn new(area: PatrolArea) -> Self {
        Self { area, area_seq: None, waypoint: None, record: DecisionRecord::default() }
    }

    pub fn area(&self) -> PatrolArea {
        self.area
    }

    pub fn waypoint(&self) -> Option<Vec2> {
        self.waypoint
    }

    fn change(&mut self, tick: u64, reason: Reason) {
        self.record.reason = reason;
        self.record.last_change_tick = tick;
    }
}

impl DroneAutonomy for PatrolBrain {
    fn decide(&mut self, view: &LocalView<'_>, out: &mut Intents) {
        for msg in view.inbox {
            if msg.from != GROUND_STATION {
                continue;
            }
            if let Payload::PatrolArea { area, seq } = msg.payload
                && self.area_seq.is_none_or(|s| seq > s)
            {
                self.area = area;
                self.area_seq = Some(seq);
                self.waypoint = None;
                self.change(view.tick, Reason::NewPatrolArea);
            }
        }

        let here = view.nav.pos.horiz();
        if let Some(wp) = self.waypoint
            && (wp - here).norm() < ARRIVAL_RADIUS_M
        {
            self.waypoint = None;
            self.change(view.tick, Reason::ReachedWaypoint);
        }

        let waypoint = match self.waypoint {
            Some(wp) => wp,
            None => {
                let mut rng = view.rng();
                let radius = self.area.radius * rng.unit().sqrt();
                let theta = TAU * rng.unit();
                let candidate = self.area.center + Vec2::from_heading(theta) * radius;
                let wp = view.map.terrain.clamp_with_margin(candidate, EDGE_MARGIN_M);
                if self.record.activity == Activity::Idle {
                    self.change(view.tick, Reason::Started);
                }
                self.record.activity = Activity::Patrol;
                self.waypoint = Some(wp);
                wp
            }
        };
        self.record.target = Some(waypoint);
        out.motion = Some(MotionCommand {
            goal: waypoint,
            agl: view.params.search_agl,
            speed: view.params.cruise_speed,
        });

        if (view.tick + u64::from(view.id)) % HEARTBEAT_PERIOD_TICKS == 0 {
            out.outbox.push(Outgoing {
                to: Dest::Broadcast,
                payload: Payload::Heartbeat { pos: view.nav.pos, vel: view.nav.vel },
            });
        }
        out.record = self.record.clone();
    }
}
```

`crates/skein-autonomy/src/station.rs`:
```rust
//! M0 ground station: builds the operator's picture of its own fleet from heartbeats and relays
//! operator intent to the fleet.

use serde::{Deserialize, Serialize};
use skein_model::geom::Vec3;
use skein_model::msg::{Dest, NodeId, OperatorInput, Payload};
use skein_model::view::{Outgoing, StationIntents, StationView};
use std::collections::BTreeMap;

/// The latest heartbeat received from one drone.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct FleetEntry {
    pub pos: Vec3,
    pub vel: Vec3,
    pub reported_tick: u64,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct StationBrain {
    fleet: BTreeMap<NodeId, FleetEntry>,
    patrol_seq: u64,
}

impl StationBrain {
    pub fn fleet(&self) -> &BTreeMap<NodeId, FleetEntry> {
        &self.fleet
    }

    pub fn decide(&mut self, view: &StationView<'_>, out: &mut StationIntents) {
        for msg in view.inbox {
            if let Payload::Heartbeat { pos, vel } = msg.payload
                && self.fleet.get(&msg.from).is_none_or(|e| msg.sent_tick >= e.reported_tick)
            {
                self.fleet.insert(msg.from, FleetEntry { pos, vel, reported_tick: msg.sent_tick });
            }
        }
        for input in view.operator_inputs {
            match input {
                OperatorInput::SetPatrolArea(area) => {
                    self.patrol_seq += 1;
                    out.outbox.push(Outgoing {
                        to: Dest::Broadcast,
                        payload: Payload::PatrolArea { area: *area, seq: self.patrol_seq },
                    });
                }
            }
        }
    }
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cargo test -p skein-model -p skein-autonomy`
Expected: PASS (model: 24 tests; autonomy: 6 tests).

- [ ] **Step 6: Add the information-boundary check**

`tools/check_boundary.py`:
```python
#!/usr/bin/env python3
"""Fail if the crate-level information boundary is broken.

skein-autonomy may depend only on skein-model among workspace crates, because skein-engine is
where world truth lives. skein-model depends on no workspace crate.
"""
import json
import subprocess
import sys

FORBIDDEN = {
    "skein-model": {"skein-autonomy", "skein-engine", "skein-wasm", "skein-cli"},
    "skein-autonomy": {"skein-engine", "skein-wasm", "skein-cli"},
}


def main() -> int:
    meta = json.loads(subprocess.run(
        ["cargo", "metadata", "--format-version", "1"],
        check=True, capture_output=True, text=True,
    ).stdout)
    name_of = {p["id"]: p["name"] for p in meta["packages"]}
    id_of = {p["name"]: p["id"] for p in meta["packages"] if p["source"] is None}
    deps = {n["id"]: n["deps"] for n in meta["resolve"]["nodes"]}

    def closure(root: str) -> set[str]:
        seen, stack = set(), [root]
        while stack:
            for dep in deps[stack.pop()]:
                if not any(k["kind"] in (None, "build") for k in dep["dep_kinds"]):
                    continue
                if dep["pkg"] not in seen:
                    seen.add(dep["pkg"])
                    stack.append(dep["pkg"])
        return {name_of[p] for p in seen}

    failures = []
    for crate, forbidden in FORBIDDEN.items():
        bad = closure(id_of[crate]) & forbidden
        if bad:
            failures.append(f"{crate} depends on {sorted(bad)}")
    if failures:
        print("information boundary broken: " + "; ".join(failures))
        return 1
    print("information boundary ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
```

Run: `python tools/check_boundary.py`
Expected: `information boundary ok`.

Prove it bites: temporarily add `skein-engine.workspace = true` under `[dependencies]` in `crates/skein-autonomy/Cargo.toml`, run the check. Expected: `information boundary broken: skein-autonomy depends on ['skein-engine']` and exit code 1. (Cargo may also report a dependency cycle once the engine depends on autonomy; either failure is the point.) Revert the change.

- [ ] **Step 7: Lint, format, commit**

```bash
cargo clippy --workspace --all-targets -- -D warnings && cargo fmt --all --check
git add crates/skein-model/src crates/skein-autonomy tools/check_boundary.py
git commit -m "feat(autonomy): add the information boundary, patrol and ground-station logic"
```

---

### Task 7: Scenario bundle and synthetic test world

**Files:**
- Create: `crates/skein-engine/src/scenario.rs`, `crates/skein-engine/src/testworld.rs`
- Modify: `crates/skein-engine/src/lib.rs`

**Interfaces:**
- Consumes: `Terrain::from_parts`, `RoadGraph::from_json`, `DroneParams`, `PatrolArea`, `encode_heights`, `TerrainHeader`.
- Produces:
  - `SCENARIO_FORMAT = "skein-scenario-v1"`; `Scenario { format, name, terrain, roads, duration_s, ground_station: Vec2, fleet: FleetSpec { count, launch_center, launch_radius }, vehicles: VehicleSpec { count }, patrol: PatrolArea, drone: DroneParams }` with `Scenario::from_json`.
  - `ScenarioBundle { scenario, terrain, roads }` (Clone, Debug, PartialEq) with `from_parts(scenario_json, terrain_header_json, height_bytes, roads_json)`, `validate()`, `duration_ticks()`.
  - `ScenarioError { Json(String), Terrain(TerrainError), Roads(RoadError), Invalid(String) }` with `Display`.
  - `testworld::{TEST_WORLD_NAME = "test-ridges", TestWorldFiles { scenario_json, terrain_header_json, heights, roads_json }, test_ridges_files(), test_ridges_bundle()}`.
  - `lib.rs` defines `TICK_HZ: u32 = 10` and `DT: f64 = 0.1`; later modules use them as `crate::TICK_HZ` and `crate::DT`.

- [ ] **Step 1: Write the failing tests**

`crates/skein-engine/src/scenario.rs` (tests only for now):
```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::testworld::test_ridges_files;

    fn with(edit: impl FnOnce(&mut Scenario)) -> Result<ScenarioBundle, ScenarioError> {
        let f = test_ridges_files();
        let mut s = Scenario::from_json(&f.scenario_json).unwrap();
        edit(&mut s);
        ScenarioBundle::from_parts(&serde_json::to_string(&s).unwrap(), &f.terrain_header_json, &f.heights, &f.roads_json)
    }

    #[test]
    fn test_world_files_form_a_valid_bundle() {
        let b = with(|_| {}).unwrap();
        assert_eq!(b.terrain.name(), "test-ridges");
        assert_eq!(b.scenario.fleet.count, 8);
        assert_eq!(b.duration_ticks(), 6000);
        assert!(!b.roads.is_empty());
    }

    #[test]
    fn rejects_points_outside_the_tile() {
        let err = with(|s| s.ground_station = Vec2::new(-10.0, 50.0)).unwrap_err();
        assert!(err.to_string().contains("ground_station"), "{err}");
        let err = with(|s| s.patrol.center = Vec2::new(10_000.0, 50.0)).unwrap_err();
        assert!(err.to_string().contains("patrol.center"), "{err}");
    }

    #[test]
    fn rejects_bad_values() {
        assert!(with(|s| s.duration_s = 0.0).is_err());
        assert!(with(|s| s.patrol.radius = -1.0).is_err());
        assert!(with(|s| s.fleet.launch_radius = f64::NAN).is_err());
        assert!(with(|s| s.format = "other".into()).is_err());
        let err = with(|s| s.drone.min_agl = 500.0).unwrap_err();
        assert!(err.to_string().contains("min_agl"), "{err}");
    }

    #[test]
    fn rejects_vehicles_without_roads() {
        let f = test_ridges_files();
        let empty = r#"{"format":"skein-roads-v1","nodes":[],"edges":[]}"#;
        let err = ScenarioBundle::from_parts(&f.scenario_json, &f.terrain_header_json, &f.heights, empty).unwrap_err();
        assert!(err.to_string().contains("road graph is empty"), "{err}");
    }

    #[test]
    fn reports_which_file_is_broken() {
        let f = test_ridges_files();
        let e = ScenarioBundle::from_parts("{", &f.terrain_header_json, &f.heights, &f.roads_json).unwrap_err();
        assert!(e.to_string().starts_with("scenario JSON"), "{e}");
        let e = ScenarioBundle::from_parts(&f.scenario_json, &f.terrain_header_json, &f.heights[1..], &f.roads_json).unwrap_err();
        assert!(e.to_string().starts_with("terrain"), "{e}");
        let e = ScenarioBundle::from_parts(&f.scenario_json, &f.terrain_header_json, &f.heights, "[").unwrap_err();
        assert!(e.to_string().starts_with("roads"), "{e}");
        let unknown = f.scenario_json.replacen('{', r#"{"surprise": 1,"#, 1);
        assert!(ScenarioBundle::from_parts(&unknown, &f.terrain_header_json, &f.heights, &f.roads_json).is_err());
    }
}
```

`crates/skein-engine/src/lib.rs` becomes:
```rust
//! The Skein simulation engine: world truth, physics, the channel, the tick loop and frames.

pub mod scenario;
pub mod testworld;

pub use scenario::{Scenario, ScenarioBundle, ScenarioError};

/// Engine version reported to the UI and recorded with sessions.
pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");
/// Simulation ticks per second.
pub const TICK_HZ: u32 = 10;
/// Seconds per tick.
pub const DT: f64 = 0.1;
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-engine`
Expected: FAIL to compile (missing `Scenario`, `testworld`).

- [ ] **Step 3: Implement the scenario bundle**

Insert above the tests in `crates/skein-engine/src/scenario.rs`:
```rust
//! Scenario files and the loaded bundle the engine runs.

use crate::TICK_HZ;
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::msg::PatrolArea;
use skein_model::params::DroneParams;
use skein_model::roads::{RoadError, RoadGraph};
use skein_model::terrain::{Terrain, TerrainError};

pub const SCENARIO_FORMAT: &str = "skein-scenario-v1";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scenario {
    pub format: String,
    pub name: String,
    /// Terrain header file, relative to the scenario file.
    pub terrain: String,
    /// Road graph file, relative to the scenario file.
    pub roads: String,
    pub duration_s: f64,
    pub ground_station: Vec2,
    pub fleet: FleetSpec,
    pub vehicles: VehicleSpec,
    pub patrol: PatrolArea,
    #[serde(default)]
    pub drone: DroneParams,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FleetSpec {
    pub count: u32,
    pub launch_center: Vec2,
    pub launch_radius: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VehicleSpec {
    pub count: u32,
}

#[derive(Clone, Debug, PartialEq)]
pub enum ScenarioError {
    Json(String),
    Terrain(TerrainError),
    Roads(RoadError),
    Invalid(String),
}

impl std::fmt::Display for ScenarioError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Json(m) => write!(f, "scenario JSON: {m}"),
            Self::Terrain(e) => write!(f, "terrain: {e}"),
            Self::Roads(e) => write!(f, "roads: {e}"),
            Self::Invalid(m) => write!(f, "invalid scenario: {m}"),
        }
    }
}

impl std::error::Error for ScenarioError {}

impl Scenario {
    pub fn from_json(json: &str) -> Result<Self, ScenarioError> {
        serde_json::from_str(json).map_err(|e| ScenarioError::Json(e.to_string()))
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct ScenarioBundle {
    pub scenario: Scenario,
    pub terrain: Terrain,
    pub roads: RoadGraph,
}

fn invalid(message: String) -> Result<(), ScenarioError> {
    Err(ScenarioError::Invalid(message))
}

impl ScenarioBundle {
    pub fn from_parts(
        scenario_json: &str,
        terrain_header_json: &str,
        height_bytes: &[u8],
        roads_json: &str,
    ) -> Result<Self, ScenarioError> {
        let scenario = Scenario::from_json(scenario_json)?;
        let terrain = Terrain::from_parts(terrain_header_json, height_bytes).map_err(ScenarioError::Terrain)?;
        let roads = RoadGraph::from_json(roads_json).map_err(ScenarioError::Roads)?;
        let bundle = Self { scenario, terrain, roads };
        bundle.validate()?;
        Ok(bundle)
    }

    pub fn validate(&self) -> Result<(), ScenarioError> {
        let s = &self.scenario;
        if s.format != SCENARIO_FORMAT {
            return invalid(format!("expected format {SCENARIO_FORMAT}, found {}", s.format));
        }
        if !(s.duration_s.is_finite() && s.duration_s > 0.0) {
            return invalid(format!("duration_s must be positive, found {}", s.duration_s));
        }
        for (label, p) in [
            ("ground_station", s.ground_station),
            ("fleet.launch_center", s.fleet.launch_center),
            ("patrol.center", s.patrol.center),
        ] {
            if !self.terrain.contains(p) {
                return invalid(format!(
                    "{label} ({:.0}, {:.0}) is outside the {:.0} × {:.0} m tile",
                    p.e,
                    p.n,
                    self.terrain.width_m(),
                    self.terrain.depth_m()
                ));
            }
        }
        if !(s.fleet.launch_radius.is_finite() && s.fleet.launch_radius >= 0.0) {
            return invalid(format!("fleet.launch_radius must be non-negative, found {}", s.fleet.launch_radius));
        }
        if !(s.patrol.radius.is_finite() && s.patrol.radius > 0.0) {
            return invalid(format!("patrol.radius must be positive, found {}", s.patrol.radius));
        }
        if s.vehicles.count > 0 && self.roads.is_empty() {
            return invalid(format!("vehicles.count is {} but the road graph is empty", s.vehicles.count));
        }
        s.drone.validate().map_err(ScenarioError::Invalid)
    }

    pub fn duration_ticks(&self) -> u64 {
        (self.scenario.duration_s * f64::from(TICK_HZ)).round() as u64
    }
}
```

- [ ] **Step 4: Implement the test world**

`crates/skein-engine/src/testworld.rs`:
```rust
//! A small deterministic world for tests, benchmarks and the parity check.
//!
//! 128 × 128 samples at 20 m (2.54 km square): north–south ridges with a gentle east–west swell,
//! a perimeter road loop and two diagonal trails that meet in the middle. `skein gen-test-tile`
//! writes these exact files to `scenarios/`.

use crate::scenario::{FleetSpec, SCENARIO_FORMAT, Scenario, ScenarioBundle, VehicleSpec};
use core::f64::consts::TAU;
use skein_model::geom::Vec2;
use skein_model::msg::PatrolArea;
use skein_model::params::DroneParams;
use skein_model::roads::{RoadClass, RoadGraph};
use skein_model::terrain::{TERRAIN_FORMAT, TerrainHeader, encode_heights};

pub const TEST_WORLD_NAME: &str = "test-ridges";
const COLS: u32 = 128;
const ROWS: u32 = 128;
const CELL: f64 = 20.0;
const OFFSET: f64 = 600.0;
const SCALE: f64 = 0.1;

pub struct TestWorldFiles {
    pub scenario_json: String,
    pub terrain_header_json: String,
    pub heights: Vec<u8>,
    pub roads_json: String,
}

fn height(e: f64, n: f64) -> f64 {
    800.0 + 50.0 * libm::sin(TAU * e / 1270.0) + 30.0 * libm::sin(TAU * n / 1905.0)
}

/// Straight polyline with a vertex at least every 100 m.
fn line(a: Vec2, b: Vec2) -> Vec<Vec2> {
    let steps = ((b - a).norm() / 100.0).ceil().max(1.0) as u32;
    (0..=steps).map(|i| a + (b - a) * (f64::from(i) / f64::from(steps))).collect()
}

fn test_roads() -> RoadGraph {
    let (lo, hi, mid) = (300.0, 2240.0, 1270.0);
    let nodes = vec![
        Vec2::new(lo, lo),
        Vec2::new(hi, lo),
        Vec2::new(hi, hi),
        Vec2::new(lo, hi),
        Vec2::new(mid, mid),
    ];
    let edges = vec![
        (0, 1, RoadClass::Primary, line(nodes[0], nodes[1])),
        (1, 2, RoadClass::Secondary, line(nodes[1], nodes[2])),
        (2, 3, RoadClass::Local, line(nodes[2], nodes[3])),
        (3, 0, RoadClass::Local, line(nodes[3], nodes[0])),
        (0, 4, RoadClass::Trail, line(nodes[0], nodes[4])),
        (4, 2, RoadClass::Trail, line(nodes[4], nodes[2])),
    ];
    RoadGraph::from_parts(nodes, edges).expect("test roads are valid")
}

pub fn test_ridges_files() -> TestWorldFiles {
    let mut heights_m = Vec::with_capacity((COLS * ROWS) as usize);
    for r in 0..ROWS {
        for c in 0..COLS {
            heights_m.push(height(f64::from(c) * CELL, f64::from(r) * CELL));
        }
    }
    let header = TerrainHeader {
        format: TERRAIN_FORMAT.to_owned(),
        name: TEST_WORLD_NAME.to_owned(),
        cols: COLS,
        rows: ROWS,
        cell_m: CELL,
        height_scale_m: SCALE,
        height_offset_m: OFFSET,
        heights: "height.u16".to_owned(),
        provenance: Some(serde_json::json!({ "generator": "skein_engine::testworld" })),
    };
    let center = Vec2::new(1270.0, 1270.0);
    let scenario = Scenario {
        format: SCENARIO_FORMAT.to_owned(),
        name: "Test Ridges".to_owned(),
        terrain: "tiles/test-ridges/tile.json".to_owned(),
        roads: "tiles/test-ridges/roads.json".to_owned(),
        duration_s: 600.0,
        ground_station: center,
        fleet: FleetSpec { count: 8, launch_center: center, launch_radius: 200.0 },
        vehicles: VehicleSpec { count: 4 },
        patrol: PatrolArea { center, radius: 1000.0 },
        drone: DroneParams::default(),
    };
    TestWorldFiles {
        scenario_json: serde_json::to_string_pretty(&scenario).expect("scenario serializes"),
        terrain_header_json: serde_json::to_string_pretty(&header).expect("header serializes"),
        heights: encode_heights(&heights_m, OFFSET, SCALE),
        roads_json: test_roads().to_json(),
    }
}

/// The test world exactly as the engine sees it when loaded from its files.
pub fn test_ridges_bundle() -> ScenarioBundle {
    let f = test_ridges_files();
    ScenarioBundle::from_parts(&f.scenario_json, &f.terrain_header_json, &f.heights, &f.roads_json)
        .expect("test world is valid")
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cargo test -p skein-engine`
Expected: PASS, 5 tests.

- [ ] **Step 6: Lint, format, commit**

```bash
cargo clippy --workspace --all-targets -- -D warnings && cargo fmt --all --check
git add crates/skein-engine/src
git commit -m "feat(engine): add scenario bundles and the synthetic test world"
```

---

### Task 8: Drone kinematics

**Files:**
- Create: `crates/skein-engine/src/kinematics.rs`
- Modify: `crates/skein-engine/src/lib.rs` (add `pub mod kinematics;`)

**Interfaces:**
- Consumes: `Terrain`, `DroneParams`, `MotionCommand`, `geom::{Vec2, Vec3, wrap_angle}`.
- Produces: `Kinematics { pub pos: Vec3, pub vel: Vec3 }` (serde, Copy); `step(k: &mut Kinematics, cmd: Option<&MotionCommand>, p: &DroneParams, terrain: &Terrain, dt: f64) -> bool` (returns true when the clearance guard intervened); constants `LOOKAHEAD_S = 3.0`, `VERTICAL_TIME_CONSTANT_S = 2.0`, `GUARD_FRACTION = 0.5`, `MIN_SPEED_FRACTION = 0.2`, `TURN_MIN_SPEED = 2.0` (below this the drone turns freely, as a multirotor can), `STOP_RADIUS_M = 0.5`.

- [ ] **Step 1: Write the failing tests**

`crates/skein-engine/src/kinematics.rs` (tests only):
```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::testworld::test_ridges_bundle;
    use skein_model::geom::{Vec2, Vec3, wrap_angle};
    use skein_model::params::DroneParams;
    use skein_model::terrain::Terrain;
    use skein_model::view::MotionCommand;

    const DT: f64 = 0.1;

    fn cmd(e: f64, n: f64) -> MotionCommand {
        MotionCommand { goal: Vec2::new(e, n), agl: 250.0, speed: 18.0 }
    }

    fn flat() -> Terrain {
        Terrain::from_heights("flat", 201, 201, 10.0, vec![0.0; 201 * 201]).unwrap()
    }

    #[test]
    fn respects_acceleration_turn_and_climb_limits() {
        let p = DroneParams::default();
        let t = flat();
        let mut k = Kinematics { pos: Vec3::new(1000.0, 200.0, 250.0), vel: Vec3::new(0.0, 18.0, 0.0) };
        // Reverse direction and climb: every limit is exercised.
        let c = MotionCommand { goal: Vec2::new(1000.0, 100.0), agl: 400.0, speed: 18.0 };
        for _ in 0..300 {
            let before = k;
            step(&mut k, Some(&c), &p, &t, DT);
            let dv = (k.vel.horiz() - before.vel.horiz()).norm();
            assert!(dv <= p.max_accel * DT + 1e-9, "dv {dv}");
            if before.vel.horiz().norm() >= TURN_MIN_SPEED && k.vel.horiz().norm() >= TURN_MIN_SPEED {
                let turn = wrap_angle(k.vel.horiz().heading() - before.vel.horiz().heading()).abs();
                assert!(turn <= p.max_turn_rate * DT + 1e-9, "turn {turn}");
            }
            assert!((-p.max_descent - 1e-9..=p.max_climb + 1e-9).contains(&k.vel.u));
            assert!(k.vel.horiz().norm() <= p.max_speed + 1e-9);
        }
    }

    #[test]
    fn arrives_and_stops_near_the_goal() {
        let p = DroneParams::default();
        let t = flat();
        let mut k = Kinematics { pos: Vec3::new(100.0, 100.0, 250.0), vel: Vec3::ZERO };
        for _ in 0..900 {
            step(&mut k, Some(&cmd(900.0, 700.0)), &p, &t, DT);
        }
        assert!((k.pos.horiz() - Vec2::new(900.0, 700.0)).norm() < 2.0);
        assert!(k.vel.horiz().norm() < 0.5);
        assert!((k.pos.u - 250.0).abs() < 1.0);
    }

    #[test]
    fn follows_the_test_ridges_without_the_guard() {
        let b = test_ridges_bundle();
        let p = &b.scenario.drone;
        let goals = [(300.0, 300.0), (2200.0, 2200.0), (300.0, 2200.0), (2200.0, 300.0)];
        let start = Vec2::new(1270.0, 1270.0);
        let mut k = Kinematics { pos: start.with_up(b.terrain.height_at(start) + p.search_agl), vel: Vec3::ZERO };
        for (i, &(e, n)) in goals.iter().cycle().take(12).enumerate() {
            for _ in 0..1500 {
                assert!(!step(&mut k, Some(&cmd(e, n)), p, &b.terrain, DT), "guard fired on leg {i}");
                let agl = k.pos.u - b.terrain.height_at(k.pos.horiz());
                assert!(agl >= p.min_agl, "agl {agl}");
            }
        }
    }

    #[test]
    fn slows_to_climb_a_steep_slope_without_the_guard() {
        // Flat valley, then a slope of 0.8 rising 300 m.
        let (cols, cell) = (201u32, 10.0);
        let mut h = Vec::new();
        for _ in 0..cols {
            for c in 0..cols {
                let e = f64::from(c) * cell;
                h.push(((e - 800.0) * 0.8).clamp(0.0, 300.0));
            }
        }
        let t = Terrain::from_heights("slope", cols, cols, cell, h).unwrap();
        let p = DroneParams::default();
        let mut k = Kinematics { pos: Vec3::new(200.0, 1000.0, 100.0), vel: Vec3::new(18.0, 0.0, 0.0) };
        let c = MotionCommand { goal: Vec2::new(1900.0, 1000.0), agl: 100.0, speed: 18.0 };
        let mut slowest: f64 = 18.0;
        for _ in 0..2000 {
            assert!(!step(&mut k, Some(&c), &p, &t, DT));
            slowest = slowest.min(k.vel.horiz().norm());
        }
        assert!(slowest < 10.0, "should slow down to climb, slowest {slowest}");
        assert!(k.pos.e > 1500.0, "should still make progress, at {}", k.pos.e);
    }

    #[test]
    fn stays_inside_the_tile() {
        let p = DroneParams::default();
        let t = flat();
        let mut k = Kinematics { pos: Vec3::new(1990.0, 1000.0, 250.0), vel: Vec3::new(18.0, 0.0, 0.0) };
        for _ in 0..100 {
            step(&mut k, Some(&cmd(5000.0, 1000.0)), &p, &t, DT);
            assert!(t.contains(k.pos.horiz()));
        }
    }

    #[test]
    fn hovers_without_a_command() {
        let p = DroneParams::default();
        let t = flat();
        let mut k = Kinematics { pos: Vec3::new(500.0, 500.0, 250.0), vel: Vec3::new(10.0, 0.0, 0.0) };
        for _ in 0..100 {
            step(&mut k, None, &p, &t, DT);
        }
        assert!(k.vel.horiz().norm() < 1e-9);
    }
}
```

Add `pub mod kinematics;` to `lib.rs`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-engine kinematics`
Expected: FAIL to compile (missing `Kinematics`, `step`).

- [ ] **Step 3: Implement the kinematics**

Insert above the tests in `crates/skein-engine/src/kinematics.rs`:
```rust
//! Drone point-mass kinematics: speed, acceleration, turn-rate and climb limits, terrain
//! following, and a clearance guard that should never fire in normal flight.

use serde::{Deserialize, Serialize};
use skein_model::geom::{Vec2, Vec3, wrap_angle};
use skein_model::params::DroneParams;
use skein_model::terrain::Terrain;
use skein_model::view::MotionCommand;

/// Terrain look-ahead for climbing, seconds.
pub const LOOKAHEAD_S: f64 = 3.0;
/// Time constant of the altitude-hold loop, seconds.
pub const VERTICAL_TIME_CONSTANT_S: f64 = 2.0;
/// The guard lifts a drone that sinks below this fraction of `min_agl`.
pub const GUARD_FRACTION: f64 = 0.5;
/// Slowest horizontal speed, as a fraction of the commanded speed, when climbing hard.
pub const MIN_SPEED_FRACTION: f64 = 0.2;
/// Below this horizontal speed the drone may turn freely (a multirotor can pivot in place).
pub const TURN_MIN_SPEED: f64 = 2.0;
/// Within this distance of the goal the drone brakes to a stop.
pub const STOP_RADIUS_M: f64 = 0.5;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Kinematics {
    pub pos: Vec3,
    pub vel: Vec3,
}

/// Advance one tick. Returns `true` when the clearance guard had to lift the drone.
pub fn step(k: &mut Kinematics, cmd: Option<&MotionCommand>, p: &DroneParams, terrain: &Terrain, dt: f64) -> bool {
    let here = k.pos.horiz();
    let vel_h = k.vel.horiz();

    let mut desired = match cmd {
        Some(c) => arrive_velocity(here, c, p),
        None => Vec2::ZERO,
    };
    // Slow down when the terrain ahead rises faster than the drone can climb.
    let ground_ahead = terrain.height_at(terrain.clamp(here + desired * LOOKAHEAD_S));
    let needed_climb = (ground_ahead + p.min_agl - k.pos.u) / LOOKAHEAD_S;
    if needed_climb > p.max_climb {
        desired = desired * (p.max_climb / needed_climb).max(MIN_SPEED_FRACTION);
    }

    let desired = limit_turn(vel_h, desired, p.max_turn_rate * dt);
    let dv = desired - vel_h;
    let dv_mag = dv.norm();
    let max_dv = p.max_accel * dt;
    let new_h = if dv_mag > max_dv { vel_h + dv * (max_dv / dv_mag) } else { desired };

    let agl = cmd.map_or(p.search_agl, |c| c.agl).clamp(p.min_agl, p.max_agl);
    let target_u = (terrain.height_at(here) + agl).max(ground_ahead + p.min_agl);
    let vz = ((target_u - k.pos.u) / VERTICAL_TIME_CONSTANT_S).clamp(-p.max_descent, p.max_climb);

    let mut vel = new_h.with_up(vz);
    let mut pos = k.pos + vel * dt;
    let inside = terrain.clamp(pos.horiz());
    if inside != pos.horiz() {
        pos = inside.with_up(pos.u);
        vel = Vec3::new(0.0, 0.0, vel.u);
    }
    let floor = terrain.height_at(pos.horiz()) + GUARD_FRACTION * p.min_agl;
    let guarded = pos.u < floor;
    if guarded {
        pos.u = floor;
        vel.u = vel.u.max(0.0);
    }
    *k = Kinematics { pos, vel };
    guarded
}

fn arrive_velocity(here: Vec2, cmd: &MotionCommand, p: &DroneParams) -> Vec2 {
    let to_goal = cmd.goal - here;
    let dist = to_goal.norm();
    if dist < STOP_RADIUS_M {
        return Vec2::ZERO;
    }
    let braking = (2.0 * p.max_accel * dist).sqrt();
    let speed = cmd.speed.min(p.max_speed).min(braking);
    to_goal * (speed / dist)
}

/// Rotate `desired` so its heading differs from `current` by at most `max_angle`.
fn limit_turn(current: Vec2, desired: Vec2, max_angle: f64) -> Vec2 {
    let speed = desired.norm();
    if current.norm() < TURN_MIN_SPEED || speed < 1e-9 {
        return desired;
    }
    let from = current.heading();
    let delta = wrap_angle(desired.heading() - from);
    if delta.abs() <= max_angle {
        return desired;
    }
    Vec2::from_heading(from + max_angle.copysign(delta)) * speed
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-engine kinematics`
Expected: PASS, 6 tests. If `slows_to_climb_a_steep_slope_without_the_guard` fails because the guard fires, do not relax the test: check that `needed_climb` uses the pre-turn `desired` and that the vertical target includes `ground_ahead + p.min_agl`.

- [ ] **Step 5: Lint, format, commit**

```bash
cargo clippy --workspace --all-targets -- -D warnings && cargo fmt --all --check
git add crates/skein-engine/src/lib.rs crates/skein-engine/src/kinematics.rs
git commit -m "feat(engine): add limited drone kinematics with terrain following"
```

---

### Task 9: Vehicle motion on the road graph

**Files:**
- Create: `crates/skein-engine/src/vehicles.rs`
- Modify: `crates/skein-engine/src/lib.rs` (add `pub mod vehicles;`)

**Interfaces:**
- Consumes: `RoadGraph`, `RoadClass::nominal_speed`, `rng::{draw, unit, Stream}`, `Terrain`.
- Produces: `VehicleState { pub edge: u32, pub s: f64, pub forward: bool, pub speed: f64, pub target_speed: f64, pub dwell_s: f64, pub legs: u64 }` (serde, Copy); `spawn(roads, seed, id) -> VehicleState`; `step(v: &mut VehicleState, roads, seed, id, dt)`; `pose(v, roads, terrain) -> (Vec3, f64 heading)`. Randomness is keyed to `(seed, vehicle id, legs)`, never to the tick.

- [ ] **Step 1: Write the failing tests**

`crates/skein-engine/src/vehicles.rs` (tests only):
```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::testworld::test_ridges_bundle;
    use skein_model::geom::Vec2;
    use skein_model::roads::{RoadClass, RoadGraph};

    const DT: f64 = 0.1;

    #[test]
    fn spawn_is_deterministic_and_on_the_graph() {
        let b = test_ridges_bundle();
        for id in 0..20 {
            let v = spawn(&b.roads, 7, id);
            assert_eq!(v, spawn(&b.roads, 7, id));
            assert!((v.edge as usize) < b.roads.edges().len());
            assert!((0.0..=b.roads.edge(v.edge).length()).contains(&v.s));
        }
        assert_ne!(spawn(&b.roads, 7, 0), spawn(&b.roads, 8, 0));
    }

    #[test]
    fn long_runs_stay_on_the_graph_with_bounded_speed() {
        let b = test_ridges_bundle();
        for id in 0..4 {
            let mut v = spawn(&b.roads, 3, id);
            for _ in 0..20_000 {
                let before = v.speed;
                step(&mut v, &b.roads, 3, id, DT);
                let len = b.roads.edge(v.edge).length();
                assert!((0.0..=len).contains(&v.s), "s {} of {}", v.s, len);
                assert!((0.0..=MAX_SPEED).contains(&v.speed));
                assert!(v.speed == 0.0 || (v.speed - before).abs() <= VEHICLE_ACCEL * DT + 1e-9);
                let (p, heading) = pose(&v, &b.roads, &b.terrain);
                assert!(p.e.is_finite() && p.n.is_finite() && p.u.is_finite() && heading.is_finite());
            }
        }
    }

    #[test]
    fn vehicles_sometimes_dwell() {
        let b = test_ridges_bundle();
        let mut dwell_ticks = 0;
        for id in 0..8 {
            let mut v = spawn(&b.roads, 11, id);
            for _ in 0..20_000 {
                step(&mut v, &b.roads, 11, id, DT);
                if v.dwell_s > 0.0 {
                    dwell_ticks += 1;
                }
            }
        }
        assert!(dwell_ticks > 0);
    }

    #[test]
    fn dead_ends_turn_around() {
        let roads = RoadGraph::from_parts(
            vec![Vec2::new(0.0, 0.0), Vec2::new(200.0, 0.0)],
            vec![(0, 1, RoadClass::Primary, vec![Vec2::new(0.0, 0.0), Vec2::new(200.0, 0.0)])],
        )
        .unwrap();
        let mut v = spawn(&roads, 1, 0);
        let mut saw_forward = false;
        let mut saw_backward = false;
        for _ in 0..5_000 {
            step(&mut v, &roads, 1, 0, DT);
            assert_eq!(v.edge, 0);
            assert!((0.0..=200.0).contains(&v.s));
            saw_forward |= v.forward;
            saw_backward |= !v.forward;
        }
        assert!(saw_forward && saw_backward);
    }

    #[test]
    fn routes_depend_on_legs_not_ticks() {
        // The same vehicle, once held for 5 s at the start, takes the same route choices: route
        // randomness is keyed to legs, so a delay shifts timing but not the path.
        let b = test_ridges_bundle();
        let mut a = spawn(&b.roads, 5, 2);
        let mut c = a;
        c.dwell_s = 5.0;
        let mut edges_a = vec![a.edge];
        let mut edges_c = vec![c.edge];
        for _ in 0..8_000 {
            step(&mut a, &b.roads, 5, 2, DT);
            if edges_a.last() != Some(&a.edge) {
                edges_a.push(a.edge);
            }
        }
        for _ in 0..8_050 {
            step(&mut c, &b.roads, 5, 2, DT);
            if edges_c.last() != Some(&c.edge) {
                edges_c.push(c.edge);
            }
        }
        let n = edges_a.len().min(edges_c.len());
        assert!(n > 3);
        assert_eq!(edges_a[..n], edges_c[..n]);
    }
}
```

Add `pub mod vehicles;` to `lib.rs`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-engine vehicles`
Expected: FAIL to compile.

- [ ] **Step 3: Implement vehicle motion**

Insert above the tests in `crates/skein-engine/src/vehicles.rs`:
```rust
//! Ground vehicles driving the road graph. They do not react to observation (M1). Every route,
//! speed and dwell choice is keyed to (seed, vehicle, leg), so a vehicle's path does not depend
//! on the tick or on anything the drones do.

use serde::{Deserialize, Serialize};
use skein_model::geom::Vec3;
use skein_model::rng::{Stream, draw, unit};
use skein_model::roads::{RoadClass, RoadGraph};
use skein_model::terrain::Terrain;

pub const VEHICLE_ACCEL: f64 = 2.0;
pub const DWELL_PROBABILITY: f64 = 0.1;
pub const DWELL_MIN_S: f64 = 5.0;
pub const DWELL_MAX_S: f64 = 30.0;
pub const SPEED_JITTER: f64 = 0.2;
pub const MIN_SPEED: f64 = 5.0;
pub const MAX_SPEED: f64 = 20.0;
pub const MIN_SPAWN_EDGE_M: f64 = 50.0;
const MAX_EDGE_HOPS_PER_TICK: u32 = 8;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct VehicleState {
    pub edge: u32,
    /// Distance from the edge's `a` end, meters.
    pub s: f64,
    /// Traveling from `a` toward `b`.
    pub forward: bool,
    pub speed: f64,
    pub target_speed: f64,
    pub dwell_s: f64,
    /// Edges entered so far; the counter for route randomness.
    pub legs: u64,
}

fn speed_for(class: RoadClass, bits: u64) -> f64 {
    (class.nominal_speed() * (1.0 - SPEED_JITTER + 2.0 * SPEED_JITTER * unit(bits))).clamp(MIN_SPEED, MAX_SPEED)
}

/// Place vehicle `id` on the road graph. Scenario validation guarantees a non-empty graph.
pub fn spawn(roads: &RoadGraph, seed: u64, id: u32) -> VehicleState {
    let all: Vec<u32> = (0..roads.edges().len() as u32).collect();
    let long: Vec<u32> = all.iter().copied().filter(|&e| roads.edge(e).length() >= MIN_SPAWN_EDGE_M).collect();
    let pool = if long.is_empty() { all } else { long };
    let key = u64::from(id);
    let pick = |i: u64| draw(seed, Stream::VehicleSpawn, key, 0, i);
    let edge = pool[(pick(0) % pool.len() as u64) as usize];
    let target_speed = speed_for(roads.edge(edge).class, draw(seed, Stream::VehicleSpeed, key, 0, 0));
    VehicleState {
        edge,
        s: unit(pick(1)) * roads.edge(edge).length(),
        forward: pick(2) & 1 == 0,
        speed: target_speed,
        target_speed,
        dwell_s: 0.0,
        legs: 0,
    }
}

pub fn step(v: &mut VehicleState, roads: &RoadGraph, seed: u64, id: u32, dt: f64) {
    if v.dwell_s > 0.0 {
        v.dwell_s = (v.dwell_s - dt).max(0.0);
        v.speed = 0.0;
        return;
    }
    v.speed += (v.target_speed - v.speed).clamp(-VEHICLE_ACCEL * dt, VEHICLE_ACCEL * dt);
    let key = u64::from(id);
    let mut remaining = v.speed * dt;
    let mut hops = 0;
    while remaining > 0.0 && hops < MAX_EDGE_HOPS_PER_TICK {
        let edge = roads.edge(v.edge);
        let to_end = if v.forward { edge.length() - v.s } else { v.s };
        if remaining < to_end {
            v.s += if v.forward { remaining } else { -remaining };
            return;
        }
        remaining -= to_end;
        hops += 1;
        let node = if v.forward { edge.b } else { edge.a };
        v.legs += 1;
        let options: Vec<u32> = roads.incident(node).iter().copied().filter(|&e| e != v.edge).collect();
        let (next, forward) = if options.is_empty() {
            (v.edge, !v.forward)
        } else {
            let choice = draw(seed, Stream::VehicleRoute, key, v.legs, 0) % options.len() as u64;
            let e = options[choice as usize];
            (e, roads.edge(e).a == node)
        };
        v.edge = next;
        v.forward = forward;
        v.s = if forward { 0.0 } else { roads.edge(next).length() };
        v.target_speed = speed_for(roads.edge(next).class, draw(seed, Stream::VehicleSpeed, key, v.legs, 0));
        if unit(draw(seed, Stream::VehicleDwell, key, v.legs, 0)) < DWELL_PROBABILITY {
            v.dwell_s = DWELL_MIN_S + (DWELL_MAX_S - DWELL_MIN_S) * unit(draw(seed, Stream::VehicleDwell, key, v.legs, 1));
            v.speed = 0.0;
            return;
        }
    }
}

/// Ground position and heading (clockwise from north).
pub fn pose(v: &VehicleState, roads: &RoadGraph, terrain: &Terrain) -> (Vec3, f64) {
    let (p, tangent) = roads.edge(v.edge).point_at(v.s);
    let dir = if v.forward { tangent } else { -tangent };
    (p.with_up(terrain.height_at(p)), dir.heading())
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-engine vehicles`
Expected: PASS, 5 tests.

- [ ] **Step 5: Lint, format, commit**

```bash
cargo clippy --workspace --all-targets -- -D warnings && cargo fmt --all --check
git add crates/skein-engine/src/lib.rs crates/skein-engine/src/vehicles.rs
git commit -m "feat(engine): drive vehicles on the road graph with leg-keyed randomness"
```

---

### Task 10: Channel and the tick loop

**Files:**
- Create: `crates/skein-engine/src/channel.rs`, `crates/skein-engine/src/sim.rs`
- Modify: `crates/skein-engine/src/lib.rs`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `channel::{IdealChannel (Default, serde), ChannelModel { Ideal(IdealChannel) }}` with `send(Message)` and `deliver(tick, inboxes: &mut [Vec<Message>]) -> u64` (count delivered). Broadcast reaches every node except the sender; `Node(n)` reaches `n`.
  - `sim::{Sim, DroneBrain { Patrol(PatrolBrain) }, DroneSlot { pub id, pub kin, pub brain, pub command, pub record }, Metrics { clearance_interventions, messages_sent, messages_delivered, inputs_applied }, Event { tick, kind }, EventKind { OperatorInput(OperatorInput), ClearanceGuard { drone } }, SimError { InputInPast { tick, current }, Snapshot(String) }}`.
  - `Sim::new(bundle: Arc<ScenarioBundle>, seed: u64) -> Sim`; `bundle()`, `tick()`, `seed()`, `duration_ticks()`, `drones() -> &[DroneSlot]`, `drone(id) -> Option<&DroneSlot>`, `vehicles() -> &[VehicleState]`, `station_fleet() -> &BTreeMap<NodeId, FleetEntry>`, `metrics() -> &Metrics`, `pending_inputs() -> &[ScheduledInput]`, `drain_events() -> Vec<Event>`, `apply(OperatorInput) -> ScheduledInput` (for `tick + 1`), `schedule(ScheduledInput) -> Result<(), SimError>`, `clear_pending_inputs()`, `step()`.

- [ ] **Step 1: Write the channel with its tests**

`crates/skein-engine/src/channel.rs`:
```rust
//! Message transport. M0 uses an ideal channel: everything sent during tick t arrives at t + 1.
//! M2 adds an RF variant to `ChannelModel` without changing any decision code.

use serde::{Deserialize, Serialize};
use skein_model::msg::{Dest, Message};

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct IdealChannel {
    in_flight: Vec<Message>,
}

impl IdealChannel {
    pub fn send(&mut self, msg: Message) {
        self.in_flight.push(msg);
    }

    /// Deliver every message in flight. `inboxes[i]` belongs to node `i`.
    pub fn deliver(&mut self, _tick: u64, inboxes: &mut [Vec<Message>]) -> u64 {
        let mut delivered = 0;
        for msg in self.in_flight.drain(..) {
            match msg.to {
                Dest::Broadcast => {
                    for (node, inbox) in inboxes.iter_mut().enumerate() {
                        if node as u32 != msg.from {
                            inbox.push(msg.clone());
                            delivered += 1;
                        }
                    }
                }
                Dest::Node(n) => {
                    if let Some(inbox) = inboxes.get_mut(n as usize) {
                        inbox.push(msg);
                        delivered += 1;
                    }
                }
            }
        }
        delivered
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum ChannelModel {
    Ideal(IdealChannel),
}

impl ChannelModel {
    pub fn send(&mut self, msg: Message) {
        match self {
            Self::Ideal(c) => c.send(msg),
        }
    }

    pub fn deliver(&mut self, tick: u64, inboxes: &mut [Vec<Message>]) -> u64 {
        match self {
            Self::Ideal(c) => c.deliver(tick, inboxes),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use skein_model::geom::Vec3;
    use skein_model::msg::Payload;

    fn msg(from: u32, to: Dest) -> Message {
        Message { from, to, sent_tick: 4, payload: Payload::Heartbeat { pos: Vec3::ZERO, vel: Vec3::ZERO } }
    }

    #[test]
    fn broadcast_reaches_everyone_but_the_sender() {
        let mut c = IdealChannel::default();
        c.send(msg(2, Dest::Broadcast));
        let mut inboxes = vec![Vec::new(); 4];
        assert_eq!(c.deliver(5, &mut inboxes), 3);
        assert_eq!(inboxes.iter().map(Vec::len).collect::<Vec<_>>(), vec![1, 1, 0, 1]);
    }

    #[test]
    fn unicast_reaches_only_its_recipient_and_the_queue_empties() {
        let mut c = IdealChannel::default();
        c.send(msg(1, Dest::Node(3)));
        c.send(msg(1, Dest::Node(9)));
        let mut inboxes = vec![Vec::new(); 4];
        assert_eq!(c.deliver(5, &mut inboxes), 1);
        assert_eq!(inboxes[3].len(), 1);
        let mut again = vec![Vec::new(); 4];
        assert_eq!(c.deliver(6, &mut again), 0);
    }
}
```

- [ ] **Step 2: Write the failing simulation tests**

`crates/skein-engine/src/sim.rs` (tests only for now):
```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::testworld::test_ridges_bundle;
    use skein_model::geom::Vec2;
    use skein_model::msg::PatrolArea;
    use skein_model::view::Reason;

    fn sim(seed: u64) -> Sim {
        Sim::new(Arc::new(test_ridges_bundle()), seed)
    }

    fn area(e: f64, n: f64) -> OperatorInput {
        OperatorInput::SetPatrolArea(PatrolArea { center: Vec2::new(e, n), radius: 300.0 })
    }

    fn patrol_area(s: &Sim, id: NodeId) -> PatrolArea {
        match &s.drone(id).unwrap().brain {
            DroneBrain::Patrol(b) => b.area(),
        }
    }

    #[test]
    fn heartbeats_build_the_operator_fleet_picture() {
        let mut s = sim(1);
        for _ in 0..12 {
            s.step();
        }
        assert_eq!(s.station_fleet().len(), 8);
        for entry in s.station_fleet().values() {
            assert!(s.tick() - entry.reported_tick <= 11);
        }
        assert!(s.metrics().messages_sent >= 8);
        assert!(s.metrics().messages_delivered > s.metrics().messages_sent);
    }

    #[test]
    fn operator_input_reaches_drones_through_the_ground_station() {
        let mut s = sim(1);
        let scheduled = s.apply(area(600.0, 600.0));
        assert_eq!(scheduled.tick, 1);
        s.step(); // tick 1: the station relays
        assert_ne!(patrol_area(&s, 1).center, Vec2::new(600.0, 600.0));
        s.step(); // tick 2: drones receive it
        for d in s.drones() {
            assert_eq!(patrol_area(&s, d.id).center, Vec2::new(600.0, 600.0));
            assert_eq!(d.record.reason, Reason::NewPatrolArea);
            assert_eq!(d.record.last_change_tick, 2);
        }
        let events = s.drain_events();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].tick, 1);
        assert!(s.drain_events().is_empty());
    }

    #[test]
    fn inputs_in_the_same_tick_apply_in_order_and_the_last_one_wins() {
        let mut s = sim(1);
        s.apply(area(600.0, 600.0));
        s.apply(area(1800.0, 1800.0));
        s.step();
        s.step();
        assert_eq!(patrol_area(&s, 3).center, Vec2::new(1800.0, 1800.0));
        assert_eq!(s.metrics().inputs_applied, 2);
    }

    #[test]
    fn schedule_rejects_the_past_and_clear_drops_pending() {
        let mut s = sim(1);
        for _ in 0..5 {
            s.step();
        }
        let past = ScheduledInput { tick: 5, input: area(1.0, 1.0) };
        assert_eq!(s.schedule(past), Err(SimError::InputInPast { tick: 5, current: 5 }));
        s.schedule(ScheduledInput { tick: 9, input: area(600.0, 600.0) }).unwrap();
        s.schedule(ScheduledInput { tick: 7, input: area(700.0, 700.0) }).unwrap();
        assert_eq!(s.pending_inputs().iter().map(|p| p.tick).collect::<Vec<_>>(), vec![7, 9]);
        s.clear_pending_inputs();
        assert!(s.pending_inputs().is_empty());
    }

    #[test]
    fn decisions_do_not_depend_on_iteration_order() {
        let bundle = Arc::new(test_ridges_bundle());
        let mut forward = Sim::new(bundle.clone(), 3);
        let mut reversed = Sim::new(bundle, 3);
        reversed.decide_reversed = true;
        forward.apply(area(800.0, 1600.0));
        reversed.apply(area(800.0, 1600.0));
        for _ in 0..600 {
            forward.step();
            reversed.step();
        }
        assert_eq!(forward.state, reversed.state);
    }

    #[test]
    fn a_long_run_stays_finite_and_needs_no_guard() {
        let mut s = sim(9);
        for _ in 0..6000 {
            s.step();
        }
        assert_eq!(s.metrics().clearance_interventions, 0);
        for d in s.drones() {
            assert!(s.bundle().terrain.contains(d.kin.pos.horiz()));
            assert!(d.kin.pos.u.is_finite());
        }
        assert_eq!(s.vehicles().len(), 4);
    }
}
```

- [ ] **Step 3: Run the tests to verify they fail**

Add to `lib.rs`: `pub mod channel;` and `pub mod sim;`. Run: `cargo test -p skein-engine sim`
Expected: FAIL to compile (missing `Sim`).

- [ ] **Step 4: Implement the simulation**

Insert above the tests in `crates/skein-engine/src/sim.rs`:
```rust
//! The deterministic simulation: world truth, the fixed tick loop and operator inputs.

use crate::channel::{ChannelModel, IdealChannel};
use crate::kinematics::{self, Kinematics};
use crate::scenario::ScenarioBundle;
use crate::vehicles::{self, VehicleState};
use crate::{DT, TICK_HZ};
use core::f64::consts::TAU;
use serde::{Deserialize, Serialize};
use skein_autonomy::{DroneAutonomy, FleetEntry, PatrolBrain, StationBrain};
use skein_model::geom::{Vec2, Vec3};
use skein_model::msg::{GROUND_STATION, Message, NodeId, OperatorInput, ScheduledInput};
use skein_model::rng::{self, AgentKey, Stream};
use skein_model::view::{
    DecisionRecord, Intents, LocalView, MissionPublic, MotionCommand, NavState, PublicMap, StationIntents, StationView,
};
use std::collections::BTreeMap;
use std::sync::Arc;

/// The decision policy running on a drone. New policies (M1 custody, M5 baselines) are new variants.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum DroneBrain {
    Patrol(PatrolBrain),
}

impl DroneBrain {
    fn decide(&mut self, view: &LocalView<'_>, out: &mut Intents) {
        match self {
            Self::Patrol(b) => b.decide(view, out),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DroneSlot {
    pub id: NodeId,
    pub kin: Kinematics,
    pub brain: DroneBrain,
    /// The command decided last tick, flown this tick.
    pub command: Option<MotionCommand>,
    pub record: DecisionRecord,
    rng_key: AgentKey,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Metrics {
    pub clearance_interventions: u64,
    pub messages_sent: u64,
    pub messages_delivered: u64,
    pub inputs_applied: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) struct SimState {
    pub(crate) tick: u64,
    pub(crate) seed: u64,
    pub(crate) drones: Vec<DroneSlot>,
    pub(crate) vehicles: Vec<VehicleState>,
    pub(crate) station: StationBrain,
    pub(crate) channel: ChannelModel,
    pub(crate) pending: Vec<ScheduledInput>,
    pub(crate) metrics: Metrics,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Event {
    pub tick: u64,
    pub kind: EventKind,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub enum EventKind {
    OperatorInput(OperatorInput),
    ClearanceGuard { drone: NodeId },
}

#[derive(Clone, Debug, PartialEq)]
pub enum SimError {
    InputInPast { tick: u64, current: u64 },
    Snapshot(String),
}

impl std::fmt::Display for SimError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InputInPast { tick, current } => {
                write!(f, "input scheduled for tick {tick}, but the simulation is already at tick {current}")
            }
            Self::Snapshot(m) => write!(f, "snapshot: {m}"),
        }
    }
}

impl std::error::Error for SimError {}

pub struct Sim {
    bundle: Arc<ScenarioBundle>,
    mission: MissionPublic,
    pub(crate) state: SimState,
    inboxes: Vec<Vec<Message>>,
    intents: Vec<Intents>,
    station_intents: StationIntents,
    due_inputs: Vec<OperatorInput>,
    events: Vec<Event>,
    /// Test hook: run decisions in reverse order to prove order independence.
    pub(crate) decide_reversed: bool,
}

impl Sim {
    pub fn new(bundle: Arc<ScenarioBundle>, seed: u64) -> Self {
        let sc = &bundle.scenario;
        let drones: Vec<DroneSlot> = (1..=sc.fleet.count)
            .map(|id| {
                let key = u64::from(id);
                let a = rng::unit(rng::draw(seed, Stream::DroneLaunch, key, 0, 0));
                let b = rng::unit(rng::draw(seed, Stream::DroneLaunch, key, 0, 1));
                let offset = Vec2::from_heading(TAU * b) * (sc.fleet.launch_radius * a.sqrt());
                let p = bundle.terrain.clamp(sc.fleet.launch_center + offset);
                let pos = p.with_up(bundle.terrain.height_at(p) + sc.drone.search_agl);
                DroneSlot {
                    id,
                    kin: Kinematics { pos, vel: Vec3::ZERO },
                    brain: DroneBrain::Patrol(PatrolBrain::new(sc.patrol)),
                    command: None,
                    record: DecisionRecord::default(),
                    rng_key: AgentKey::derive(seed, id),
                }
            })
            .collect();
        let vehicles = (0..sc.vehicles.count).map(|i| vehicles::spawn(&bundle.roads, seed, i)).collect();
        let mission = MissionPublic { ground_station: sc.ground_station, initial_patrol: sc.patrol };
        let n = drones.len();
        Self {
            mission,
            state: SimState {
                tick: 0,
                seed,
                drones,
                vehicles,
                station: StationBrain::default(),
                channel: ChannelModel::Ideal(IdealChannel::default()),
                pending: Vec::new(),
                metrics: Metrics::default(),
            },
            inboxes: vec![Vec::new(); n + 1],
            intents: vec![Intents::default(); n],
            station_intents: StationIntents::default(),
            due_inputs: Vec::new(),
            events: Vec::new(),
            decide_reversed: false,
            bundle,
        }
    }

    pub fn bundle(&self) -> &ScenarioBundle {
        &self.bundle
    }
    pub fn tick(&self) -> u64 {
        self.state.tick
    }
    pub fn seed(&self) -> u64 {
        self.state.seed
    }
    pub fn tick_hz(&self) -> u32 {
        TICK_HZ
    }
    pub fn duration_ticks(&self) -> u64 {
        self.bundle.duration_ticks()
    }
    pub fn drones(&self) -> &[DroneSlot] {
        &self.state.drones
    }
    pub fn drone(&self, id: NodeId) -> Option<&DroneSlot> {
        self.state.drones.get((id as usize).checked_sub(1)?)
    }
    pub fn vehicles(&self) -> &[VehicleState] {
        &self.state.vehicles
    }
    pub fn station_fleet(&self) -> &BTreeMap<NodeId, FleetEntry> {
        self.state.station.fleet()
    }
    pub fn metrics(&self) -> &Metrics {
        &self.state.metrics
    }
    pub fn pending_inputs(&self) -> &[ScheduledInput] {
        &self.state.pending
    }
    pub fn drain_events(&mut self) -> Vec<Event> {
        std::mem::take(&mut self.events)
    }

    /// Queue an operator input for the next tick and return its scheduled form for the session log.
    pub fn apply(&mut self, input: OperatorInput) -> ScheduledInput {
        let s = ScheduledInput { tick: self.state.tick + 1, input };
        self.insert_pending(s.clone());
        s
    }

    /// Queue an input for a future tick (replay). Inputs for the same tick keep insertion order.
    pub fn schedule(&mut self, s: ScheduledInput) -> Result<(), SimError> {
        if s.tick <= self.state.tick {
            return Err(SimError::InputInPast { tick: s.tick, current: self.state.tick });
        }
        self.insert_pending(s);
        Ok(())
    }

    pub fn clear_pending_inputs(&mut self) {
        self.state.pending.clear();
    }

    fn insert_pending(&mut self, s: ScheduledInput) {
        let at = self.state.pending.partition_point(|p| p.tick <= s.tick);
        self.state.pending.insert(at, s);
    }

    /// Advance one tick in the fixed order of spec §5.1.
    pub fn step(&mut self) {
        let t = self.state.tick + 1;
        let bundle = Arc::clone(&self.bundle);
        let terrain = &bundle.terrain;
        let roads = &bundle.roads;
        let params = &bundle.scenario.drone;
        let seed = self.state.seed;
        let st = &mut self.state;

        // 1. Operator inputs scheduled for this tick.
        let due = st.pending.partition_point(|p| p.tick <= t);
        self.due_inputs.clear();
        for s in st.pending.drain(..due) {
            self.events.push(Event { tick: t, kind: EventKind::OperatorInput(s.input.clone()) });
            self.due_inputs.push(s.input);
        }
        st.metrics.inputs_applied += self.due_inputs.len() as u64;

        // 2. World truth advances under last tick's commands.
        for (i, v) in st.vehicles.iter_mut().enumerate() {
            vehicles::step(v, roads, seed, i as u32, DT);
        }
        for d in &mut st.drones {
            if kinematics::step(&mut d.kin, d.command.as_ref(), params, terrain, DT) {
                st.metrics.clearance_interventions += 1;
                self.events.push(Event { tick: t, kind: EventKind::ClearanceGuard { drone: d.id } });
            }
        }

        // 3. Sensing arrives in M1.

        // 4. Deliver messages sent during the previous tick.
        st.metrics.messages_delivered += st.channel.deliver(t, &mut self.inboxes);

        // 5. Every drone decides against the same frozen state.
        let map = PublicMap { terrain, roads };
        let n = st.drones.len();
        for k in 0..n {
            let i = if self.decide_reversed { n - 1 - k } else { k };
            let d = &mut st.drones[i];
            let view = LocalView {
                tick: t,
                dt: DT,
                id: d.id,
                nav: NavState { pos: d.kin.pos, vel: d.kin.vel },
                inbox: &self.inboxes[d.id as usize],
                map,
                mission: &self.mission,
                params,
                rng_key: d.rng_key,
            };
            let out = &mut self.intents[i];
            out.clear();
            d.brain.decide(&view, out);
        }

        // 6. Apply every drone's intents together.
        for (d, out) in st.drones.iter_mut().zip(self.intents.iter_mut()) {
            d.command = out.motion;
            d.record = out.record.clone();
            for o in out.outbox.drain(..) {
                st.channel.send(Message { from: d.id, to: o.to, sent_tick: t, payload: o.payload });
                st.metrics.messages_sent += 1;
            }
        }

        // 7. The ground station processes what it received and relays operator intent.
        let station_view = StationView {
            tick: t,
            dt: DT,
            inbox: &self.inboxes[GROUND_STATION as usize],
            operator_inputs: &self.due_inputs,
            map,
            mission: &self.mission,
        };
        self.station_intents.outbox.clear();
        st.station.decide(&station_view, &mut self.station_intents);
        for o in self.station_intents.outbox.drain(..) {
            st.channel.send(Message { from: GROUND_STATION, to: o.to, sent_tick: t, payload: o.payload });
            st.metrics.messages_sent += 1;
        }

        // 8. Inboxes are consumed.
        for inbox in &mut self.inboxes {
            inbox.clear();
        }
        st.tick = t;
    }
}
```

Update `crates/skein-engine/src/lib.rs` to:
```rust
//! The Skein simulation engine: world truth, physics, the channel, the tick loop and frames.

pub mod channel;
pub mod kinematics;
pub mod scenario;
pub mod sim;
pub mod testworld;
pub mod vehicles;

pub use scenario::{Scenario, ScenarioBundle, ScenarioError};
pub use sim::{Sim, SimError};

/// Engine version reported to the UI and recorded with sessions.
pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");
/// Simulation ticks per second.
pub const TICK_HZ: u32 = 10;
/// Seconds per tick.
pub const DT: f64 = 0.1;
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cargo test -p skein-engine`
Expected: PASS (channel 2, sim 6, plus earlier engine tests).

- [ ] **Step 6: Lint, format, check the boundary, commit**

```bash
cargo clippy --workspace --all-targets -- -D warnings && cargo fmt --all --check && python tools/check_boundary.py
git add crates/skein-engine/src
git commit -m "feat(engine): add the ideal channel and the two-phase tick loop"
```

---

### Task 11: Digests, snapshots, restore and frames

**Files:**
- Modify: `crates/skein-engine/src/sim.rs` (digest and snapshot methods, tests)
- Create: `crates/skein-engine/src/frame.rs`
- Modify: `crates/skein-engine/src/lib.rs` (add `pub mod frame;`)

**Interfaces:**
- Produces:
  - `Sim::digest() -> [u8; 32]`, `Sim::digest_hex() -> String` (BLAKE3 of postcard-serialized state).
  - `Sim::snapshot() -> Vec<u8>`; `Sim::load_snapshot(&mut self, bytes: &[u8]) -> Result<(), SimError>` (rejects unreadable bytes, unknown format, a different scenario name, or different fleet/vehicle counts).
  - `Sim::drone_info(id) -> Option<DroneInfo>` with `DroneInfo { id, pos, vel, record, command }` (Serialize).
  - `frame::{DRONE_STRIDE = 6, VEHICLE_STRIDE = 4, FLEET_STRIDE = 5}` and `Sim::write_drones(&mut Vec<f32>)` (`e, n, u, heading, speed, activity`), `write_vehicles` (`e, n, u, heading`), `write_fleet_picture` (`id, e, n, u, age_s`).

- [ ] **Step 1: Write the failing tests**

Append to the test module in `crates/skein-engine/src/sim.rs`:
```rust
    fn digests(s: &mut Sim, ticks: u64) -> Vec<String> {
        (0..ticks).map(|_| {
            s.step();
            s.digest_hex()
        }).collect()
    }

    #[test]
    fn same_seed_same_digests_different_seed_different_digests() {
        let a = digests(&mut sim(4), 1000);
        assert_eq!(a, digests(&mut sim(4), 1000));
        assert_ne!(a[999], digests(&mut sim(5), 1000)[999]);
    }

    #[test]
    fn restore_resumes_identically_including_pending_inputs() {
        let mut a = sim(6);
        a.schedule(ScheduledInput { tick: 700, input: area(900.0, 900.0) }).unwrap();
        for _ in 0..400 {
            a.step();
        }
        let snap = a.snapshot();
        let rest_a = digests(&mut a, 600);
        let mut b = sim(6);
        b.load_snapshot(&snap).unwrap();
        assert_eq!(b.tick(), 400);
        assert_eq!(digests(&mut b, 600), rest_a);
    }

    #[test]
    fn clear_and_reschedule_after_restore_matches_a_direct_run() {
        // The worker's seek: restore an earlier snapshot, drop its pending inputs, reschedule
        // from the session log.
        let log = [
            ScheduledInput { tick: 150, input: area(600.0, 1800.0) },
            ScheduledInput { tick: 900, input: area(1800.0, 600.0) },
        ];
        let mut direct = sim(2);
        for s in &log {
            direct.schedule(s.clone()).unwrap();
        }
        let mut early = sim(2);
        early.apply(area(10.0, 10.0)); // an input the log does not contain
        let mut seeking = sim(2);
        seeking.load_snapshot(&early.snapshot()).unwrap();
        seeking.clear_pending_inputs();
        for s in &log {
            seeking.schedule(s.clone()).unwrap();
        }
        assert_eq!(digests(&mut seeking, 1000), digests(&mut direct, 1000));
    }

    #[test]
    fn rejects_foreign_or_corrupt_snapshots() {
        let mut s = sim(1);
        assert!(matches!(s.load_snapshot(&[1, 2, 3]), Err(SimError::Snapshot(_))));
        let mut other = (*s.bundle()).clone();
        other.scenario.fleet.count = 3;
        let foreign = Sim::new(Arc::new(other), 1).snapshot();
        let err = s.load_snapshot(&foreign).unwrap_err();
        assert!(err.to_string().contains("3 drones"), "{err}");
    }
```

`crates/skein-engine/src/frame.rs` (tests only for now):
```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::sim::Sim;
    use crate::testworld::test_ridges_bundle;
    use std::sync::Arc;

    #[test]
    fn frame_arrays_match_the_simulation() {
        let mut s = Sim::new(Arc::new(test_ridges_bundle()), 1);
        for _ in 0..30 {
            s.step();
        }
        let (mut d, mut v, mut f) = (Vec::new(), Vec::new(), Vec::new());
        s.write_drones(&mut d);
        s.write_vehicles(&mut v);
        s.write_fleet_picture(&mut f);
        assert_eq!(d.len(), 8 * DRONE_STRIDE);
        assert_eq!(v.len(), 4 * VEHICLE_STRIDE);
        assert_eq!(f.len(), 8 * FLEET_STRIDE);
        let first = &s.drones()[0];
        assert_eq!(d[0], first.kin.pos.e as f32);
        assert_eq!(d[1], first.kin.pos.n as f32);
        assert_eq!(d[2], first.kin.pos.u as f32);
        assert_eq!(d[5], 1.0); // patrolling
        assert_eq!(f[0], 1.0); // first fleet entry is drone 1
        assert!((0.0..=1.1).contains(&f[4])); // heartbeat age in seconds
        // Buffers are reused, not appended to.
        s.write_drones(&mut d);
        assert_eq!(d.len(), 8 * DRONE_STRIDE);
    }
}
```
Add `pub mod frame;` to `lib.rs`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-engine`
Expected: FAIL to compile (`digest_hex`, `snapshot`, `write_drones` not found).

- [ ] **Step 3: Implement digests and snapshots**

Add to `crates/skein-engine/src/sim.rs`, below `impl Sim { … }` (a second `impl Sim` block, above the tests):
```rust
const SNAPSHOT_FORMAT: u32 = 1;

#[derive(Serialize)]
struct SnapshotRef<'a> {
    format: u32,
    scenario: &'a str,
    drones: u32,
    vehicles: u32,
    state: &'a SimState,
}

#[derive(Deserialize)]
struct SnapshotOwned {
    format: u32,
    scenario: String,
    drones: u32,
    vehicles: u32,
    state: SimState,
}

/// What the "why?" query returns for one drone.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct DroneInfo {
    pub id: NodeId,
    pub pos: Vec3,
    pub vel: Vec3,
    pub record: DecisionRecord,
    pub command: Option<MotionCommand>,
}

impl Sim {
    /// BLAKE3 digest of the complete simulation state.
    pub fn digest(&self) -> [u8; 32] {
        let bytes = postcard::to_allocvec(&self.state).expect("simulation state always serializes");
        *blake3::hash(&bytes).as_bytes()
    }

    pub fn digest_hex(&self) -> String {
        let bytes = postcard::to_allocvec(&self.state).expect("simulation state always serializes");
        blake3::hash(&bytes).to_hex().to_string()
    }

    pub fn snapshot(&self) -> Vec<u8> {
        let sc = &self.bundle.scenario;
        postcard::to_allocvec(&SnapshotRef {
            format: SNAPSHOT_FORMAT,
            scenario: &sc.name,
            drones: sc.fleet.count,
            vehicles: sc.vehicles.count,
            state: &self.state,
        })
        .expect("snapshot always serializes")
    }

    pub fn load_snapshot(&mut self, bytes: &[u8]) -> Result<(), SimError> {
        let snap: SnapshotOwned =
            postcard::from_bytes(bytes).map_err(|e| SimError::Snapshot(format!("unreadable snapshot: {e}")))?;
        if snap.format != SNAPSHOT_FORMAT {
            return Err(SimError::Snapshot(format!(
                "snapshot format {} is not supported (expected {SNAPSHOT_FORMAT})",
                snap.format
            )));
        }
        let sc = &self.bundle.scenario;
        if snap.scenario != sc.name
            || snap.drones != sc.fleet.count
            || snap.vehicles != sc.vehicles.count
            || snap.state.drones.len() != sc.fleet.count as usize
            || snap.state.vehicles.len() != sc.vehicles.count as usize
        {
            return Err(SimError::Snapshot(format!(
                "snapshot is for \"{}\" with {} drones and {} vehicles, not \"{}\" with {} and {}",
                snap.scenario, snap.drones, snap.vehicles, sc.name, sc.fleet.count, sc.vehicles.count
            )));
        }
        self.state = snap.state;
        for inbox in &mut self.inboxes {
            inbox.clear();
        }
        self.events.clear();
        Ok(())
    }

    pub fn drone_info(&self, id: NodeId) -> Option<DroneInfo> {
        self.drone(id).map(|d| DroneInfo {
            id: d.id,
            pos: d.kin.pos,
            vel: d.kin.vel,
            record: d.record.clone(),
            command: d.command,
        })
    }
}
```

- [ ] **Step 4: Implement the frame writers**

Insert above the tests in `crates/skein-engine/src/frame.rs`:
```rust
//! Render frames: struct-of-arrays `f32` buffers for the UI. The strides are a contract with
//! `web/src/transport/frame.ts`. Frames are presentation only and never feed back into the state.

use crate::DT;
use crate::sim::Sim;
use crate::vehicles;
use skein_model::view::Activity;

/// `e, n, u, heading, speed, activity`
pub const DRONE_STRIDE: usize = 6;
/// `e, n, u, heading`
pub const VEHICLE_STRIDE: usize = 4;
/// `id, e, n, u, age_s` — the ground station's last heartbeat from each drone.
pub const FLEET_STRIDE: usize = 5;

fn activity_code(a: Activity) -> f32 {
    match a {
        Activity::Idle => 0.0,
        Activity::Patrol => 1.0,
    }
}

impl Sim {
    pub fn write_drones(&self, out: &mut Vec<f32>) {
        out.clear();
        for d in self.drones() {
            let h = d.kin.vel.horiz();
            let speed = h.norm();
            let heading = if speed > 0.1 { h.heading() } else { 0.0 };
            out.extend_from_slice(&[
                d.kin.pos.e as f32,
                d.kin.pos.n as f32,
                d.kin.pos.u as f32,
                heading as f32,
                speed as f32,
                activity_code(d.record.activity),
            ]);
        }
    }

    pub fn write_vehicles(&self, out: &mut Vec<f32>) {
        out.clear();
        let b = self.bundle();
        for v in self.vehicles() {
            let (p, heading) = vehicles::pose(v, &b.roads, &b.terrain);
            out.extend_from_slice(&[p.e as f32, p.n as f32, p.u as f32, heading as f32]);
        }
    }

    pub fn write_fleet_picture(&self, out: &mut Vec<f32>) {
        out.clear();
        let now = self.tick();
        for (id, entry) in self.station_fleet() {
            let age_s = now.saturating_sub(entry.reported_tick) as f64 * DT;
            out.extend_from_slice(&[
                *id as f32,
                entry.pos.e as f32,
                entry.pos.n as f32,
                entry.pos.u as f32,
                age_s as f32,
            ]);
        }
    }
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cargo test -p skein-engine`
Expected: PASS, including 4 new sim tests and 1 frame test.

- [ ] **Step 6: Lint, format, commit**

```bash
cargo clippy --workspace --all-targets -- -D warnings && cargo fmt --all --check
git add crates/skein-engine/src
git commit -m "feat(engine): add state digests, snapshots with restore, and render frames"
```

---

### Task 12: Command-line tools, committed test world and benchmarks

**Files:**
- Modify: `crates/skein-cli/src/lib.rs`, `crates/skein-cli/src/main.rs`
- Create: `crates/skein-cli/tests/cli.rs`
- Create: `crates/skein-engine/benches/step.rs`; Modify: `crates/skein-engine/Cargo.toml` (bench section)
- Create (generated): `scenarios/test-ridges.json`, `scenarios/tiles/test-ridges/tile.json`, `scenarios/tiles/test-ridges/height.u16`, `scenarios/tiles/test-ridges/roads.json`
- Create: `scenarios/inputs/test-ridges-parity.json`

**Interfaces:**
- Produces (library, `skein_cli`): `CliError(String)`; `load_bundle(&Path) -> Result<ScenarioBundle, CliError>`; `read_inputs(Option<&Path>) -> Result<Vec<ScheduledInput>, CliError>`; `DigestStream { scenario, seed, ticks, digests }` and `digest_stream(Arc<ScenarioBundle>, seed, ticks, &[ScheduledInput])`; `RunSummary { scenario, seed, ticks, final_digest, drones, vehicles, metrics }` and `run(...)`; `StepBench` and `bench_steps(&ScenarioBundle, Option<u32>, seed, ticks)`; `LosBench { drones, range_m, pairs_in_range, rounds, mean_round_ms, mean_pair_us }` and `bench_los(&ScenarioBundle, drones, range_m, rounds, seed)`; `write_test_world(&Path) -> Result<Vec<PathBuf>, CliError>`.
- Produces (binary `skein`): `run`, `digest`, `bench`, `bench-los`, `gen-test-tile`, `help`. Digest JSON: `{"scenario": str, "seed": u64, "ticks": u64, "digests": [hex, …]}`.

- [ ] **Step 1: Write the failing integration tests**

`crates/skein-cli/tests/cli.rs`:
```rust
use skein_cli::{bench_los, digest_stream, load_bundle, read_inputs, run, write_test_world};
use skein_engine::testworld::{test_ridges_bundle, test_ridges_files};
use std::path::{Path, PathBuf};
use std::sync::Arc;

fn repo() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

#[test]
fn committed_test_world_matches_the_generator() {
    let f = test_ridges_files();
    let dir = repo().join("scenarios");
    let read = |p: &str| std::fs::read_to_string(dir.join(p)).unwrap();
    assert_eq!(read("test-ridges.json"), format!("{}\n", f.scenario_json));
    assert_eq!(read("tiles/test-ridges/tile.json"), format!("{}\n", f.terrain_header_json));
    assert_eq!(read("tiles/test-ridges/roads.json"), format!("{}\n", f.roads_json));
    assert_eq!(std::fs::read(dir.join("tiles/test-ridges/height.u16")).unwrap(), f.heights);
}

#[test]
fn loads_the_committed_scenario_like_the_generator() {
    let loaded = load_bundle(&repo().join("scenarios/test-ridges.json")).unwrap();
    assert_eq!(loaded, test_ridges_bundle());
}

#[test]
fn reports_missing_and_broken_files_by_name() {
    let err = load_bundle(Path::new("no/such/scenario.json")).unwrap_err();
    assert!(err.to_string().contains("scenario.json"), "{err}");
    let tmp = std::env::temp_dir().join("skein-cli-broken");
    std::fs::create_dir_all(&tmp).unwrap();
    let bad = tmp.join("bad.json");
    std::fs::write(&bad, "{").unwrap();
    let err = load_bundle(&bad).unwrap_err();
    assert!(err.to_string().contains("bad.json") && err.to_string().contains("scenario JSON"), "{err}");
}

#[test]
fn digest_stream_has_one_digest_per_tick_and_honors_inputs() {
    let bundle = Arc::new(test_ridges_bundle());
    let inputs = read_inputs(Some(&repo().join("scenarios/inputs/test-ridges-parity.json"))).unwrap();
    assert_eq!(inputs.len(), 3);
    let with = digest_stream(bundle.clone(), 7, 200, &inputs).unwrap();
    let without = digest_stream(bundle.clone(), 7, 200, &[]).unwrap();
    assert_eq!(with.digests.len(), 200);
    assert_eq!(with.digests, digest_stream(bundle.clone(), 7, 200, &inputs).unwrap().digests);
    // Pending inputs are part of the state, so the streams differ from the first tick.
    assert_ne!(with.digests[0], without.digests[0]);
    let summary = run(bundle, 7, 200, &inputs).unwrap();
    assert_eq!(summary.final_digest, with.digests[199]);
    assert_eq!(summary.metrics.inputs_applied, 2);
}

#[test]
fn los_bench_counts_pairs_in_range() {
    let r = bench_los(&test_ridges_bundle(), 20, 1_000_000.0, 1, 1);
    assert_eq!(r.pairs_in_range, 190);
}

#[test]
fn writes_the_test_world_files() {
    let tmp = std::env::temp_dir().join("skein-cli-world");
    let _ = std::fs::remove_dir_all(&tmp);
    let written = write_test_world(&tmp).unwrap();
    assert_eq!(written.len(), 4);
    assert!(load_bundle(&tmp.join("test-ridges.json")).is_ok());
}
```

`scenarios/inputs/test-ridges-parity.json`:
```json
[
  { "tick": 150, "input": { "SetPatrolArea": { "center": { "e": 1800.0, "n": 1800.0 }, "radius": 500.0 } } },
  { "tick": 150, "input": { "SetPatrolArea": { "center": { "e": 700.0, "n": 1900.0 }, "radius": 400.0 } } },
  { "tick": 900, "input": { "SetPatrolArea": { "center": { "e": 1270.0, "n": 1270.0 }, "radius": 1000.0 } } }
]
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-cli`
Expected: FAIL to compile (unresolved imports from `skein_cli`).

- [ ] **Step 3: Implement the library**

`crates/skein-cli/src/lib.rs`:
```rust
//! Native tools: headless runs, digest streams, benchmarks and test-world files.

use serde::Serialize;
use skein_engine::scenario::{Scenario, ScenarioBundle};
use skein_engine::sim::{Metrics, Sim};
use skein_engine::testworld::test_ridges_files;
use skein_model::geom::Vec2;
use skein_model::msg::ScheduledInput;
use skein_model::rng::{Stream, draw, unit};
use skein_model::terrain::TerrainHeader;
use std::path::{Path, PathBuf};
use std::sync::Arc;

#[derive(Debug)]
pub struct CliError(pub String);

impl std::fmt::Display for CliError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for CliError {}

fn read_bytes(path: &Path) -> Result<Vec<u8>, CliError> {
    std::fs::read(path).map_err(|e| CliError(format!("{}: {e}", path.display())))
}

fn read_text(path: &Path) -> Result<String, CliError> {
    std::fs::read_to_string(path).map_err(|e| CliError(format!("{}: {e}", path.display())))
}

fn write_text(path: &Path, text: &str) -> Result<(), CliError> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| CliError(format!("{}: {e}", dir.display())))?;
    }
    std::fs::write(path, text).map_err(|e| CliError(format!("{}: {e}", path.display())))
}

/// Load a scenario file and the terrain and road files it references.
pub fn load_bundle(scenario_path: &Path) -> Result<ScenarioBundle, CliError> {
    let context = |e: &dyn std::fmt::Display| CliError(format!("{}: {e}", scenario_path.display()));
    let scenario_json = read_text(scenario_path)?;
    let scenario = Scenario::from_json(&scenario_json).map_err(|e| context(&e))?;
    let base = scenario_path.parent().unwrap_or(Path::new("."));
    let header_path = base.join(&scenario.terrain);
    let header_json = read_text(&header_path)?;
    let header: TerrainHeader = serde_json::from_str(&header_json)
        .map_err(|e| CliError(format!("{}: terrain header: {e}", header_path.display())))?;
    let heights = read_bytes(&header_path.parent().unwrap_or(base).join(&header.heights))?;
    let roads_json = read_text(&base.join(&scenario.roads))?;
    ScenarioBundle::from_parts(&scenario_json, &header_json, &heights, &roads_json).map_err(|e| context(&e))
}

pub fn read_inputs(path: Option<&Path>) -> Result<Vec<ScheduledInput>, CliError> {
    match path {
        None => Ok(Vec::new()),
        Some(p) => serde_json::from_str(&read_text(p)?).map_err(|e| CliError(format!("{}: {e}", p.display()))),
    }
}

fn scheduled_sim(bundle: Arc<ScenarioBundle>, seed: u64, inputs: &[ScheduledInput]) -> Result<Sim, CliError> {
    let mut sim = Sim::new(bundle, seed);
    for s in inputs {
        sim.schedule(s.clone()).map_err(|e| CliError(e.to_string()))?;
    }
    Ok(sim)
}

#[derive(Debug, Serialize)]
pub struct DigestStream {
    pub scenario: String,
    pub seed: u64,
    pub ticks: u64,
    pub digests: Vec<String>,
}

pub fn digest_stream(
    bundle: Arc<ScenarioBundle>,
    seed: u64,
    ticks: u64,
    inputs: &[ScheduledInput],
) -> Result<DigestStream, CliError> {
    let scenario = bundle.scenario.name.clone();
    let mut sim = scheduled_sim(bundle, seed, inputs)?;
    let mut digests = Vec::with_capacity(ticks as usize);
    for _ in 0..ticks {
        sim.step();
        digests.push(sim.digest_hex());
    }
    Ok(DigestStream { scenario, seed, ticks, digests })
}

#[derive(Debug, Serialize)]
pub struct RunSummary {
    pub scenario: String,
    pub seed: u64,
    pub ticks: u64,
    pub final_digest: String,
    pub drones: usize,
    pub vehicles: usize,
    pub metrics: Metrics,
}

pub fn run(bundle: Arc<ScenarioBundle>, seed: u64, ticks: u64, inputs: &[ScheduledInput]) -> Result<RunSummary, CliError> {
    let scenario = bundle.scenario.name.clone();
    let mut sim = scheduled_sim(bundle, seed, inputs)?;
    for _ in 0..ticks {
        sim.step();
    }
    Ok(RunSummary {
        scenario,
        seed,
        ticks,
        final_digest: sim.digest_hex(),
        drones: sim.drones().len(),
        vehicles: sim.vehicles().len(),
        metrics: sim.metrics().clone(),
    })
}

#[allow(clippy::disallowed_methods, reason = "benchmark timing is measurement, not simulation")]
fn now() -> std::time::Instant {
    std::time::Instant::now()
}

#[derive(Debug, Serialize)]
pub struct StepBench {
    pub scenario: String,
    pub drones: u32,
    pub vehicles: u32,
    pub ticks: u64,
    pub total_ms: f64,
    pub mean_tick_us: f64,
}

/// Time `ticks` steps, optionally overriding the fleet size (the scale probe).
pub fn bench_steps(bundle: &ScenarioBundle, drones: Option<u32>, seed: u64, ticks: u64) -> StepBench {
    let mut b = bundle.clone();
    if let Some(n) = drones {
        b.scenario.fleet.count = n;
    }
    let (scenario, count, vehicles) = (b.scenario.name.clone(), b.scenario.fleet.count, b.scenario.vehicles.count);
    let mut sim = Sim::new(Arc::new(b), seed);
    let start = now();
    for _ in 0..ticks {
        sim.step();
    }
    let total_ms = start.elapsed().as_secs_f64() * 1000.0;
    StepBench { scenario, drones: count, vehicles, ticks, total_ms, mean_tick_us: total_ms * 1000.0 / ticks as f64 }
}

#[derive(Debug, Serialize)]
pub struct LosBench {
    pub drones: u32,
    pub range_m: f64,
    pub pairs_in_range: u64,
    pub rounds: u32,
    pub mean_round_ms: f64,
    pub mean_pair_us: f64,
}

/// Cost of one round of pairwise terrain line-of-sight checks among `drones` at search altitude,
/// limited to pairs within `range_m`. Informs the M2 radio model's browser budget.
pub fn bench_los(bundle: &ScenarioBundle, drones: u32, range_m: f64, rounds: u32, seed: u64) -> LosBench {
    let t = &bundle.terrain;
    let agl = bundle.scenario.drone.search_agl;
    let points: Vec<_> = (0..u64::from(drones))
        .map(|i| {
            let p = Vec2::new(
                unit(draw(seed, Stream::DroneLaunch, i, 1, 0)) * t.width_m(),
                unit(draw(seed, Stream::DroneLaunch, i, 1, 1)) * t.depth_m(),
            );
            p.with_up(t.height_at(p) + agl)
        })
        .collect();
    let mut pairs = 0u64;
    let mut visible = 0u64;
    let start = now();
    for _ in 0..rounds.max(1) {
        pairs = 0;
        for (i, &a) in points.iter().enumerate() {
            for &b in &points[i + 1..] {
                if (a - b).norm() <= range_m {
                    pairs += 1;
                    visible += u64::from(t.line_of_sight(a, b));
                }
            }
        }
    }
    std::hint::black_box(visible);
    let rounds = rounds.max(1);
    let total_ms = start.elapsed().as_secs_f64() * 1000.0;
    let mean_round_ms = total_ms / f64::from(rounds);
    LosBench {
        drones,
        range_m,
        pairs_in_range: pairs,
        rounds,
        mean_round_ms,
        mean_pair_us: if pairs == 0 { 0.0 } else { mean_round_ms * 1000.0 / pairs as f64 },
    }
}

/// Write the synthetic test world into `scenarios_dir` (normally the repository's `scenarios/`).
pub fn write_test_world(scenarios_dir: &Path) -> Result<Vec<PathBuf>, CliError> {
    let f = test_ridges_files();
    let tile = scenarios_dir.join("tiles/test-ridges");
    let files = [
        (scenarios_dir.join("test-ridges.json"), format!("{}\n", f.scenario_json)),
        (tile.join("tile.json"), format!("{}\n", f.terrain_header_json)),
        (tile.join("roads.json"), format!("{}\n", f.roads_json)),
    ];
    let mut written = Vec::new();
    for (path, text) in files {
        write_text(&path, &text)?;
        written.push(path);
    }
    let heights = tile.join("height.u16");
    std::fs::write(&heights, &f.heights).map_err(|e| CliError(format!("{}: {e}", heights.display())))?;
    written.push(heights);
    Ok(written)
}
```

- [ ] **Step 4: Implement the binary**

`crates/skein-cli/src/main.rs`:
```rust
use skein_cli::{CliError, bench_los, bench_steps, digest_stream, load_bundle, read_inputs, run, write_test_world};
use std::collections::BTreeMap;
use std::path::Path;
use std::process::ExitCode;
use std::sync::Arc;

const USAGE: &str = "usage: skein <command> [--flag value …]

commands:
  run           --scenario FILE --seed N [--ticks N] [--inputs FILE] [--out FILE]
  digest        --scenario FILE --seed N --ticks N [--inputs FILE] --out FILE
  bench         --scenario FILE [--seed N] [--ticks N] [--drones N]
  bench-los     --scenario FILE [--seed N] [--drones N] [--range M] [--rounds N]
  gen-test-tile --out DIR
  help";

struct Flags(BTreeMap<String, String>);

impl Flags {
    fn parse(args: &[String]) -> Result<Self, CliError> {
        let mut map = BTreeMap::new();
        let mut it = args.iter();
        while let Some(key) = it.next() {
            let name = key.strip_prefix("--").ok_or_else(|| CliError(format!("unexpected argument {key}\n\n{USAGE}")))?;
            let value = it.next().ok_or_else(|| CliError(format!("--{name} needs a value")))?;
            map.insert(name.to_owned(), value.clone());
        }
        Ok(Self(map))
    }
    fn get(&self, key: &str) -> Option<&str> {
        self.0.get(key).map(String::as_str)
    }
    fn required(&self, key: &str) -> Result<&str, CliError> {
        self.get(key).ok_or_else(|| CliError(format!("missing --{key}\n\n{USAGE}")))
    }
    fn number<T: std::str::FromStr>(&self, key: &str, default: T) -> Result<T, CliError> {
        match self.get(key) {
            None => Ok(default),
            Some(v) => v.parse().map_err(|_| CliError(format!("--{key}: not a number: {v}"))),
        }
    }
}

fn emit(json: String, out: Option<&str>) -> Result<(), CliError> {
    match out {
        Some(path) => std::fs::write(path, json).map_err(|e| CliError(format!("{path}: {e}"))),
        None => {
            println!("{json}");
            Ok(())
        }
    }
}

fn to_json<T: serde::Serialize>(value: &T) -> String {
    serde_json::to_string_pretty(value).expect("CLI output serializes")
}

fn cli(args: &[String]) -> Result<(), CliError> {
    let (command, rest) = args.split_first().ok_or_else(|| CliError(USAGE.to_owned()))?;
    let flags = Flags::parse(rest)?;
    match command.as_str() {
        "run" | "digest" => {
            let bundle = Arc::new(load_bundle(Path::new(flags.required("scenario")?))?);
            let seed = flags.number("seed", 1u64)?;
            let ticks = flags.number("ticks", bundle.duration_ticks())?;
            let inputs = read_inputs(flags.get("inputs").map(Path::new))?;
            if command == "run" {
                emit(to_json(&run(bundle, seed, ticks, &inputs)?), flags.get("out"))
            } else {
                let stream = digest_stream(bundle, seed, ticks, &inputs)?;
                emit(serde_json::to_string(&stream).expect("digests serialize"), Some(flags.required("out")?))
            }
        }
        "bench" => {
            let bundle = load_bundle(Path::new(flags.required("scenario")?))?;
            let drones = flags.get("drones").map(|_| flags.number("drones", 0u32)).transpose()?;
            let result = bench_steps(&bundle, drones, flags.number("seed", 1u64)?, flags.number("ticks", 1000u64)?);
            emit(to_json(&result), None)
        }
        "bench-los" => {
            let bundle = load_bundle(Path::new(flags.required("scenario")?))?;
            let result = bench_los(
                &bundle,
                flags.number("drones", 50u32)?,
                flags.number("range", 5000.0f64)?,
                flags.number("rounds", 5u32)?,
                flags.number("seed", 1u64)?,
            );
            emit(to_json(&result), None)
        }
        "gen-test-tile" => {
            for path in write_test_world(Path::new(flags.required("out")?))? {
                println!("wrote {}", path.display());
            }
            Ok(())
        }
        "help" | "--help" | "-h" => {
            println!("{USAGE}");
            Ok(())
        }
        other => Err(CliError(format!("unknown command {other}\n\n{USAGE}"))),
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match cli(&args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("error: {e}");
            ExitCode::FAILURE
        }
    }
}
```

- [ ] **Step 5: Generate and commit-ready the test world, then run the tests**

Run:
```bash
cargo run -p skein-cli --release -- gen-test-tile --out scenarios
cargo test -p skein-cli
```
Expected: four `wrote …` lines; then PASS, 6 tests.

Sanity-check the binary:
```bash
./target/release/skein run --scenario scenarios/test-ridges.json --seed 7 --ticks 600
./target/release/skein bench --scenario scenarios/test-ridges.json --ticks 2000
./target/release/skein digest --scenario scenarios/test-ridges.json --seed 1 --ticks 10 --out /tmp/d.json && head -c 200 /tmp/d.json
./target/release/skein run --scenario missing.json --seed 1; echo "exit $?"
```
Expected: a run summary JSON with `"clearance_interventions": 0`; a bench JSON with `mean_tick_us`; the first 200 characters of a digest file; `error: missing.json: …` and `exit 1`.

- [ ] **Step 6: Add the criterion benchmark**

Append to `crates/skein-engine/Cargo.toml`:
```toml
[[bench]]
name = "step"
harness = false
```

`crates/skein-engine/benches/step.rs`:
```rust
use criterion::{Criterion, criterion_group, criterion_main};
use skein_engine::sim::Sim;
use skein_engine::testworld::test_ridges_bundle;
use std::hint::black_box;
use std::sync::Arc;

fn step(c: &mut Criterion) {
    let bundle = Arc::new(test_ridges_bundle());
    c.bench_function("step/test-ridges (8 drones, 4 vehicles)", |b| {
        let mut sim = Sim::new(bundle.clone(), 1);
        b.iter(|| {
            sim.step();
            black_box(sim.tick())
        });
    });
    c.bench_function("digest/test-ridges", |b| {
        let mut sim = Sim::new(bundle.clone(), 1);
        for _ in 0..100 {
            sim.step();
        }
        b.iter(|| black_box(sim.digest()));
    });
}

criterion_group!(benches, step);
criterion_main!(benches);
```

Run: `cargo bench -p skein-engine --bench step -- --quick`
Expected: two benchmark lines with times. (Criterion uses the wall clock inside the bench harness, outside the simulation crates' lint scope.)

- [ ] **Step 7: Lint, format, commit**

```bash
cargo clippy --workspace --all-targets -- -D warnings && cargo fmt --all --check
git add crates/skein-cli crates/skein-engine/Cargo.toml crates/skein-engine/benches scenarios/test-ridges.json scenarios/tiles/test-ridges scenarios/inputs/test-ridges-parity.json
git commit -m "feat(cli): add headless runs, digest streams, benchmarks and the committed test world"
```

---

### Task 13: WASM facade and native/WASM parity

**Files:**
- Modify: `crates/skein-wasm/src/lib.rs`
- Create: `tools/parity/cases.txt`, `tools/parity/parity.sh`, `tools/parity/run-wasm.mjs`, `tools/parity/compare.mjs`

**Interfaces:**
- Consumes: `ScenarioBundle::from_parts`, `Sim` API, frame writers, `ENGINE_VERSION`.
- Produces (JS names): `new WasmSim(scenarioJson, terrainHeaderJson, heights: Uint8Array, roadsJson, seed: bigint)`, static `WasmSim.engineVersion()`, `tick(): bigint`, `durationTicks(): bigint`, `droneCount()`, `vehicleCount()`, `scenarioName()`, `step()`, `stepN(n)`, `applyInput(json): bigint`, `scheduleInput(tick: bigint, json)`, `clearPendingInputs()`, `digestHex()`, `snapshot(): Uint8Array`, `loadSnapshot(bytes)`, `drones()/vehicles()/fleetPicture(): Float32Array`, `drainEventsJson(): string`, `droneInfoJson(id): string | undefined`, `free()`.

- [ ] **Step 1: Install wasm-pack**

Run: `cargo install wasm-pack --locked` (or confirm `wasm-pack --version` already works).
Expected: `wasm-pack 0.13` or newer.

- [ ] **Step 2: Implement the facade**

`crates/skein-wasm/src/lib.rs`:
```rust
//! Browser facade over the Skein engine. Thin by design: all behavior lives in `skein-engine`.

use skein_engine::scenario::ScenarioBundle;
use skein_engine::sim::Sim;
use skein_model::msg::{OperatorInput, ScheduledInput};
use std::sync::Arc;
use wasm_bindgen::prelude::*;

fn js_err(e: impl std::fmt::Display) -> JsError {
    JsError::new(&e.to_string())
}

#[wasm_bindgen]
pub struct WasmSim {
    sim: Sim,
    scratch: Vec<f32>,
}

#[wasm_bindgen]
impl WasmSim {
    #[wasm_bindgen(constructor)]
    pub fn new(
        scenario_json: &str,
        terrain_header_json: &str,
        heights: &[u8],
        roads_json: &str,
        seed: u64,
    ) -> Result<WasmSim, JsError> {
        let bundle = ScenarioBundle::from_parts(scenario_json, terrain_header_json, heights, roads_json).map_err(js_err)?;
        Ok(Self { sim: Sim::new(Arc::new(bundle), seed), scratch: Vec::new() })
    }

    #[wasm_bindgen(js_name = engineVersion)]
    pub fn engine_version() -> String {
        skein_engine::ENGINE_VERSION.to_owned()
    }

    pub fn tick(&self) -> u64 {
        self.sim.tick()
    }

    #[wasm_bindgen(js_name = durationTicks)]
    pub fn duration_ticks(&self) -> u64 {
        self.sim.duration_ticks()
    }

    #[wasm_bindgen(js_name = droneCount)]
    pub fn drone_count(&self) -> u32 {
        self.sim.drones().len() as u32
    }

    #[wasm_bindgen(js_name = vehicleCount)]
    pub fn vehicle_count(&self) -> u32 {
        self.sim.vehicles().len() as u32
    }

    #[wasm_bindgen(js_name = scenarioName)]
    pub fn scenario_name(&self) -> String {
        self.sim.bundle().scenario.name.clone()
    }

    pub fn step(&mut self) {
        self.sim.step();
    }

    #[wasm_bindgen(js_name = stepN)]
    pub fn step_n(&mut self, n: u32) {
        for _ in 0..n {
            self.sim.step();
        }
    }

    /// Queue an operator input (serde JSON) for the next tick; returns that tick.
    #[wasm_bindgen(js_name = applyInput)]
    pub fn apply_input(&mut self, input_json: &str) -> Result<u64, JsError> {
        let input: OperatorInput = serde_json::from_str(input_json).map_err(js_err)?;
        Ok(self.sim.apply(input).tick)
    }

    #[wasm_bindgen(js_name = scheduleInput)]
    pub fn schedule_input(&mut self, tick: u64, input_json: &str) -> Result<(), JsError> {
        let input: OperatorInput = serde_json::from_str(input_json).map_err(js_err)?;
        self.sim.schedule(ScheduledInput { tick, input }).map_err(js_err)
    }

    #[wasm_bindgen(js_name = clearPendingInputs)]
    pub fn clear_pending_inputs(&mut self) {
        self.sim.clear_pending_inputs();
    }

    #[wasm_bindgen(js_name = digestHex)]
    pub fn digest_hex(&self) -> String {
        self.sim.digest_hex()
    }

    pub fn snapshot(&self) -> Vec<u8> {
        self.sim.snapshot()
    }

    #[wasm_bindgen(js_name = loadSnapshot)]
    pub fn load_snapshot(&mut self, bytes: &[u8]) -> Result<(), JsError> {
        self.sim.load_snapshot(bytes).map_err(js_err)
    }

    pub fn drones(&mut self) -> js_sys::Float32Array {
        self.sim.write_drones(&mut self.scratch);
        js_sys::Float32Array::from(self.scratch.as_slice())
    }

    pub fn vehicles(&mut self) -> js_sys::Float32Array {
        self.sim.write_vehicles(&mut self.scratch);
        js_sys::Float32Array::from(self.scratch.as_slice())
    }

    #[wasm_bindgen(js_name = fleetPicture)]
    pub fn fleet_picture(&mut self) -> js_sys::Float32Array {
        self.sim.write_fleet_picture(&mut self.scratch);
        js_sys::Float32Array::from(self.scratch.as_slice())
    }

    #[wasm_bindgen(js_name = drainEventsJson)]
    pub fn drain_events_json(&mut self) -> String {
        serde_json::to_string(&self.sim.drain_events()).unwrap_or_else(|_| "[]".to_owned())
    }

    #[wasm_bindgen(js_name = droneInfoJson)]
    pub fn drone_info_json(&self, id: u32) -> Option<String> {
        self.sim.drone_info(id).and_then(|info| serde_json::to_string(&info).ok())
    }
}
```

Run: `cargo clippy -p skein-wasm --target wasm32-unknown-unknown -- -D warnings && cargo build -p skein-wasm --target wasm32-unknown-unknown --release`
Expected: PASS.

- [ ] **Step 3: Write the parity harness**

`tools/parity/run-wasm.mjs`:
```js
#!/usr/bin/env node
// Runs a scenario in the WASM build and writes its per-tick digest stream. Also checks that
// resuming from a mid-run snapshot reproduces the final digest.
// Usage: node tools/parity/run-wasm.mjs --scenario FILE --seed N --ticks N [--inputs FILE] --out FILE
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { WasmSim } = require('../../crates/skein-wasm/pkg-node/skein_wasm.js');

function parse(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`bad argument ${argv[i]}`);
    out[argv[i].slice(2)] = argv[i + 1];
  }
  for (const k of ['scenario', 'seed', 'ticks', 'out']) if (!out[k]) throw new Error(`missing --${k}`);
  return out;
}

const a = parse(process.argv.slice(2));
const scenarioJson = readFileSync(a.scenario, 'utf8');
const scenario = JSON.parse(scenarioJson);
const base = dirname(a.scenario);
const headerPath = join(base, scenario.terrain);
const headerJson = readFileSync(headerPath, 'utf8');
const heights = new Uint8Array(readFileSync(join(dirname(headerPath), JSON.parse(headerJson).heights)));
const roadsJson = readFileSync(join(base, scenario.roads), 'utf8');
const seed = BigInt(a.seed);
const ticks = Number(a.ticks);
const inputs = a.inputs ? JSON.parse(readFileSync(a.inputs, 'utf8')) : [];

const create = () => {
  const sim = new WasmSim(scenarioJson, headerJson, heights, roadsJson, seed);
  for (const s of inputs) sim.scheduleInput(BigInt(s.tick), JSON.stringify(s.input));
  return sim;
};

const sim = create();
const mid = Math.floor(ticks / 2);
const digests = [];
let snapshot = null;
for (let i = 1; i <= ticks; i++) {
  sim.step();
  digests.push(sim.digestHex());
  if (i === mid) snapshot = sim.snapshot();
}
if (snapshot) {
  const resumed = new WasmSim(scenarioJson, headerJson, heights, roadsJson, seed);
  resumed.loadSnapshot(snapshot);
  resumed.stepN(ticks - mid);
  if (resumed.digestHex() !== digests[ticks - 1]) {
    console.error(`restore mismatch: resumed ${resumed.digestHex()} vs ${digests[ticks - 1]}`);
    process.exit(1);
  }
}
writeFileSync(a.out, JSON.stringify({ scenario: sim.scenarioName(), seed: a.seed, ticks, digests }));
```

`tools/parity/compare.mjs`:
```js
#!/usr/bin/env node
// Compares two digest streams and reports the first divergent tick.
import { readFileSync } from 'node:fs';

const [aPath, bPath] = process.argv.slice(2);
const a = JSON.parse(readFileSync(aPath, 'utf8'));
const b = JSON.parse(readFileSync(bPath, 'utf8'));
if (a.digests.length !== b.digests.length) {
  console.error(`length differs: ${a.digests.length} vs ${b.digests.length}`);
  process.exit(1);
}
const i = a.digests.findIndex((d, k) => d !== b.digests[k]);
if (i >= 0) {
  console.error(`first divergence at tick ${i + 1}: ${a.digests[i]} vs ${b.digests[i]}`);
  process.exit(1);
}
console.log(`parity ok: ${a.scenario}, ${a.digests.length} ticks, final ${a.digests.at(-1)}`);
```

`tools/parity/cases.txt`:
```text
# name scenario seed ticks inputs
test-ridges scenarios/test-ridges.json 7 3000 scenarios/inputs/test-ridges-parity.json
```

`tools/parity/parity.sh`:
```bash
#!/usr/bin/env bash
# Native vs WASM determinism check: every case must produce identical per-tick digests.
set -euo pipefail
cd "$(dirname "$0")/../.."
wasm-pack build crates/skein-wasm --release --target nodejs --out-dir pkg-node --out-name skein_wasm
cargo build --release -p skein-cli
mkdir -p target/parity
while read -r name scenario seed ticks inputs; do
  case "${name:-#}" in \#*) continue ;; esac
  ./target/release/skein digest --scenario "$scenario" --seed "$seed" --ticks "$ticks" --inputs "$inputs" --out "target/parity/$name-native.json"
  node tools/parity/run-wasm.mjs --scenario "$scenario" --seed "$seed" --ticks "$ticks" --inputs "$inputs" --out "target/parity/$name-wasm.json"
  node tools/parity/compare.mjs "target/parity/$name-native.json" "target/parity/$name-wasm.json"
done < tools/parity/cases.txt
```

- [ ] **Step 4: Run parity**

Run: `bash tools/parity/parity.sh`
Expected: wasm-pack build output, then `parity ok: Test Ridges, 3000 ticks, final <hex>`. If it reports a divergence, do not change the check: find the first divergent tick, and look for a banned API, a float `%`, or iteration over an unordered collection in the code that runs at that tick.

- [ ] **Step 5: Prove the comparison bites**

Run:
```bash
node -e "const f=require('fs');const d=JSON.parse(f.readFileSync('target/parity/test-ridges-wasm.json'));d.digests[41]='0'.repeat(64);f.writeFileSync('target/parity/tampered.json',JSON.stringify(d))"
node tools/parity/compare.mjs target/parity/test-ridges-native.json target/parity/tampered.json; echo "exit $?"
```
Expected: `first divergence at tick 42: …` and `exit 1`.

- [ ] **Step 6: Commit**

```bash
git add crates/skein-wasm/src/lib.rs tools/parity
git commit -m "feat(wasm): add the browser facade and native/WASM digest parity check"
```

---

### Task 14: Web app scaffold, transport, worker and session logic

**Files:**
- Create: `web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/eslint.config.js`, `web/index.html`
- Create: `web/src/main.tsx`, `web/src/App.tsx`, `web/src/ui/Hud.tsx`, `web/src/ui/format.ts`, `web/src/ui/format.test.ts`, `web/src/ui/app.css`
- Create: `web/src/transport/types.ts`, `web/src/transport/frame.ts`, `web/src/transport/frame.test.ts`, `web/src/transport/workerTransport.ts`, `web/src/transport/workerTransport.test.ts`
- Create: `web/src/worker/protocol.ts`, `web/src/worker/session.ts`, `web/src/worker/session.test.ts`, `web/src/worker/pacer.ts`, `web/src/worker/pacer.test.ts`, `web/src/worker/load.ts`, `web/src/worker/load.test.ts`, `web/src/worker/sim.worker.ts`
- Create: `web/src/state/store.ts`

**Interfaces:**
- Consumes: the WASM API from Task 13 (built with `npm run wasm` into `web/src/wasm/pkg`), scenario files served from `scenarios/` (Vite `publicDir`).
- Produces:
  - `SimTransport` (`start(scenarioUrl, seed: bigint) → Promise<SessionInfo>`, `send(input)`, `onFrame(cb) → unsubscribe`, `onError(cb) → unsubscribe`, `query('drone', id) → Promise<DroneInfo | null>`, `seek(tick) → Promise<void>` (coalesced), `setRate(ticksPerSecond)`, `dispose()`).
  - `Frame { tick, drones, vehicles, fleet: Float32Array, stats: { stepMs, ticksStepped } }`; strides `DRONE_STRIDE = 6`, `VEHICLE_STRIDE = 4`, `FLEET_STRIDE = 5`, `HEADING_OFFSET = 3`; `lerpAngle`, `interpolateInto`, `alphaAt`.
  - `InputLog` (`seeked()`, `beginLiveInput(currentTick): boolean`, `push`, `after(tick)`), `planSeek`, `clampTick`, `SNAPSHOT_INTERVAL = 100`; `Pacer` (`setRate`, `due(now, max)`, `rebase`).
  - zustand `useStore` with `transport, session, error, prev, curr, prevAt, currAt, rate, playing, selectedDrone` and actions `receiveFrame(frame, now)`, `setSession`, `setError`, `play`, `pause`, `setRate`, `seek`, `select`; `RATES = [10, 40, 160]`.
  - `window.__skeinStore` for browser tests.

- [ ] **Step 1: Write the project files**

`web/package.json`:
```json
{
  "name": "skein-web",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "wasm": "wasm-pack build ../crates/skein-wasm --release --target web --out-dir ../../web/src/wasm/pkg --out-name skein_wasm",
    "dev": "vite",
    "build": "tsc -p tsconfig.json && vite build",
    "preview": "vite preview --port 5190 --strictPort",
    "test": "vitest run",
    "lint": "eslint .",
    "typecheck": "tsc -p tsconfig.json",
    "smoke": "playwright test"
  },
  "dependencies": {
    "@react-three/drei": "^10.7.7",
    "@react-three/fiber": "^9.6.1",
    "react": "^19.2.7",
    "react-dom": "^19.2.7",
    "three": "^0.185.1",
    "zustand": "^5.0.14"
  },
  "devDependencies": {
    "@eslint/js": "^10.0.1",
    "@playwright/test": "^1.61.1",
    "@types/node": "^24.13.2",
    "@types/react": "^19.2.17",
    "@types/react-dom": "^19.2.3",
    "@types/three": "^0.185.0",
    "@vitejs/plugin-react": "^6.0.3",
    "eslint": "^10.6.0",
    "typescript": "~6.0.2",
    "typescript-eslint": "^8.62.1",
    "vite": "^8.1.1",
    "vitest": "^4.1.9"
  }
}
```

`web/tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "isolatedModules": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "types": ["vite/client", "node"]
  },
  "include": ["src", "e2e", "vite.config.ts", "playwright.config.ts"]
}
```

`web/vite.config.ts`:
```ts
/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Scenario and tile files are served straight from the repository's scenarios/ directory.
  publicDir: '../scenarios',
  worker: { format: 'es' },
  server: { port: 5190, strictPort: true },
  test: { include: ['src/**/*.test.ts'] },
});
```

`web/eslint.config.js`:
```js
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig([
  { ignores: ['dist', 'src/wasm/pkg', 'test-results', 'playwright-report'] },
  js.configs.recommended,
  tseslint.configs.recommended,
]);
```

`web/index.html`:
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Skein</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

Run: `cd web && npm install && npm run wasm`
Expected: `node_modules/` populated, `src/wasm/pkg/skein_wasm.js`, `skein_wasm_bg.wasm` and `skein_wasm.d.ts` created.

- [ ] **Step 2: Write the shared types and frame math with failing tests**

`web/src/transport/types.ts`:
```ts
export interface Vec2 {
  e: number;
  n: number;
}

export interface PatrolArea {
  center: Vec2;
  radius: number;
}

/** Mirrors `skein_model::msg::OperatorInput` (serde externally tagged JSON). */
export type OperatorInput = { SetPatrolArea: PatrolArea };

export interface TerrainHeader {
  format: string;
  name: string;
  cols: number;
  rows: number;
  cell_m: number;
  height_scale_m: number;
  height_offset_m: number;
  heights: string;
}

export type RoadClass = 'primary' | 'secondary' | 'local' | 'trail';

export interface RoadsFile {
  format: string;
  nodes: [number, number][];
  edges: { a: number; b: number; class: RoadClass; points: [number, number][] }[];
}

export interface ScenarioFile {
  format: string;
  name: string;
  terrain: string;
  roads: string;
  duration_s: number;
  ground_station: Vec2;
  fleet: { count: number; launch_center: Vec2; launch_radius: number };
  vehicles: { count: number };
  patrol: PatrolArea;
}

export interface SessionInfo {
  scenario: ScenarioFile;
  engineVersion: string;
  tickHz: number;
  durationTicks: number;
  drones: number;
  vehicles: number;
  terrain: { header: TerrainHeader; heights: Uint16Array };
  roads: RoadsFile;
}

export interface DroneInfo {
  id: number;
  pos: { e: number; n: number; u: number };
  vel: { e: number; n: number; u: number };
  record: { activity: 'Idle' | 'Patrol'; target: Vec2 | null; reason: string; last_change_tick: number };
  command: { goal: Vec2; agl: number; speed: number } | null;
}

export interface QueryResults {
  drone: DroneInfo | null;
}

export type QueryKind = keyof QueryResults;

/** The single seam between the UI and a simulation (spec §4.3). */
export interface SimTransport {
  start(scenarioUrl: string, seed: bigint): Promise<SessionInfo>;
  send(input: OperatorInput): void;
  onFrame(cb: (frame: import('./frame').Frame) => void): () => void;
  onError(cb: (message: string) => void): () => void;
  query<K extends QueryKind>(kind: K, id: number): Promise<QueryResults[K]>;
  seek(tick: number): Promise<void>;
  setRate(ticksPerSecond: number): void;
  dispose(): void;
}
```

`web/src/transport/frame.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { DRONE_STRIDE, HEADING_OFFSET, alphaAt, interpolateInto, lerpAngle } from './frame';

describe('lerpAngle', () => {
  test('takes the short way across ±π', () => {
    expect(Math.abs(lerpAngle(3.0, -3.0, 0.5))).toBeCloseTo(Math.PI, 2);
    expect(lerpAngle(0.2, 0.4, 0.5)).toBeCloseTo(0.3, 10);
  });
});

describe('interpolateInto', () => {
  test('interpolates positions linearly and headings on the short arc', () => {
    const a = new Float32Array([0, 0, 100, 3.0, 10, 1]);
    const b = new Float32Array([10, 20, 120, -3.0, 10, 1]);
    const out = new Float32Array(DRONE_STRIDE);
    interpolateInto(out, a, b, DRONE_STRIDE, HEADING_OFFSET, 0.5);
    expect(Array.from(out.slice(0, 3))).toEqual([5, 10, 110]);
    expect(Math.abs(out[3])).toBeCloseTo(Math.PI, 2);
  });

  test('falls back to the newer frame when entity counts differ', () => {
    const out = new Float32Array(DRONE_STRIDE);
    const b = new Float32Array([1, 2, 3, 4, 5, 6]);
    interpolateInto(out, new Float32Array(0), b, DRONE_STRIDE, HEADING_OFFSET, 0.5);
    expect(Array.from(out)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('alphaAt', () => {
  test('moves from 0 to 1 over one frame interval and clamps', () => {
    expect(alphaAt(100, 50, 100)).toBe(0);
    expect(alphaAt(125, 50, 100)).toBe(0.5);
    expect(alphaAt(500, 50, 100)).toBe(1);
    expect(alphaAt(100, 100, 100)).toBe(1);
  });
});
```

Run: `cd web && npx vitest run src/transport/frame.test.ts`
Expected: FAIL ("Failed to resolve import './frame'").

`web/src/transport/frame.ts`:
```ts
/** Floats per entity. Must match `skein_engine::frame`. */
export const DRONE_STRIDE = 6; // e, n, u, heading, speed, activity
export const VEHICLE_STRIDE = 4; // e, n, u, heading
export const FLEET_STRIDE = 5; // id, e, n, u, age_s
export const HEADING_OFFSET = 3;

export interface FrameStats {
  /** Mean WASM time per stepped tick in this frame, ms. */
  stepMs: number;
  /** Ticks stepped since the previous frame; 0 marks a discontinuity (start or seek). */
  ticksStepped: number;
}

export interface Frame {
  tick: number;
  drones: Float32Array;
  vehicles: Float32Array;
  fleet: Float32Array;
  stats: FrameStats;
}

/** Interpolate angles (radians) along the shorter arc. */
export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  else if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

/** Write the interpolation a→b into `out`. When entity counts differ, copy `b`. */
export function interpolateInto(
  out: Float32Array,
  a: Float32Array,
  b: Float32Array,
  stride: number,
  angleOffset: number,
  t: number,
): void {
  if (a.length !== b.length) {
    out.set(b.subarray(0, out.length));
    return;
  }
  const n = Math.min(out.length, b.length);
  for (let i = 0; i < n; i++) {
    out[i] = i % stride === angleOffset ? lerpAngle(a[i], b[i], t) : a[i] + (b[i] - a[i]) * t;
  }
}

/** Interpolation factor at `now`: 0 when the newest frame arrives, 1 one frame interval later. */
export function alphaAt(now: number, prevAt: number, currAt: number): number {
  const span = currAt - prevAt;
  if (span <= 0) return 1;
  return Math.min(1, Math.max(0, (now - currAt) / span));
}
```

Run: `npx vitest run src/transport/frame.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 3: Write the session log, seek planning and pacer with failing tests**

`web/src/worker/session.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import type { OperatorInput } from '../transport/types';
import { InputLog, clampTick, planSeek } from './session';

const input = (e: number): OperatorInput => ({ SetPatrolArea: { center: { e, n: 0 }, radius: 10 } });

describe('InputLog', () => {
  test('keeps live inputs, including two in the same tick', () => {
    const log = new InputLog();
    expect(log.beginLiveInput(10)).toBe(false);
    log.push({ tick: 11, input: input(1) });
    expect(log.beginLiveInput(10)).toBe(false);
    log.push({ tick: 11, input: input(2) });
    expect(log.after(10)).toHaveLength(2);
  });

  test('replays after a seek, and branches when a new input arrives', () => {
    const log = new InputLog();
    log.push({ tick: 50, input: input(1) });
    log.push({ tick: 300, input: input(2) });
    log.seeked();
    expect(log.after(100).map((s) => s.tick)).toEqual([300]);
    expect(log.beginLiveInput(120)).toBe(true);
    expect(log.after(0).map((s) => s.tick)).toEqual([50]);
    expect(log.beginLiveInput(121)).toBe(false);
  });
});

describe('seek planning', () => {
  test('uses the latest snapshot at or before the target', () => {
    expect(planSeek([0, 100, 200, 300], 250)).toBe(200);
    expect(planSeek([0, 100], 100)).toBe(100);
    expect(planSeek([], 40)).toBe(0);
  });

  test('clamps targets into the scenario', () => {
    expect(clampTick(-5, 6000)).toBe(0);
    expect(clampTick(9999, 6000)).toBe(6000);
    expect(clampTick(12.6, 6000)).toBe(13);
    expect(clampTick(Number.NaN, 6000)).toBe(0);
  });
});
```

`web/src/worker/pacer.test.ts`:
```ts
import { expect, test } from 'vitest';
import { Pacer } from './pacer';

test('converts elapsed time into ticks at the chosen rate', () => {
  const p = new Pacer(0);
  expect(p.due(1000, 64)).toBe(0); // paused by default
  p.setRate(10, 0);
  expect(p.due(1000, 64)).toBe(10);
  expect(p.due(1050, 64)).toBe(0);
  expect(p.due(2000, 64)).toBe(10);
});

test('caps catch-up and rebases instead of bursting later', () => {
  const p = new Pacer(0);
  p.setRate(160, 0);
  expect(p.due(60_000, 64)).toBe(64);
  expect(p.due(60_016, 64)).toBeLessThanOrEqual(3);
});
```

Run: `npx vitest run src/worker`
Expected: FAIL (modules not found).

`web/src/worker/session.ts`:
```ts
import type { OperatorInput } from '../transport/types';

export interface ScheduledInput {
  tick: number;
  input: OperatorInput;
}

export const SNAPSHOT_INTERVAL = 100;

/**
 * The session's operator input recording. After a seek, recorded inputs replay. A new input
 * issued while replaying branches the timeline: the recorded future is discarded.
 */
export class InputLog {
  private items: ScheduledInput[] = [];
  private replaying = false;

  seeked(): void {
    this.replaying = true;
  }

  /**
   * Call before applying a live input at `currentTick`. Returns true when the timeline branched,
   * in which case the caller must clear the simulation's pending inputs and drop snapshots after
   * `currentTick`.
   */
  beginLiveInput(currentTick: number): boolean {
    if (!this.replaying) return false;
    this.replaying = false;
    this.items = this.items.filter((s) => s.tick <= currentTick);
    return true;
  }

  push(s: ScheduledInput): void {
    this.items.push(s);
  }

  after(tick: number): ScheduledInput[] {
    return this.items.filter((s) => s.tick > tick);
  }
}

/** The latest snapshot tick at or before `target` (0 always exists). */
export function planSeek(snapshotTicks: Iterable<number>, target: number): number {
  let best = 0;
  for (const t of snapshotTicks) if (t <= target && t > best) best = t;
  return best;
}

export function clampTick(tick: number, duration: number): number {
  if (!Number.isFinite(tick)) return 0;
  return Math.min(duration, Math.max(0, Math.round(tick)));
}
```

`web/src/worker/pacer.ts`:
```ts
/** Converts wall time into simulation ticks at a chosen rate without catch-up spirals. */
export class Pacer {
  private rate = 0;
  private base: number;
  private done = 0;

  constructor(now: number) {
    this.base = now;
  }

  setRate(ticksPerSecond: number, now: number): void {
    this.rate = Math.max(0, ticksPerSecond);
    this.rebase(now);
  }

  rebase(now: number): void {
    this.base = now;
    this.done = 0;
  }

  /** Ticks to step now, at most `maxPerCall`. When capped, the schedule rebases so the simulation lags. */
  due(now: number, maxPerCall: number): number {
    if (this.rate <= 0) return 0;
    const n = Math.floor(((now - this.base) * this.rate) / 1000) - this.done;
    if (n > maxPerCall) {
      this.rebase(now);
      return maxPerCall;
    }
    if (n <= 0) return 0;
    this.done += n;
    return n;
  }
}
```

Run: `npx vitest run src/worker`
Expected: PASS, 6 tests.

- [ ] **Step 4: Write scenario loading with failing tests**

`web/src/worker/load.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { type FetchLike, loadScenario } from './load';

function fakeFetch(files: Record<string, string | Uint8Array>): FetchLike {
  return async (url) => {
    const path = new URL(url).pathname;
    const body = files[path];
    return {
      ok: body !== undefined,
      status: body === undefined ? 404 : 200,
      text: async () => (typeof body === 'string' ? body : ''),
      arrayBuffer: async () => (body instanceof Uint8Array ? (body.slice().buffer as ArrayBuffer) : new ArrayBuffer(0)),
    };
  };
}

const scenario = JSON.stringify({ name: 'S', terrain: 'tiles/t/tile.json', roads: 'tiles/t/roads.json' });
const header = JSON.stringify({ heights: 'height.u16' });
const roads = JSON.stringify({ format: 'skein-roads-v1', nodes: [], edges: [] });

describe('loadScenario', () => {
  test('resolves terrain and roads relative to the scenario file', async () => {
    const loaded = await loadScenario(
      fakeFetch({
        '/s.json': scenario,
        '/tiles/t/tile.json': header,
        '/tiles/t/height.u16': new Uint8Array([1, 2, 3, 4]),
        '/tiles/t/roads.json': roads,
      }),
      '/s.json',
      'http://localhost:5190/index.html',
    );
    expect(loaded.scenario.name).toBe('S');
    expect(Array.from(loaded.heights)).toEqual([1, 2, 3, 4]);
    expect(loaded.roads.format).toBe('skein-roads-v1');
  });

  test('names the missing file', async () => {
    await expect(loadScenario(fakeFetch({ '/s.json': scenario }), '/s.json', 'http://x/')).rejects.toThrow(
      /could not load terrain header \(http:\/\/x\/tiles\/t\/tile\.json\): HTTP 404/,
    );
  });

  test('rejects a scenario that is not JSON', async () => {
    await expect(loadScenario(fakeFetch({ '/s.json': '<html>' }), '/s.json', 'http://x/')).rejects.toThrow(
      /scenario http:\/\/x\/s\.json is not valid JSON/,
    );
  });
});
```

Run: `npx vitest run src/worker/load.test.ts`
Expected: FAIL (module not found).

`web/src/worker/load.ts`:
```ts
import type { RoadsFile, ScenarioFile, TerrainHeader } from '../transport/types';

export interface LoadedScenario {
  scenarioJson: string;
  scenario: ScenarioFile;
  headerJson: string;
  header: TerrainHeader;
  heights: Uint8Array;
  roadsJson: string;
  roads: RoadsFile;
}

export type FetchLike = (url: string) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

async function get(fetchFn: FetchLike, url: string, what: string) {
  const response = await fetchFn(url);
  if (!response.ok) throw new Error(`could not load ${what} (${url}): HTTP ${response.status}`);
  return response;
}

function parse<T>(text: string, what: string, url: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`${what} ${url} is not valid JSON`);
  }
}

/** Fetch a scenario and the terrain and road files it references (paths relative to each file). */
export async function loadScenario(fetchFn: FetchLike, scenarioUrl: string, base: string): Promise<LoadedScenario> {
  const scenarioAt = new URL(scenarioUrl, base);
  const scenarioJson = await (await get(fetchFn, scenarioAt.href, 'scenario')).text();
  const scenario = parse<ScenarioFile>(scenarioJson, 'scenario', scenarioAt.href);
  const headerAt = new URL(scenario.terrain, scenarioAt);
  const headerJson = await (await get(fetchFn, headerAt.href, 'terrain header')).text();
  const header = parse<TerrainHeader>(headerJson, 'terrain header', headerAt.href);
  const heightsAt = new URL(header.heights, headerAt);
  const heights = new Uint8Array(await (await get(fetchFn, heightsAt.href, 'terrain heights')).arrayBuffer());
  const roadsAt = new URL(scenario.roads, scenarioAt);
  const roadsJson = await (await get(fetchFn, roadsAt.href, 'roads')).text();
  return { scenarioJson, scenario, headerJson, header, heights, roadsJson, roads: parse<RoadsFile>(roadsJson, 'roads', roadsAt.href) };
}
```

Run: `npx vitest run src/worker/load.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 5: Write the transport with failing tests**

`web/src/worker/protocol.ts`:
```ts
import type { Frame } from '../transport/frame';
import type { OperatorInput, QueryKind, SessionInfo } from '../transport/types';

export type ToWorker =
  | { type: 'start'; scenarioUrl: string; seed: bigint; requestId: number }
  | { type: 'input'; input: OperatorInput }
  | { type: 'seek'; tick: number; requestId: number }
  | { type: 'rate'; ticksPerSecond: number }
  | { type: 'query'; kind: QueryKind; id: number; requestId: number };

export type FromWorker =
  | { type: 'started'; requestId: number; session: SessionInfo }
  | { type: 'frame'; frame: Frame }
  | { type: 'seeked'; requestId: number }
  | { type: 'queryResult'; requestId: number; result: unknown }
  | { type: 'error'; requestId?: number; message: string };
```

`web/src/transport/workerTransport.test.ts`:
```ts
import { expect, test } from 'vitest';
import type { FromWorker, ToWorker } from '../worker/protocol';
import type { Frame } from './frame';
import { WorkerTransport, type WorkerLike } from './workerTransport';

class FakeWorker implements WorkerLike {
  sent: ToWorker[] = [];
  private listener?: (e: MessageEvent<FromWorker>) => void;
  postMessage(msg: ToWorker): void {
    this.sent.push(msg);
  }
  addEventListener(_type: 'message', cb: (e: MessageEvent<FromWorker>) => void): void {
    this.listener = cb;
  }
  terminate(): void {}
  emit(msg: FromWorker): void {
    this.listener?.({ data: msg } as MessageEvent<FromWorker>);
  }
  seeks(): Extract<ToWorker, { type: 'seek' }>[] {
    return this.sent.filter((m): m is Extract<ToWorker, { type: 'seek' }> => m.type === 'seek');
  }
}

test('coalesces seeks to the most recent target', async () => {
  const w = new FakeWorker();
  const t = new WorkerTransport(w);
  const first = t.seek(100);
  const second = t.seek(200);
  const third = t.seek(300);
  expect(w.seeks().map((m) => m.tick)).toEqual([100]);
  w.emit({ type: 'seeked', requestId: w.seeks()[0].requestId });
  await first;
  expect(w.seeks().map((m) => m.tick)).toEqual([100, 300]);
  w.emit({ type: 'seeked', requestId: w.seeks()[1].requestId });
  await Promise.all([second, third]);
});

test('rejects a request when the worker reports its error', async () => {
  const w = new FakeWorker();
  const t = new WorkerTransport(w);
  const started = t.start('/missing.json', 1n);
  const msg = w.sent[0] as Extract<ToWorker, { type: 'start' }>;
  w.emit({ type: 'error', requestId: msg.requestId, message: 'could not load scenario' });
  await expect(started).rejects.toThrow('could not load scenario');
});

test('delivers frames and unsolicited errors to listeners until unsubscribed', () => {
  const w = new FakeWorker();
  const t = new WorkerTransport(w);
  const frames: number[] = [];
  const errors: string[] = [];
  const off = t.onFrame((f) => frames.push(f.tick));
  t.onError((m) => errors.push(m));
  const frame = { tick: 5 } as Frame;
  w.emit({ type: 'frame', frame });
  off();
  w.emit({ type: 'frame', frame });
  w.emit({ type: 'error', message: 'boom' });
  expect(frames).toEqual([5]);
  expect(errors).toEqual(['boom']);
});
```

Run: `npx vitest run src/transport/workerTransport.test.ts`
Expected: FAIL (module not found).

`web/src/transport/workerTransport.ts`:
```ts
import type { FromWorker, ToWorker } from '../worker/protocol';
import type { Frame } from './frame';
import type { OperatorInput, QueryKind, QueryResults, SessionInfo, SimTransport } from './types';

export interface WorkerLike {
  postMessage(msg: ToWorker): void;
  addEventListener(type: 'message', cb: (e: MessageEvent<FromWorker>) => void): void;
  terminate(): void;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

/** `SimTransport` over a Web Worker running the WASM engine. */
export class WorkerTransport implements SimTransport {
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private frameListeners = new Set<(frame: Frame) => void>();
  private errorListeners = new Set<(message: string) => void>();
  private seekInFlight: Promise<void> | null = null;
  private queuedSeek: { tick: number; waiters: Array<() => void> } | null = null;

  constructor(private readonly worker: WorkerLike) {
    worker.addEventListener('message', (e) => this.handle(e.data));
  }

  static create(): WorkerTransport {
    const worker = new Worker(new URL('../worker/sim.worker.ts', import.meta.url), { type: 'module' });
    return new WorkerTransport(worker as unknown as WorkerLike);
  }

  private request<T>(build: (requestId: number) => ToWorker): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.worker.postMessage(build(id));
    });
  }

  private settle(requestId: number, value: unknown): void {
    const p = this.pending.get(requestId);
    if (p) {
      this.pending.delete(requestId);
      p.resolve(value);
    }
  }

  private handle(msg: FromWorker): void {
    switch (msg.type) {
      case 'frame':
        for (const cb of this.frameListeners) cb(msg.frame);
        break;
      case 'started':
        this.settle(msg.requestId, msg.session);
        break;
      case 'seeked':
        this.settle(msg.requestId, undefined);
        break;
      case 'queryResult':
        this.settle(msg.requestId, msg.result);
        break;
      case 'error': {
        const p = msg.requestId === undefined ? undefined : this.pending.get(msg.requestId);
        if (p && msg.requestId !== undefined) {
          this.pending.delete(msg.requestId);
          p.reject(new Error(msg.message));
        } else {
          for (const cb of this.errorListeners) cb(msg.message);
        }
        break;
      }
    }
  }

  start(scenarioUrl: string, seed: bigint): Promise<SessionInfo> {
    return this.request((requestId) => ({ type: 'start', scenarioUrl, seed, requestId }));
  }

  send(input: OperatorInput): void {
    this.worker.postMessage({ type: 'input', input });
  }

  onFrame(cb: (frame: Frame) => void): () => void {
    this.frameListeners.add(cb);
    return () => {
      this.frameListeners.delete(cb);
    };
  }

  onError(cb: (message: string) => void): () => void {
    this.errorListeners.add(cb);
    return () => {
      this.errorListeners.delete(cb);
    };
  }

  query<K extends QueryKind>(kind: K, id: number): Promise<QueryResults[K]> {
    return this.request((requestId) => ({ type: 'query', kind, id, requestId }));
  }

  /** While a seek runs, later requests collapse into one seek to the most recent target. */
  seek(tick: number): Promise<void> {
    if (this.seekInFlight) {
      return new Promise<void>((resolve) => {
        if (this.queuedSeek) {
          this.queuedSeek.tick = tick;
          this.queuedSeek.waiters.push(resolve);
        } else {
          this.queuedSeek = { tick, waiters: [resolve] };
        }
      });
    }
    this.seekInFlight = this.request<void>((requestId) => ({ type: 'seek', tick, requestId })).finally(() => {
      this.seekInFlight = null;
      const queued = this.queuedSeek;
      this.queuedSeek = null;
      if (queued) void this.seek(queued.tick).then(() => queued.waiters.forEach((w) => w()));
    });
    return this.seekInFlight;
  }

  setRate(ticksPerSecond: number): void {
    this.worker.postMessage({ type: 'rate', ticksPerSecond });
  }

  dispose(): void {
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(new Error('transport disposed'));
    this.pending.clear();
  }
}
```

Run: `npx vitest run src/transport`
Expected: PASS, 7 tests.

- [ ] **Step 6: Write the worker**

`web/src/worker/sim.worker.ts`:
```ts
import init, { WasmSim } from '../wasm/pkg/skein_wasm';
import type { Frame } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { loadScenario } from './load';
import { Pacer } from './pacer';
import type { FromWorker, ToWorker } from './protocol';
import { InputLog, SNAPSHOT_INTERVAL, clampTick, planSeek } from './session';

interface WorkerScope {
  postMessage(msg: FromWorker, transfer?: Transferable[]): void;
  addEventListener(type: 'message', cb: (e: MessageEvent<ToWorker>) => void): void;
  location: { href: string };
}

const scope = self as unknown as WorkerScope;
const TICK_HZ = 10;
const MAX_TICKS_PER_LOOP = 64;
const LOOP_MS = 16;

let sim: WasmSim | null = null;
let duration = 0;
const snapshots = new Map<number, Uint8Array>();
const log = new InputLog();
const pacer = new Pacer(performance.now());
let looping = false;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const post = (msg: FromWorker, transfer: Transferable[] = []) => scope.postMessage(msg, transfer);

function postFrame(s: WasmSim, stepMs: number, ticksStepped: number): void {
  const frame: Frame = {
    tick: Number(s.tick()),
    drones: s.drones(),
    vehicles: s.vehicles(),
    fleet: s.fleetPicture(),
    stats: { stepMs, ticksStepped },
  };
  // wasm-bindgen copies each array into a fresh ArrayBuffer, so transferring is safe.
  const buffers = [frame.drones.buffer, frame.vehicles.buffer, frame.fleet.buffer] as ArrayBuffer[];
  post({ type: 'frame', frame }, buffers);
}

function stepOnce(s: WasmSim): void {
  s.step();
  const t = Number(s.tick());
  if (t % SNAPSHOT_INTERVAL === 0 && !snapshots.has(t)) snapshots.set(t, s.snapshot());
}

function loop(): void {
  setTimeout(loop, LOOP_MS);
  const s = sim;
  if (!s) return;
  const n = pacer.due(performance.now(), MAX_TICKS_PER_LOOP);
  if (n === 0) return;
  const t0 = performance.now();
  let stepped = 0;
  while (stepped < n && Number(s.tick()) < duration) {
    stepOnce(s);
    stepped++;
  }
  const ms = performance.now() - t0;
  if (Number(s.tick()) >= duration) pacer.setRate(0, performance.now());
  if (stepped > 0) postFrame(s, ms / stepped, stepped);
}

async function start(msg: Extract<ToWorker, { type: 'start' }>): Promise<void> {
  try {
    await init();
    const loaded = await loadScenario(fetch, msg.scenarioUrl, scope.location.href);
    sim?.free();
    const s = new WasmSim(loaded.scenarioJson, loaded.headerJson, loaded.heights, loaded.roadsJson, msg.seed);
    sim = s;
    duration = Number(s.durationTicks());
    snapshots.clear();
    snapshots.set(0, s.snapshot());
    const heights = new Uint16Array(loaded.heights.slice().buffer);
    const session: SessionInfo = {
      scenario: loaded.scenario,
      engineVersion: WasmSim.engineVersion(),
      tickHz: TICK_HZ,
      durationTicks: duration,
      drones: s.droneCount(),
      vehicles: s.vehicleCount(),
      terrain: { header: loaded.header, heights },
      roads: loaded.roads,
    };
    pacer.setRate(0, performance.now());
    post({ type: 'started', requestId: msg.requestId, session }, [heights.buffer as ArrayBuffer]);
    postFrame(s, 0, 0);
    if (!looping) {
      looping = true;
      loop();
    }
  } catch (e) {
    post({ type: 'error', requestId: msg.requestId, message: message(e) });
  }
}

function seek(msg: Extract<ToWorker, { type: 'seek' }>): void {
  const s = sim;
  if (!s) {
    post({ type: 'error', requestId: msg.requestId, message: 'no simulation is loaded' });
    return;
  }
  try {
    const target = clampTick(msg.tick, duration);
    const base = planSeek(snapshots.keys(), target);
    s.loadSnapshot(snapshots.get(base)!);
    s.clearPendingInputs();
    for (const r of log.after(base)) s.scheduleInput(BigInt(r.tick), JSON.stringify(r.input));
    while (Number(s.tick()) < target) stepOnce(s);
    log.seeked();
    pacer.rebase(performance.now());
    postFrame(s, 0, 0);
    post({ type: 'seeked', requestId: msg.requestId });
  } catch (e) {
    post({ type: 'error', requestId: msg.requestId, message: message(e) });
  }
}

function input(msg: Extract<ToWorker, { type: 'input' }>): void {
  const s = sim;
  if (!s) return;
  try {
    const current = Number(s.tick());
    if (log.beginLiveInput(current)) {
      s.clearPendingInputs();
      for (const t of [...snapshots.keys()]) if (t > current) snapshots.delete(t);
    }
    const tick = Number(s.applyInput(JSON.stringify(msg.input)));
    log.push({ tick, input: msg.input });
  } catch (e) {
    post({ type: 'error', message: message(e) });
  }
}

function query(msg: Extract<ToWorker, { type: 'query' }>): void {
  const json = sim?.droneInfoJson(msg.id);
  post({ type: 'queryResult', requestId: msg.requestId, result: json ? JSON.parse(json) : null });
}

scope.addEventListener('message', (e) => {
  const msg = e.data;
  switch (msg.type) {
    case 'start':
      void start(msg);
      break;
    case 'seek':
      seek(msg);
      break;
    case 'rate':
      pacer.setRate(msg.ticksPerSecond, performance.now());
      break;
    case 'input':
      input(msg);
      break;
    case 'query':
      query(msg);
      break;
  }
});
```

- [ ] **Step 7: Write the store, HUD and app shell**

`web/src/state/store.ts`:
```ts
import { create } from 'zustand';
import type { Frame } from '../transport/frame';
import type { SessionInfo, SimTransport } from '../transport/types';

/** Ticks per second for 1×, 4× and 16× playback. */
export const RATES = [10, 40, 160] as const;

export interface SkeinState {
  transport: SimTransport | null;
  session: SessionInfo | null;
  error: string | null;
  prev: Frame | null;
  curr: Frame | null;
  prevAt: number;
  currAt: number;
  rate: number;
  playing: boolean;
  selectedDrone: number | null;
  receiveFrame(frame: Frame, now: number): void;
  setSession(transport: SimTransport, session: SessionInfo): void;
  setError(message: string): void;
  play(): void;
  pause(): void;
  setRate(rate: number): void;
  seek(tick: number): Promise<void>;
  select(id: number | null): void;
}

export const useStore = create<SkeinState>()((set, get) => ({
  transport: null,
  session: null,
  error: null,
  prev: null,
  curr: null,
  prevAt: 0,
  currAt: 0,
  rate: RATES[1],
  playing: false,
  selectedDrone: null,
  receiveFrame: (frame, now) => {
    const { curr, currAt } = get();
    // Start and seek frames (no ticks stepped) snap instead of sliding from the old position.
    const snap = !curr || frame.stats.ticksStepped === 0;
    set({ prev: snap ? frame : curr, prevAt: snap ? now : currAt, curr: frame, currAt: now });
  },
  setSession: (transport, session) => set({ transport, session, error: null }),
  setError: (message) => set({ error: message }),
  play: () => {
    const { transport, rate } = get();
    transport?.setRate(rate);
    set({ playing: true });
  },
  pause: () => {
    get().transport?.setRate(0);
    set({ playing: false });
  },
  setRate: (rate) => {
    const { transport, playing } = get();
    if (playing) transport?.setRate(rate);
    set({ rate });
  },
  seek: async (tick) => {
    await get().transport?.seek(tick);
  },
  select: (id) => set({ selectedDrone: id }),
}));
```

`web/src/ui/format.test.ts`:
```ts
import { expect, test } from 'vitest';
import { formatClock } from './format';

test('formats ticks as minutes and seconds', () => {
  expect(formatClock(0, 10)).toBe('00:00');
  expect(formatClock(605, 10)).toBe('01:00');
  expect(formatClock(12000, 10)).toBe('20:00');
});
```

`web/src/ui/format.ts`:
```ts
export function formatClock(tick: number, hz: number): string {
  const s = Math.floor(tick / hz);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
```

`web/src/ui/Hud.tsx`:
```tsx
import { useStore } from '../state/store';
import { FLEET_STRIDE } from '../transport/frame';
import { formatClock } from './format';

export function Hud() {
  const session = useStore((s) => s.session);
  const tick = useStore((s) => s.curr?.tick ?? 0);
  const reporting = useStore((s) => (s.curr ? s.curr.fleet.length / FLEET_STRIDE : 0));
  if (!session) return null;
  return (
    <header className="hud">
      <strong className="brand">SKEIN</strong>
      <span>{session.scenario.name}</span>
      <span className="clock" data-testid="clock">
        {formatClock(tick, session.tickHz)}
      </span>
      <span>{session.drones} drones</span>
      <span>{session.vehicles} vehicles</span>
      <span>{reporting} reporting</span>
    </header>
  );
}
```

`web/src/App.tsx`:
```tsx
import { useEffect } from 'react';
import { useStore } from './state/store';
import { WorkerTransport } from './transport/workerTransport';
import { Hud } from './ui/Hud';

export const DEFAULT_SCENARIO = '/test-ridges.json';

function startParams(): { scenario: string; seed: bigint } {
  const q = new URLSearchParams(window.location.search);
  return { scenario: q.get('scenario') ?? DEFAULT_SCENARIO, seed: BigInt(q.get('seed') ?? '1') };
}

export function App() {
  const session = useStore((s) => s.session);
  const error = useStore((s) => s.error);

  useEffect(() => {
    // React StrictMode mounts effects twice in development; results from a disposed transport
    // must not reach the store.
    let active = true;
    const transport = WorkerTransport.create();
    const offFrame = transport.onFrame((f) => useStore.getState().receiveFrame(f, performance.now()));
    const offError = transport.onError((m) => useStore.getState().setError(m));
    try {
      const { scenario, seed } = startParams();
      transport
        .start(scenario, seed)
        .then((s) => {
          if (!active) return;
          useStore.getState().setSession(transport, s);
          useStore.getState().play();
        })
        .catch((e: Error) => {
          if (active) useStore.getState().setError(e.message);
        });
    } catch (e) {
      useStore.getState().setError(e instanceof Error ? e.message : String(e));
    }
    return () => {
      active = false;
      offFrame();
      offError();
      transport.dispose();
    };
  }, []);

  if (error) {
    return (
      <div className="error" role="alert">
        Could not start the simulation: {error}
      </div>
    );
  }
  if (!session) return <div className="loading">Loading scenario…</div>;
  return (
    <div className="app">
      <Hud />
    </div>
  );
}
```

`web/src/main.tsx`:
```tsx
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { useStore } from './state/store';
import './ui/app.css';

// Read-only access for browser tests and debugging.
(window as unknown as { __skeinStore: typeof useStore }).__skeinStore = useStore;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

`web/src/ui/app.css`:
```css
:root {
  color-scheme: dark;
  --bg: #0b0f14;
  --panel: #121922;
  --text: #d7dee6;
  --muted: #8593a1;
  --line: #243140;
  font-family: Inter, system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-variant-numeric: tabular-nums;
}
* { box-sizing: border-box; }
html, body, #root { height: 100%; margin: 0; background: var(--bg); color: var(--text); }
.app { display: grid; grid-template-rows: auto 1fr auto; height: 100%; }
.hud { display: flex; gap: 20px; align-items: center; padding: 10px 16px; background: var(--panel); border-bottom: 1px solid var(--line); font-size: 13px; }
.hud .brand { letter-spacing: 0.18em; }
.hud .clock { font-family: 'IBM Plex Mono', ui-monospace, monospace; }
.scene { width: 100%; height: 100%; }
.timeline { display: flex; gap: 12px; align-items: center; padding: 10px 16px; background: var(--panel); border-top: 1px solid var(--line); font-size: 13px; }
.timeline input[type='range'] { flex: 1; }
.timeline button, .timeline select { background: var(--bg); color: var(--text); border: 1px solid var(--line); border-radius: 4px; padding: 4px 10px; font: inherit; }
.loading, .error { display: grid; place-items: center; height: 100%; padding: 24px; color: var(--muted); }
.error { color: #f0a36b; }
```

- [ ] **Step 8: Run all web checks**

Run:
```bash
cd web
npm test
npm run lint
npm run typecheck
npm run build
```
Expected: vitest PASS (17 tests), ESLint and TypeScript clean, and `vite build` writes `dist/` including a `.wasm` asset and a worker chunk.

- [ ] **Step 9: Check the worker in a real browser**

Run: `npm run dev`, open `http://localhost:5190/`. Expected: the header shows `SKEIN · Test Ridges`, a clock counting up at 4× (about 4 simulated seconds per second), `8 drones`, `4 vehicles`, and `8 reporting` within two seconds. Open `http://localhost:5190/?scenario=/nope.json`: expected an orange "Could not start the simulation: …" message.

- [ ] **Step 10: Commit**

```bash
git add web/package.json web/package-lock.json web/tsconfig.json web/vite.config.ts web/eslint.config.js web/index.html web/src
git commit -m "feat(web): run the WASM engine in a worker behind SimTransport"
```

---

### Task 15: Scene, timeline and browser smoke tests

**Files:**
- Create: `web/src/scene/coords.ts`, `web/src/scene/coords.test.ts`, `web/src/scene/terrainMaterial.ts`, `web/src/scene/Terrain.tsx`, `web/src/scene/Roads.tsx`, `web/src/scene/Drones.tsx`, `web/src/scene/Vehicles.tsx`, `web/src/scene/GroundStation.tsx`, `web/src/scene/Scene.tsx`
- Create: `web/src/ui/Timeline.tsx`
- Modify: `web/src/App.tsx`
- Create: `web/playwright.config.ts`, `web/e2e/smoke.spec.ts`

**Interfaces:**
- Consumes: `useStore`, `SessionInfo`, frame strides and `interpolateInto`/`alphaAt`.
- Produces: `coords.{enuToThree, headingToYaw, heightAt, tileCenter, downsampleFactor}`; `<Scene session />`; `<Timeline />`; Playwright smoke suite.

- [ ] **Step 1: Write the coordinate helpers with failing tests**

`web/src/scene/coords.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import type { TerrainHeader } from '../transport/types';
import { downsampleFactor, enuToThree, headingToYaw, heightAt } from './coords';

const header: TerrainHeader = {
  format: 'skein-terrain-v1', name: 't', cols: 2, rows: 2, cell_m: 10,
  height_scale_m: 0.1, height_offset_m: 100, heights: 'height.u16',
};

describe('coords', () => {
  test('maps ENU to three.js with north as −z', () => {
    expect(enuToThree(1, 2, 3)).toEqual([1, 3, -2]);
  });

  test('a yaw from headingToYaw points a −Z-facing model along the heading', () => {
    for (const h of [0, 0.7, Math.PI / 2, -2.4]) {
      const forward = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(0, headingToYaw(h), 0));
      const [x, , z] = enuToThree(Math.sin(h), Math.cos(h), 0);
      expect(forward.x).toBeCloseTo(x, 9);
      expect(forward.z).toBeCloseTo(z, 9);
    }
  });

  test('heightAt interpolates like the engine and clamps', () => {
    const heights = new Uint16Array([0, 100, 200, 300]); // 100, 110, 120, 130 m
    expect(heightAt(header, heights, 5, 5)).toBeCloseTo(115, 9);
    expect(heightAt(header, heights, -50, 0)).toBeCloseTo(100, 9);
    expect(heightAt(header, heights, 99, 99)).toBeCloseTo(130, 9);
  });

  test('downsamples large tiles for rendering', () => {
    expect(downsampleFactor(1024, 1024)).toBe(2);
    expect(downsampleFactor(128, 128)).toBe(1);
  });
});
```

Run: `npx vitest run src/scene`
Expected: FAIL (module not found).

`web/src/scene/coords.ts`:
```ts
import type { TerrainHeader } from '../transport/types';

/** Engine ENU meters → three.js: x = east, y = up, z = −north. */
export function enuToThree(e: number, n: number, u: number): [number, number, number] {
  return [e, u, -n];
}

/** three.js yaw (rotation about +Y) for a heading clockwise from north; models face −Z. */
export function headingToYaw(heading: number): number {
  return -heading;
}

/** Bilinear terrain height in meters, clamped to the tile (mirrors `Terrain::height_at`). */
export function heightAt(h: TerrainHeader, heights: Uint16Array, e: number, n: number): number {
  const w = (h.cols - 1) * h.cell_m;
  const d = (h.rows - 1) * h.cell_m;
  const fx = Math.min(Math.max(e, 0), w) / h.cell_m;
  const fy = Math.min(Math.max(n, 0), d) / h.cell_m;
  const c0 = Math.min(Math.floor(fx), h.cols - 2);
  const r0 = Math.min(Math.floor(fy), h.rows - 2);
  const tx = fx - c0;
  const ty = fy - r0;
  const s = (c: number, r: number) => h.height_offset_m + heights[r * h.cols + c] * h.height_scale_m;
  const south = s(c0, r0) + (s(c0 + 1, r0) - s(c0, r0)) * tx;
  const north = s(c0, r0 + 1) + (s(c0 + 1, r0 + 1) - s(c0, r0 + 1)) * tx;
  return south + (north - south) * ty;
}

export function tileCenter(h: TerrainHeader, heights: Uint16Array): [number, number, number] {
  const e = ((h.cols - 1) * h.cell_m) / 2;
  const n = ((h.rows - 1) * h.cell_m) / 2;
  return enuToThree(e, n, heightAt(h, heights, e, n));
}

/** Sample stride that keeps the rendered terrain at or under `maxPerSide` vertices per side. */
export function downsampleFactor(cols: number, rows: number, maxPerSide = 512): number {
  return Math.max(1, Math.ceil(Math.max(cols, rows) / maxPerSide));
}
```

Run: `npx vitest run src/scene`
Expected: PASS, 4 tests.

- [ ] **Step 2: Write the terrain, roads and entities**

`web/src/scene/terrainMaterial.ts`:
```ts
import * as THREE from 'three';

/** Dark tactical terrain: hillshade from the surface normal plus contour lines every `interval` meters. */
export function terrainMaterial(interval = 50): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLight: { value: new THREE.Vector3(-0.5, 0.8, 0.35).normalize() },
      uInterval: { value: interval },
      uBase: { value: new THREE.Color('#1b232c') },
      uLit: { value: new THREE.Color('#56616c') },
      uContour: { value: new THREE.Color('#8a98a6') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying float vHeight;
      void main() {
        vNormal = normal;
        vHeight = position.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      uniform float uInterval;
      uniform vec3 uBase;
      uniform vec3 uLit;
      uniform vec3 uContour;
      varying vec3 vNormal;
      varying float vHeight;
      void main() {
        float shade = clamp(dot(normalize(vNormal), uLight), 0.0, 1.0);
        vec3 color = mix(uBase, uLit, shade);
        float f = vHeight / uInterval;
        float line = 1.0 - smoothstep(0.0, 1.5 * fwidth(f), abs(fract(f - 0.5) - 0.5));
        gl_FragColor = vec4(mix(color, uContour, line * 0.35), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
```

`web/src/scene/Terrain.tsx`:
```tsx
import { useMemo } from 'react';
import * as THREE from 'three';
import type { SessionInfo } from '../transport/types';
import { downsampleFactor } from './coords';
import { terrainMaterial } from './terrainMaterial';

export function buildTerrainGeometry(session: SessionInfo): THREE.BufferGeometry {
  const { header, heights } = session.terrain;
  const step = downsampleFactor(header.cols, header.rows);
  const cols = Math.floor((header.cols - 1) / step) + 1;
  const rows = Math.floor((header.rows - 1) / step) + 1;
  const positions = new Float32Array(cols * rows * 3);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const sc = Math.min(c * step, header.cols - 1);
      const sr = Math.min(r * step, header.rows - 1);
      const i = (r * cols + c) * 3;
      positions[i] = sc * header.cell_m;
      positions[i + 1] = header.height_offset_m + heights[sr * header.cols + sc] * header.height_scale_m;
      positions[i + 2] = -sr * header.cell_m;
    }
  }
  const index = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let k = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      // Counter-clockwise seen from above, so faces point up (+Y).
      index.set([a, b, d, b, e, d], k);
      k += 6;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export function Terrain({ session }: { session: SessionInfo }) {
  const geometry = useMemo(() => buildTerrainGeometry(session), [session]);
  const material = useMemo(() => terrainMaterial(), []);
  return <mesh geometry={geometry} material={material} />;
}
```

`web/src/scene/Roads.tsx`:
```tsx
import { useMemo } from 'react';
import * as THREE from 'three';
import type { SessionInfo } from '../transport/types';
import { heightAt } from './coords';

const LIFT_M = 3;

export function Roads({ session }: { session: SessionInfo }) {
  const geometry = useMemo(() => {
    const { header, heights } = session.terrain;
    const pts: number[] = [];
    for (const edge of session.roads.edges) {
      for (let i = 0; i + 1 < edge.points.length; i++) {
        const [e0, n0] = edge.points[i];
        const [e1, n1] = edge.points[i + 1];
        pts.push(e0, heightAt(header, heights, e0, n0) + LIFT_M, -n0);
        pts.push(e1, heightAt(header, heights, e1, n1) + LIFT_M, -n1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [session]);
  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial color="#b9a878" transparent opacity={0.55} />
    </lineSegments>
  );
}
```

`web/src/scene/Drones.tsx`:
```tsx
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import { DRONE_STRIDE, HEADING_OFFSET, alphaAt, interpolateInto } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { headingToYaw } from './coords';

export function Drones({ session }: { session: SessionInfo }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const count = session.drones;
  const geometry = useMemo(() => {
    const g = new THREE.ConeGeometry(12, 36, 12);
    g.rotateX(-Math.PI / 2); // tip toward −Z
    return g;
  }, []);
  // Preallocated so the frame loop never allocates.
  const scratch = useMemo(() => ({ buf: new Float32Array(count * DRONE_STRIDE), obj: new THREE.Object3D() }), [count]);

  useFrame(() => {
    const m = mesh.current;
    const { prev, curr, prevAt, currAt } = useStore.getState();
    if (!m || !prev || !curr) return;
    interpolateInto(scratch.buf, prev.drones, curr.drones, DRONE_STRIDE, HEADING_OFFSET, alphaAt(performance.now(), prevAt, currAt));
    const n = Math.min(count, Math.floor(curr.drones.length / DRONE_STRIDE));
    for (let i = 0; i < n; i++) {
      const o = i * DRONE_STRIDE;
      scratch.obj.position.set(scratch.buf[o], scratch.buf[o + 2], -scratch.buf[o + 1]);
      scratch.obj.rotation.set(0, headingToYaw(scratch.buf[o + 3]), 0);
      scratch.obj.updateMatrix();
      m.setMatrixAt(i, scratch.obj.matrix);
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, count]} frustumCulled={false}>
      <meshBasicMaterial color="#4da3ff" />
    </instancedMesh>
  );
}
```

`web/src/scene/Vehicles.tsx`:
```tsx
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import { HEADING_OFFSET, VEHICLE_STRIDE, alphaAt, interpolateInto } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { headingToYaw } from './coords';

const LIFT_M = 5;

export function Vehicles({ session }: { session: SessionInfo }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const count = session.vehicles;
  const geometry = useMemo(() => new THREE.BoxGeometry(14, 8, 26), []);
  const scratch = useMemo(() => ({ buf: new Float32Array(count * VEHICLE_STRIDE), obj: new THREE.Object3D() }), [count]);

  useFrame(() => {
    const m = mesh.current;
    const { prev, curr, prevAt, currAt } = useStore.getState();
    if (!m || !prev || !curr) return;
    interpolateInto(scratch.buf, prev.vehicles, curr.vehicles, VEHICLE_STRIDE, HEADING_OFFSET, alphaAt(performance.now(), prevAt, currAt));
    const n = Math.min(count, Math.floor(curr.vehicles.length / VEHICLE_STRIDE));
    for (let i = 0; i < n; i++) {
      const o = i * VEHICLE_STRIDE;
      scratch.obj.position.set(scratch.buf[o], scratch.buf[o + 2] + LIFT_M, -scratch.buf[o + 1]);
      scratch.obj.rotation.set(0, headingToYaw(scratch.buf[o + 3]), 0);
      scratch.obj.updateMatrix();
      m.setMatrixAt(i, scratch.obj.matrix);
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, count]} frustumCulled={false}>
      <meshBasicMaterial color="#e8c547" />
    </instancedMesh>
  );
}
```

`web/src/scene/GroundStation.tsx`:
```tsx
import type { SessionInfo } from '../transport/types';
import { heightAt } from './coords';

export function GroundStation({ session }: { session: SessionInfo }) {
  const { e, n } = session.scenario.ground_station;
  const { header, heights } = session.terrain;
  const u = heightAt(header, heights, e, n);
  return (
    <mesh position={[e, u + 20, -n]}>
      <cylinderGeometry args={[18, 18, 40, 16]} />
      <meshBasicMaterial color="#9ad1ff" />
    </mesh>
  );
}
```

`web/src/scene/Scene.tsx`:
```tsx
import { OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import type { SessionInfo } from '../transport/types';
import { tileCenter } from './coords';
import { Drones } from './Drones';
import { GroundStation } from './GroundStation';
import { Roads } from './Roads';
import { Terrain } from './Terrain';
import { Vehicles } from './Vehicles';

export function Scene({ session }: { session: SessionInfo }) {
  const { header, heights } = session.terrain;
  const center = tileCenter(header, heights);
  const size = Math.max(header.cols - 1, header.rows - 1) * header.cell_m;
  return (
    <Canvas
      className="scene"
      camera={{ position: [center[0] - size * 0.3, center[1] + size * 0.6, center[2] + size * 0.75], fov: 45, near: 5, far: size * 10 }}
      dpr={[1, 2]}
    >
      <color attach="background" args={['#0b0f14']} />
      <Terrain session={session} />
      <Roads session={session} />
      <GroundStation session={session} />
      <Vehicles session={session} />
      <Drones session={session} />
      <OrbitControls target={center} maxPolarAngle={Math.PI * 0.48} makeDefault />
    </Canvas>
  );
}
```

`web/src/ui/Timeline.tsx`:
```tsx
import { RATES, useStore } from '../state/store';
import { formatClock } from './format';

export function Timeline() {
  const session = useStore((s) => s.session);
  const tick = useStore((s) => s.curr?.tick ?? 0);
  const playing = useStore((s) => s.playing);
  const rate = useStore((s) => s.rate);
  if (!session) return null;
  const { play, pause, setRate, seek } = useStore.getState();
  return (
    <footer className="timeline">
      <button type="button" onClick={() => (playing ? pause() : play())} aria-label={playing ? 'Pause' : 'Play'}>
        {playing ? 'Pause' : 'Play'}
      </button>
      <input
        type="range"
        min={0}
        max={session.durationTicks}
        value={tick}
        aria-label="Simulation time"
        onChange={(e) => void seek(Number(e.target.value))}
      />
      <span className="clock">
        {formatClock(tick, session.tickHz)} / {formatClock(session.durationTicks, session.tickHz)}
      </span>
      <select aria-label="Playback speed" value={rate} onChange={(e) => setRate(Number(e.target.value))}>
        {RATES.map((r) => (
          <option key={r} value={r}>
            {r / session.tickHz}×
          </option>
        ))}
      </select>
    </footer>
  );
}
```

In `web/src/App.tsx`, add the imports `import { Scene } from './scene/Scene';` and `import { Timeline } from './ui/Timeline';`, and replace the final `return` with:
```tsx
  return (
    <div className="app">
      <Hud />
      <Scene session={session} />
      <Timeline />
    </div>
  );
```

- [ ] **Step 3: Write the browser smoke tests**

`web/playwright.config.ts`:
```ts
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  // Performance runs are opt-in: PERF=1 npx playwright test --grep @perf --headed
  grepInvert: process.env.PERF ? undefined : /@perf/,
  use: { baseURL: 'http://localhost:5190' },
  webServer: { command: 'npm run preview', url: 'http://localhost:5190', reuseExistingServer: !process.env.CI, timeout: 60_000 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
```

`web/e2e/smoke.spec.ts`:
```ts
import { expect, test } from '@playwright/test';

interface TestStore {
  getState(): {
    curr: { tick: number } | null;
    session: { durationTicks: number } | null;
    seek(tick: number): Promise<void>;
    pause(): void;
  };
}

declare global {
  interface Window {
    __skeinStore: TestStore;
  }
}

test('loads the test world, renders and simulates without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?scenario=/test-ridges.json&seed=1');
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) > 20);
  await expect(page.getByTestId('clock')).not.toHaveText('00:00');
  expect(errors).toEqual([]);
});

test('seeking lands exactly on the requested tick and past the end clamps', async ({ page }) => {
  await page.goto('/?scenario=/test-ridges.json&seed=1');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const ticks = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(1234);
    const a = window.__skeinStore.getState().curr?.tick;
    await s.seek(10);
    const b = window.__skeinStore.getState().curr?.tick;
    await s.seek(10_000_000);
    const c = window.__skeinStore.getState().curr?.tick;
    return [a, b, c, s.session?.durationTicks];
  });
  expect(ticks).toEqual([1234, 10, 6000, 6000]);
});

test('rapid seeks settle on the last target', async ({ page }) => {
  await page.goto('/?scenario=/test-ridges.json&seed=1');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const tick = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await Promise.all([s.seek(500), s.seek(3000), s.seek(1500), s.seek(4200)]);
    return window.__skeinStore.getState().curr?.tick;
  });
  expect(tick).toBe(4200);
});

test('shows a readable error for a missing scenario', async ({ page }) => {
  await page.goto('/?scenario=/does-not-exist.json');
  await expect(page.getByRole('alert')).toContainText('Could not start the simulation');
});
```

- [ ] **Step 4: Run all web checks and the smoke tests**

Run:
```bash
cd web
npm test && npm run lint && npm run typecheck && npm run build
npx playwright install chromium
npm run smoke
```
Expected: vitest PASS (21 tests); lint and typecheck clean; build succeeds; Playwright PASS, 4 tests.

- [ ] **Step 5: Look at it**

Run `npm run dev` and open `http://localhost:5190/`. Take a screenshot with the browser tools and inspect it. Expected: dark hillshaded ridges with faint contour lines, pale road lines, a light-blue ground station, eight blue cones moving smoothly with no visible stepping at 4×, four yellow boxes on the roads. Drag the timeline: the scene snaps to the new time without sliding. Record anything that looks wrong in the Task 16 release note under "Rough edges".

- [ ] **Step 6: Commit**

```bash
git add web/src web/playwright.config.ts web/e2e
git commit -m "feat(web): render terrain, roads, drones and vehicles with a seekable timeline"
```

---

### Task 16: Valley Watch on real terrain, performance baseline and release note

Requires the tile chosen in Task 5 (`scenarios/tiles/<id>/`). If it is not chosen yet, stop and ask the owner.

**Files:**
- Create: `scenarios/valley-watch-m0.json`, `scenarios/inputs/valley-watch-m0-parity.json`
- Modify: `tools/parity/cases.txt`, `web/src/App.tsx` (default scenario)
- Create: `web/e2e/perf.spec.ts`, `docs/releases/m0.md`
- Modify: `docs/roadmap.md`

**Interfaces:**
- Consumes: the CLI (`run`, `bench`, `bench-los`), the parity script, the web app.

- [ ] **Step 1: Write the scenario**

Read `scenarios/tiles/<id>/tile.json`. The tile spans `(cols − 1) × cell_m` = 10,230 m on each side; its center is (5115, 5115). Create `scenarios/valley-watch-m0.json`, with `<id>` and the tile's `name` substituted:
```json
{
  "format": "skein-scenario-v1",
  "name": "Valley Watch (M0) — <tile name>",
  "terrain": "tiles/<id>/tile.json",
  "roads": "tiles/<id>/roads.json",
  "duration_s": 1200.0,
  "ground_station": { "e": 5115.0, "n": 5115.0 },
  "fleet": { "count": 50, "launch_center": { "e": 5115.0, "n": 5115.0 }, "launch_radius": 300.0 },
  "vehicles": { "count": 12 },
  "patrol": { "center": { "e": 5115.0, "n": 5115.0 }, "radius": 4500.0 }
}
```

`scenarios/inputs/valley-watch-m0-parity.json`:
```json
[
  { "tick": 300, "input": { "SetPatrolArea": { "center": { "e": 3000.0, "n": 7000.0 }, "radius": 2000.0 } } },
  { "tick": 900, "input": { "SetPatrolArea": { "center": { "e": 5115.0, "n": 5115.0 }, "radius": 4500.0 } } }
]
```

Append to `tools/parity/cases.txt`:
```text
valley-watch-m0 scenarios/valley-watch-m0.json 1 1200 scenarios/inputs/valley-watch-m0-parity.json
```

Run:
```bash
cargo build --release -p skein-cli
./target/release/skein run --scenario scenarios/valley-watch-m0.json --seed 1 --out target/valley-watch-m0-run.json && cat target/valley-watch-m0-run.json
bash tools/parity/parity.sh
```
Expected: a summary with `"drones": 50`, `"vehicles": 12`; both parity cases print `parity ok`. Note `clearance_interventions`; a non-zero value on real terrain is reported in the release note (it means slopes steeper than the M0 climb model handles) and is not hidden.

- [ ] **Step 2: Make it the default scenario**

In `web/src/App.tsx`, change:
```tsx
export const DEFAULT_SCENARIO = '/valley-watch-m0.json';
```
Run `cd web && npm run build && npm run smoke`. Expected: PASS (the smoke tests pass `?scenario=/test-ridges.json` explicitly).

- [ ] **Step 3: Add the performance probe**

`web/e2e/perf.spec.ts`:
```ts
import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

interface PerfStore {
  getState(): {
    curr: { tick: number; stats: { stepMs: number; ticksStepped: number } } | null;
    session: { durationTicks: number } | null;
    setRate(r: number): void;
    play(): void;
    pause(): void;
    seek(t: number): Promise<void>;
  };
}

test('@perf M0 baseline on Valley Watch', async ({ page }) => {
  const t0 = Date.now();
  await page.goto('/?scenario=/valley-watch-m0.json&seed=1');
  await page.waitForFunction(() => (window as unknown as { __skeinStore: PerfStore }).__skeinStore.getState().curr !== null);
  const timeToFirstFrameMs = Date.now() - t0;

  const result = await page.evaluate(async () => {
    const store = (window as unknown as { __skeinStore: PerfStore }).__skeinStore;
    const s = store.getState();
    s.setRate(160);
    s.play();
    const deltas: number[] = [];
    const stepMs: number[] = [];
    let last = performance.now();
    let lastTick = -1;
    const end = last + 10_000;
    await new Promise<void>((resolve) => {
      const frame = (now: number) => {
        deltas.push(now - last);
        last = now;
        const c = store.getState().curr;
        if (c && c.tick !== lastTick && c.stats.ticksStepped > 0) {
          stepMs.push(c.stats.stepMs);
          lastTick = c.tick;
        }
        if (now < end) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
    s.pause();
    const sorted = [...deltas].sort((a, b) => a - b);
    const p95FrameMs = sorted[Math.floor(sorted.length * 0.95)];
    const meanStepMs = stepMs.reduce((a, b) => a + b, 0) / Math.max(1, stepMs.length);
    const duration = s.session!.durationTicks;
    const seeks: number[] = [];
    for (const target of [Math.floor(duration * 0.37), Math.floor(duration * 0.91), 55, duration]) {
      const a = performance.now();
      await s.seek(target);
      seeks.push(performance.now() - a);
    }
    return { p95FrameMs, meanStepMs, maxSeekMs: Math.max(...seeks), frames: deltas.length };
  });

  const out = { timeToFirstFrameMs, ...result, measuredAt: new Date().toISOString() };
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/perf-m0.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out));
  expect(result.frames).toBeGreaterThan(0);
});
```

- [ ] **Step 4: Measure**

Run each and keep the outputs:
```bash
./target/release/skein bench --scenario scenarios/valley-watch-m0.json --ticks 2000
./target/release/skein bench --scenario scenarios/valley-watch-m0.json --ticks 1000 --drones 200
./target/release/skein bench --scenario scenarios/valley-watch-m0.json --ticks 500 --drones 500
./target/release/skein bench-los --scenario scenarios/valley-watch-m0.json --drones 50 --range 5000 --rounds 5
./target/release/skein bench-los --scenario scenarios/valley-watch-m0.json --drones 200 --range 5000 --rounds 3
./target/release/skein bench-los --scenario scenarios/valley-watch-m0.json --drones 500 --range 5000 --rounds 1
cd web && npm run wasm && npm run build && gzip -c dist/assets/*.wasm | wc -c && cd ..
ls -l scenarios/tiles/<id>/height.u16
cd web && PERF=1 npx playwright test --grep @perf --headed && cat test-results/perf-m0.json
```
The browser measurement must run headed on the owner's machine (headless Chromium renders in software and would understate performance).

- [ ] **Step 5: Write the release note from the measurements**

Create `docs/releases/m0.md`. Every number comes from the Step 1 and Step 4 outputs, copied exactly; do not round up or estimate. Structure:
```markdown
# M0 Foundations — release note

Internal milestone. Engine source: <commit sha>. Measured on <machine> on <date>.

## What works
- 50 drones patrol and 12 vehicles drive TIGER roads over <tile name> (USGS 3DEP, 10 m), run by the
  Rust engine in a browser worker.
- Native and WASM runs produce identical per-tick digests (`bash tools/parity/parity.sh`: test-ridges
  3,000 ticks, valley-watch-m0 1,200 ticks, both with operator inputs and a snapshot-resume check).
- Seek restores the nearest snapshot and re-simulates; the smoke suite checks exact landing and clamping.

## Budgets (spec §8.2)
| Budget | Target | Measured | Source |
|---|---|---|---|
| Engine tick, Valley Watch, WASM | ≤ 3 ms | <meanStepMs> ms | perf-m0.json |
| Engine tick, Valley Watch, native | — | <mean_tick_us> µs | skein bench |
| Render frame p95 | ≤ 16.7 ms | <p95FrameMs> ms | perf-m0.json |
| Time to first frame | ≤ 3 s | <timeToFirstFrameMs> ms | perf-m0.json |
| WASM size, gzipped | ≤ 1.5 MB | <bytes> | gzip | wc -c |
| Terrain tile | ≤ 5 MB | <bytes> | ls -l |
| Seek (worst of four) | ≤ 500 ms | <maxSeekMs> ms | perf-m0.json |

## Scale probe (reported, not gated)
| Drones | Native mean tick | Source |
|---|---|---|
| 50 | … | skein bench |
| 200 | … | skein bench --drones 200 |
| 500 | … | skein bench --drones 500 |

## Radio line-of-sight cost for M2 (5 km range)
| Drones | Pairs in range | Mean round | Per pair | Source |
|---|---|---|---|---|
| 50 | … | … ms | … µs | skein bench-los |
| 200 | … | … ms | … µs | skein bench-los |
| 500 | … | … ms | … µs | skein bench-los |

## Honest limits
- Drones patrol random waypoints; there is no sensing, tracking or custody yet (M1).
- Communication is ideal: every message arrives next tick (M2 adds terrain and jamming).
- Clearance guard interventions on real terrain: <clearance_interventions from Step 1>.

## Rough edges
<Anything observed in Task 15 Step 5 and while measuring.>
```
Any budget that misses its target is marked **missed** in the Measured column, followed by one sentence on the likely cause. Do not change a target to make it pass.

- [ ] **Step 6: Update the roadmap and commit**

In `docs/roadmap.md`, change the status line to `**M0 Foundations — complete** · … · [M0 release note](releases/m0.md)`, set M0's Status cell to `Complete`, and set M1's to `Next — spec to write`.

```bash
git add scenarios/valley-watch-m0.json scenarios/inputs/valley-watch-m0-parity.json tools/parity/cases.txt web/src/App.tsx web/e2e/perf.spec.ts docs/releases/m0.md docs/roadmap.md
git commit -m "feat: run Valley Watch on real terrain and record the M0 performance baseline"
```

---

### Task 17: Continuous integration

Creating a GitHub repository and pushing to it are externally visible. **Ask the owner** before Step 3.

**Files:**
- Create: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: every command above.
- Produces: one workflow with three jobs (`rust`, `parity`, `web`) that must all pass on pull requests and on `main`.

- [ ] **Step 1: Write the workflow**

`.github/workflows/ci.yml`:
```yaml
name: ci
on:
  push:
    branches: [main]
  pull_request:

jobs:
  rust:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: rustup toolchain install
      - uses: Swatinem/rust-cache@v2
      - run: cargo fmt --all --check
      - run: cargo clippy --workspace --all-targets -- -D warnings
      - run: cargo test --workspace
      - name: Information boundary
        run: python3 tools/check_boundary.py

  parity:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: rustup toolchain install
      - uses: Swatinem/rust-cache@v2
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - uses: taiki-e/install-action@v2
        with:
          tool: wasm-pack
      - name: Native vs WASM digests
        run: bash tools/parity/parity.sh

  web:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: web
    steps:
      - uses: actions/checkout@v4
      - run: rustup toolchain install
      - uses: Swatinem/rust-cache@v2
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
          cache-dependency-path: web/package-lock.json
      - uses: taiki-e/install-action@v2
        with:
          tool: wasm-pack
      - run: npm ci
      - run: npm run wasm
      - run: npm run lint
      - run: npm run typecheck
      - run: npm test
      - run: npm run build
      - run: npx playwright install --with-deps chromium
      - run: npm run smoke
```

- [ ] **Step 2: Run the same checks locally**

Run:
```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && python tools/check_boundary.py
bash tools/parity/parity.sh
cd web && npm ci && npm run wasm && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke
```
Expected: every command passes. Commit:
```bash
git add .github/workflows/ci.yml
git commit -m "ci: run Rust checks, native/WASM parity and web tests"
```

- [ ] **Step 3: Owner decision — create the repository and push**

Ask the owner whether to create a **private** GitHub repository `skein` under their account and push `main`. Only on a yes:
```bash
gh repo create skein --private --source . --remote origin --push
gh run watch --exit-status
```
Expected: the `ci` run completes with `rust`, `parity` and `web` all green. If a job fails only in CI (for example a Linux-specific parity divergence), treat it as a real determinism bug: reproduce with `bash tools/parity/parity.sh` on Linux (WSL or the CI logs' first divergent tick) and fix the cause.

- [ ] **Step 4: Close M0**

Confirm every M0 exit criterion from spec §13 against evidence:
- Parity passes in CI: the green `parity` job.
- 50 drones and 12 vehicles over real terrain: Task 16 Step 1 summary and Task 15 Step 5 observation.
- Seek restores and re-simulates correctly: Task 11 tests and the Playwright seek tests.
- Performance baseline recorded: `docs/releases/m0.md`.

Report the result to the owner with the release note link. The next step is the M1 spec.
