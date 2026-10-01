# `churn-m1.json`: provenance

`churn-m1.json` is the M1 behaviour's custody churn on Valley Watch, seeds 1–20. Custodians still
hover; keep-station (OD17a) came later, in e0ab314. It is the output of:

```bash
skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80
```

It was **measured at 62d1693 plus the rename fix (Task 1b, 4125161)**. The original 6916eed
counting split a track's history at the operator picture's renames.

## How it was built

- `git archive 62d1693`, built in a scratch copy:
  - `crates/skein-engine/src/evaluator.rs` replaced by 4125161's. At 62d1693 the file was
    identical to its parent, cf3963d's.
  - `Sim::display_events` patched to apply each tick's renames before its transfers: 4125161's
    hunk, line for line.
- **Control.** The unpatched archive reproduced the previous `churn-m1.json` byte for byte.

## What changed

| Valley Watch, seeds 1–20 | Before the fix | After the fix |
|---|---|---|
| Transfers | 3,921 | 3,921 |
| Rapid | 2,397 | 2,370 |
| Sub-second | 292 | 298 |
| Same tick | 176 | 176 |
| Flips | 267 | 268 |
| Chains | 44 | 44 |

- The custody mean is unchanged: `tools/metrics/same-custody.mjs` reads 0.828374652777778
  against the previous file.
- Transfers and the per held vehicle-minute rate cannot change: every custody event with a
  displaced holder is a transfer, whatever its key.
- `keep-station.json`'s `before` block is summed from this file.
