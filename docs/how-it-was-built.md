# How Skein was built

I built Skein as a solo systems architect using an AI-native engineering workflow: I designed the
architecture, crate boundaries, determinism rules, scenarios, verification invariants, and review
gates, and directed coding agents to implement, test, and adversarially review each bounded slice.
This note describes the method, because the verification architecture is the part I reuse.

The short version: an agent that writes code will also tell you the code is correct. Most of the
work was building a process in which no agent grades its own work, and in which "correct" means
something a machine can check.

## The numbers

- 764 commits and 14 pull requests in the first 25 days (24 September to 18 October 2026), from an
  empty repository to the M2b release.
- About 33,000 lines of Rust and 30,000 lines of TypeScript, with about 51,000 lines of tests
  beside them.
- 830 Rust tests, 1,480 web unit tests and 96 browser tests, plus seven multi-seed behaviour gates,
  all in CI on every pull request.
- 44 numbered decisions that were mine to make, recorded in the
  [decision log](history/roadmap-through-m2b.md#owner-decisions).

## The loop

Each milestone ran the same loop.

1. **A spec.** What the milestone must show, what it must measure, and what it will not do.
2. **A plan.** The spec cut into tasks, each small enough to review, each ending in something
   testable.
3. **One fresh agent per task.** The implementer gets the task and the constraints, never the
   whole conversation. It writes the tests first, then the code, and reports what it ran.
4. **A different fresh agent reviews it.** The reviewer gets the task and the diff. It is told not
   to trust the implementer's report. For each rule the task claims to enforce, it breaks the code
   on purpose and checks that a test fails. A claim whose mutant survives is a finding.
5. **Fixes, and a second look** at what was fixed.
6. **CI decides.** A pull request merges when every job is green.

## Checks that do not depend on anyone's opinion

Reviews by agents are useful and fallible. These checks are neither, and they caught things the
reviews missed.

- **The dependency graph is the information boundary.** A drone's decision code lives in a crate
  that cannot import the simulation's truth. A script in CI walks the dependency graph and fails
  the build if that changes. A whole class of bug, the drone that cheats, cannot compile.
- **Native and browser builds must agree on every tick.** The engine is deterministic by rule:
  five arithmetic operations, one maths library, no hash maps, no clocks. CI runs every scenario
  natively and in WebAssembly and compares the state digest tick by tick, then resumes from a
  snapshot mid-run and compares again. Comparing only the final digest once let a real mutation
  through, so the check became per-tick.
- **Behaviour is gated over many seeds.** One good run proves little. Custody is gated on the mean
  of 20 seeds, the ridge crossing on 100, and each radio scenario has a 20-seed gate of its own.
- **The screen is measured.** A suite renders 150 reference scenes and counts overlapping labels,
  labels under chrome, hidden alerts and symbols too small to read. An accessibility checker runs
  on the live app.

## Reviewers with one job each

Four review roles are defined in [`.claude/agents`](../.claude/agents). Each starts fresh, reports
only, and never edits the repository.

- **The autonomy reviewer** hunts for information leaks, broken determinism and wrong estimation
  maths, and must show a failing test or command for what it finds.
- **The cold visitor** plays a hiring manager who has only a URL. It drives the app in a browser,
  cannot see the code, and reports what it understood in five seconds and in three minutes.
- **The design reviewer** scores screenshots against a written list of traits of a professional
  console.
- **The readability auditor** checks nine written readability rules against captured scenes.

## A second opinion from a different model

Agents from one model family share blind spots. Three practices used a model from another vendor.

- **Cross-model review** of the determinism core and the estimation maths. On the radio engine it
  found that the custody-churn metric ignored track renames.
- **A clean-room evaluator.** The engine reports metrics about itself, so I had a different model
  write an independent evaluator from quoted spec text alone. It never saw the engine's code. It
  reads an export of a run and computes the same metrics its own way. Where the two disagreed, the
  spec was ambiguous, and four metric definitions were rewritten as a result.
- **A module built in a separate lane.** The interference model in M2b was written with a
  different AI system and came in through review like any outside contribution. The review found
  a gate that passed without testing anything when the jammer was off, and a new alarm that
  doubled one scenario's alert count. Both were fixed before the merge.

## Engineering ownership

I architected Skein's invariants and verification spine and directed coding agents as the
implementation engine rather than hand-typing boilerplate. Specifically, I owned:

- **Architecture & boundaries:** the five-crate workspace split, the compile-time information
  boundary (`skein-autonomy` cannot import `skein-engine`), the cross-ISA determinism ruleset
  (`clippy.toml` + `libm` + counter-based RNG), and the zero-copy WASM/Worker transport contract.
- **Scenarios, physics scope & budgets:** what Skein models and excludes, the performance and
  readability thresholds, and the multi-seed statistical gates.
- **Design & trade-off rulings:** all 44 architectural decisions in the decision log—including
  keep-station vs. handover policy, custody rules, alert-rate policy, and shipping the negative
  result when the centralized baseline initially outperformed the auction.
- **Verification & merge authority:** designing the independent cleanroom evaluator, cross-model
  mutation review protocol, and release gates that every change must clear before merging.

## What went wrong

- **The process grew heavier than the product.** Plans reached 17,000 lines because they carried
  the code they asked for. A plan should say what and why; the code belongs in the code.
- **Tests pinned to exact moments broke whenever behaviour improved.** Many browser tests named a
  tick on a seed where a scene happened to occur. Each engine change moved those moments and cost
  a round of re-pinning. A test should find the moment by its premise.
- **Timing assumptions failed on CI.** Tests that passed on a desktop failed on runners that draw
  in software. It took four rounds on one pull request to replace every wait on the clock with a
  wait on a condition.
- **I became the bottleneck.** Every open question waited for me, and two finished pull requests
  sat unmerged for a month. The fix was to hand the agents the routine decisions and keep only the
  ones that are irreversible or public.
- **First-time visitors were still lost.** Three rounds of cold visits each missed part of what
  the screen was saying in the first five seconds. Tuning labels did not fix it. A welcome card and
  a guided tour did: on the fourth visit the visitor could say what Skein is and who it is for
  before touching anything. That visit still listed eighteen points of confusion. The largest,
  captions that changed faster than they could be read, was fixed before release, and the rest are
  in the roadmap. The tour should have come first.
- **The measurement built to support the premise did not support it.** By v0.3 the lead agent held
  the routine decisions. It ran the team against a central controller, with the question put so
  that it could come out either way. The controller held slightly more vehicles in every setting.
  Two adversarial reviews reproduced the numbers to the last digit and still overturned what was
  said about them: a baseline check too small to see anything, a sentence in the design that
  misnamed the measure, and a comparison arm whose rule made the auction look a point better than
  it was. The result is published as measured, with the superseded readings beside it
  ([release note](releases/v0.3-why-decentralized.md)). A comparison arm needs as much review as
  the thing it is compared with.

## What I would keep

Make correctness checkable before writing the code. Give every agent a narrow job and a fresh
context. Never let the author of a change be its only judge. Record decisions where the next
session can find them. Ship something a stranger can open early, and let their confusion set the
priorities.
