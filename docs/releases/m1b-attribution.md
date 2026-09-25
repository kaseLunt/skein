# Attribution: Valley Watch (M1) identity changes and swaps vs the plan's prototype

This is the execution-time measurement behind the [M1b release note](m1b.md)'s comparison with the
M1b plan's prototype. The variants below are reproduced by the listed code edits; R1, R2 and R3 are
the three behaviour changes made during execution: a track born from a report under a fresh local
identity stays private (R1), a drone releases a custody slot its track outgrew with
`Reason::SlotRetired` (R2), and stored claims follow track renames after ingest (R3).

Date: 2026-09-25. Code: branch `m1b-search-and-custody`, HEAD `f7f4e51` (confirmed unchanged at the end
of the run). Scenario: `scenarios/valley-watch.json` (50 drones, 12 vehicles, 12,000 ticks). Metric rule:
the evaluator's selected `CUSTODY_RULE` (`MaxAge 5 s`), which also governs breaks, identity changes and swaps.

## Bottom line

- **The seed-1 rise (111 → 139 identity changes, 90 → 116 swaps) is seed noise.** None of the three
  rulings has an effect on 10-seed mean identity changes or swaps that exceeds its standard error.
  Across seeds 1–20, HEAD and the plan's behaviour differ by +0.9 ± 4.1 identity changes and
  −1.1 ± 3.6 swaps.
- **No ruling drives it.** Disabling a single ruling changes seed-1 identity changes by anywhere from +1 to +38, and it changes
  the 10-seed means by only −2.2 to +2.7. The single-ruling effects are not additive either: the three
  single deltas sum to +1.5, yet removing all three gives −7.0 at 10 seeds and +0.9 at 20 seeds.
  That pattern marks chaotic seed-level sensitivity, not a mechanism.
- **The one real effect is on message load, and it comes from R2.** Retiring the outgrown slot saves
  about 25–30 bytes per drone-second (about 6 %), with t ≈ 5–6. Without R2, the ex-slot-1 holder keeps its
  claim and a second custodian keeps reporting a track outside the priority-2 area.
- **A grace period before retiring would not help.** Slot retirement is rare, at about 5 events per
  run against about 130 identity changes. Seed 1 has 8 retirements, and none is followed within 10 s (or
  60 s) by a slot-1 win on the same track or the same true vehicle. Over seeds 1–10, 2 of 51
  retirements re-open within 10 s. The candidate mitigation F (5-round grace) removes the boundary-flicker
  retirements (5 → 0) but moves no headline metric beyond noise.

## Verification of the setup

- **A matches the committed metrics.** A's seed-1 final digest is `99522e724844…`, identical to
  `docs/metrics/valley-watch.json`, with 139 identity changes, 116 swaps and 262 transfers.
- **A matches the committed 20-seed custody.** A's mean over seeds 1–20 is 0.8284, the committed figure.
- **E reproduces the plan's prototype exactly.** Seed 1 gives custody 0.8725, 111 identity changes and 90 swaps,
  the plan's seed-1 figures. The 10-seed means are 0.8459 / 123.2 / 99.2, the plan's "Plan as written" row (plan §OWNER DECISIONS 4).
  The 20-seed mean custody is 0.8275 (sd 0.0425), the plan's baseline. So E is the plan's behaviour, and
  every A−E difference is attributable to R1+R2+R3 alone.
- **The instrumentation does not change behaviour.** The instrumented builds (AI, FI) match the digests of the
  uninstrumented A and F on all 10 seeds.

## Variants and exact code edits

Every variant is a copy of the repository made with `git archive HEAD | tar -x -C <dir>` in a scratch
directory outside the checkout, built with `cargo build --release -p skein-cli` into its own
`CARGO_TARGET_DIR`. Every edit compiled as first written, and no fallback change was needed.

**Pitfall:** one shared `CARGO_TARGET_DIR` across `git archive` copies silently reuses the first build.
Cargo keys path packages by their workspace-relative id, and `git archive` stamps every file with the
commit time, so later copies look fresh. The first attempt produced six byte-identical binaries. Use a
separate target directory per copy, or `touch` the edited files.

**A: HEAD as is.** No edits.

**B: R2 disabled** (`crates/skein-autonomy/src/custody.rs`, `slot_retired`):
```diff
         let (_, slots) = Self::priority(view, t.est.pos());
-        slot.index >= slots
+        let _ = slots;
+        false // ATTRIB: R2 disabled
     }
```

**C: R3 disabled** (`crates/skein-autonomy/src/custody.rs`, `rename_claims`):
```diff
     fn rename_claims(&mut self) {
-        for &(old, new) in self.perception.renames() {
-            self.claims.rename(old, new);
-        }
+        // ATTRIB: R3 disabled
     }
```

**D: R1 reverted** (`crates/skein-autonomy/src/track/tracker.rs`, report-born tracks in the fusion step):
```diff
-            self.tracks.push(Track {
-                public: id == r.id,
-                ..Track::confirmed(id, r.est, r.meas_tick)
-            });
+            // ATTRIB: R1 reverted
+            self.tracks.push(Track::confirmed(id, r.est, r.meas_tick));
```
(`Track::confirmed` sets `public: true`.)

**E: R1, R2 and R3 all disabled.** This applies the B, C and D edits together. Commits `5df682d` and `b6bde37` changed nothing
else behavioural: the `Reason::SlotRetired` variant and `ClaimTable::rename` remain but become unreachable.

**F: HEAD plus a 5-round (5 s) grace before retiring** (`crates/skein-autonomy/src/custody.rs`). The allocation
round period is 1 s, so 5 rounds equal 5 s.
```diff
@@ struct CustodyBrain
     updates: u64,
+    /// ATTRIB F: consecutive allocation rounds the held slot's index has been out of range.
+    out_of_range_rounds: u32,
 }
@@ CustodyBrain::new
             updates: 0,
+            out_of_range_rounds: 0,
@@ fn round
-        match self.duty {
-            Duty::Search { .. } => {}
-            Duty::Custody { slot, .. } | Duty::Handover { slot, .. }
-                if self.slot_retired(view, slot) =>
-            {
+        // ATTRIB F: retire only after 5 consecutive rounds (5 s) out of range.
+        self.out_of_range_rounds = match self.duty {
+            Duty::Custody { slot, .. } | Duty::Handover { slot, .. }
+                if self.slot_retired(view, slot) =>
+            {
+                self.out_of_range_rounds + 1
+            }
+            _ => 0,
+        };
+        let retire = self.out_of_range_rounds >= 5;
+        match self.duty {
+            Duty::Search { .. } => {}
+            Duty::Custody { slot, .. } | Duty::Handover { slot, .. } if retire => {
+                self.out_of_range_rounds = 0;
                 self.duty = SEARCHING;
                 self.change(view.tick, Reason::SlotRetired { slot });
             }
```
During the grace period the holder stays in the normal `Custody`/`Handover` arms: it keeps rebidding at the
track's current, lower priority and keeps its claim. Other drones cannot bid for slot 1 meanwhile, because
`bid_for_slot` only offers slots below the current count.

**AI / FI: instrumentation** (A and F plus logging, used only for the retirement count). Two fields were added to `CustodyBrain`:
```rust
    #[serde(skip)] pub attrib_retired: Vec<(u64, SlotId)>,
    #[serde(skip)] pub attrib_won: Vec<(u64, SlotId, Option<NodeId>)>,
```
`attrib_retired` is pushed in the `SlotRetired` arm. `attrib_won` is pushed where `bid_for_slot` takes a slot
(`Won`/`LeaseExpired`, recording the previous winner) and where `Handover` takes a slot back
(`Won { from: None }`). The fields are `serde(skip)`, so they stay out of the digest and snapshots. A driver
`crates/skein-cli/examples/retire.rs` steps the sim and prints each new log entry. For each entry it also prints the nearest true vehicle to the
acting drone's track estimate, and the area priority at both the true and the estimated position.

## Results, seeds 1–10

Timing: one run takes about 10 s single-threaded (seed 1: 9.8 s). The 60 runs took 68 s wall time at 12 in parallel
(12–14 s per run under load). The builds took about 33 s each, with all eight in parallel from clean.

### 10-seed means (standard deviation)

| Variant | Custody | Breaks | Identity changes | Swaps | Crowded swaps | Transfers | Messages / drone-s | Bytes / drone-s |
|---|---|---|---|---|---|---|---|---|
| A (HEAD) | 0.8468 (0.0416) | 243.6 (50.0) | 130.2 (35.5) | 103.4 (27.6) | 102.9 (27.5) | 202.6 (34.4) | 3.493 (0.045) | 464.4 (22.7) |
| B (no R2) | 0.8477 (0.0411) | 253.8 (44.6) | 132.9 (43.1) | 105.2 (34.6) | 104.6 (34.6) | 197.1 (32.6) | 3.549 (0.056) | 493.8 (30.2) |
| C (no R3) | 0.8449 (0.0447) | 247.8 (52.6) | 128.0 (29.0) | 101.2 (21.8) | 100.6 (21.5) | 201.1 (37.6) | 3.491 (0.048) | 464.5 (25.2) |
| D (R1 reverted) | 0.8432 (0.0445) | 239.2 (43.7) | 131.2 (34.2) | 105.1 (27.6) | 104.6 (27.5) | 198.6 (36.8) | 3.473 (0.044) | 457.3 (21.6) |
| E (plan: none) | 0.8459 (0.0435) | 251.6 (50.2) | 123.2 (34.5) | 99.2 (29.4) | 98.5 (29.4) | 198.3 (25.6) | 3.537 (0.070) | 489.6 (36.2) |
| F (HEAD + 5 s grace) | 0.8471 (0.0422) | 249.8 (51.5) | 134.2 (37.6) | 104.9 (28.9) | 104.4 (28.7) | 202.8 (35.7) | 3.493 (0.032) | 464.0 (16.5) |

### Effect of each ruling (A minus the variant without it), paired by seed; SE = sd of the per-seed differences / √10

| Ruling | Custody | Identity changes | Swaps | Transfers | Breaks | Bytes / drone-s |
|---|---|---|---|---|---|---|
| R2 (A − B) | −0.0009 (SE 0.0013) | −2.7 (SE 9.2) | −1.8 (SE 6.3) | +5.5 (SE 4.5) | −10.2 (SE 6.4) | **−29.5 (SE 5.4)** |
| R3 (A − C) | +0.0019 (SE 0.0016) | +2.2 (SE 5.7) | +2.2 (SE 6.1) | +1.5 (SE 5.9) | −4.2 (SE 10.0) | −0.1 (SE 5.3) |
| R1 (A − D) | +0.0036 (SE 0.0025) | −1.0 (SE 5.2) | −1.7 (SE 3.5) | +4.0 (SE 3.8) | +4.4 (SE 8.1) | +7.0 (SE 2.9) |
| All three (A − E) | +0.0009 (SE 0.0017) | +7.0 (SE 4.8) | +4.2 (SE 4.9) | +4.3 (SE 5.4) | −8.0 (SE 9.9) | **−25.3 (SE 7.0)** |
| Mitigation (F − A) | +0.0003 (SE 0.0010) | +4.0 (SE 7.3) | +1.5 (SE 5.1) | +0.2 (SE 4.7) | +6.2 (SE 6.0) | −0.3 (SE 3.4) |

Only the bytes effect of R2 (and of all three, which includes R2) exceeds two standard errors. R1's bytes
effect (t ≈ 2.4, 1.5 %) is marginal. No identity-change, swap, custody or transfer difference reaches even
1.5 standard errors. The unpaired seed-to-seed standard error of a 10-seed mean is larger still: about 0.019 for custody,
16 for identity changes and 12 for swaps.

Seed-level sensitivity: the per-seed paired difference in identity changes has a standard deviation of 15–29 depending on the variant,
even though the edits touch few events. R2 fires about 5 times per run, and R1 never fires on seeds 6 and 7, where D's digest equals A's.
Seed 1 alone gives these values:

| Seed 1 | A | B | C | D | E | F |
|---|---|---|---|---|---|---|
| Identity changes | 139 | 177 | 155 | 140 | 111 | 137 |
| Swaps | 116 | 147 | 111 | 116 | 90 | 104 |
| Custody | 0.8666 | 0.8756 | 0.8735 | 0.8666 | 0.8725 | 0.8754 |

The plan's 111 / 90 is the lowest seed-1 value among the six behaviours. B, which has fewer rulings than A, gives 177.

### A per-seed values

| Seed | Custody | Breaks | Identity changes | Swaps | Crowded swaps | Transfers | Messages / drone-s | Bytes / drone-s | Digest |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 0.8666 | 262 | 139 | 116 | 116 | 262 | 3.5224 | 478.97 | 99522e724844 |
| 2 | 0.7856 | 221 | 117 | 77 | 76 | 163 | 3.4369 | 435.31 | bbe51929bae8 |
| 3 | 0.8549 | 290 | 157 | 123 | 122 | 220 | 3.5614 | 499.50 | 475e3a4e0050 |
| 4 | 0.7890 | 224 | 133 | 110 | 109 | 169 | 3.4404 | 439.79 | e2f3f867451e |
| 5 | 0.8763 | 271 | 150 | 121 | 121 | 223 | 3.4929 | 462.67 | 0deb5e33baf3 |
| 6 | 0.8723 | 161 | 80 | 71 | 71 | 212 | 3.4704 | 453.07 | 1fd897514b28 |
| 7 | 0.8546 | 279 | 168 | 130 | 130 | 196 | 3.4935 | 465.76 | a59f91e96b60 |
| 8 | 0.8132 | 267 | 159 | 129 | 128 | 147 | 3.4504 | 441.58 | 0f574fe2fc0d |
| 9 | 0.8365 | 299 | 140 | 107 | 106 | 223 | 3.5013 | 469.89 | 7e66bb8b1ff4 |
| 10 | 0.9188 | 162 | 59 | 50 | 50 | 211 | 3.5570 | 497.11 | ac92d3903068 |

<details><summary>Per-seed values, B–F</summary>

| Seed | B: cust / id / swaps / xfers | C: cust / id / swaps / xfers | D: cust / id / swaps / xfers | E: cust / id / swaps / xfers | F: cust / id / swaps / xfers |
|---|---|---|---|---|---|
| 1 | 0.8756 / 177 / 147 / 247 | 0.8735 / 155 / 111 / 286 | 0.8666 / 140 / 116 / 262 | 0.8725 / 111 / 90 / 251 | 0.8754 / 137 / 104 / 276 |
| 2 | 0.7833 / 106 / 79 / 164 | 0.7742 / 135 / 111 / 158 | 0.7859 / 99 / 75 / 159 | 0.7748 / 111 / 85 / 176 | 0.7847 / 130 / 94 / 187 |
| 3 | 0.8540 / 123 / 97 / 191 | 0.8539 / 122 / 95 / 197 | 0.8549 / 131 / 105 / 184 | 0.8544 / 129 / 99 / 208 | 0.8549 / 125 / 105 / 201 |
| 4 | 0.7956 / 159 / 121 / 180 | 0.7897 / 118 / 82 / 178 | 0.7891 / 124 / 101 / 169 | 0.7964 / 136 / 102 / 181 | 0.7877 / 186 / 148 / 169 |
| 5 | 0.8721 / 189 / 143 / 238 | 0.8760 / 156 / 125 / 208 | 0.8759 / 173 / 141 / 225 | 0.8777 / 169 / 141 / 211 | 0.8739 / 166 / 123 / 205 |
| 6 | 0.8707 / 80 / 71 / 189 | 0.8723 / 88 / 81 / 202 | 0.8723 / 80 / 71 / 212 | 0.8704 / 90 / 83 / 196 | 0.8728 / 78 / 68 / 202 |
| 7 | 0.8569 / 120 / 103 / 184 | 0.8503 / 147 / 122 / 218 | 0.8546 / 168 / 130 / 196 | 0.8538 / 156 / 135 / 193 | 0.8552 / 146 / 121 / 215 |
| 8 | 0.8131 / 155 / 125 / 144 | 0.8096 / 143 / 112 / 153 | 0.7920 / 157 / 131 / 138 | 0.8095 / 142 / 116 / 162 | 0.8130 / 155 / 125 / 140 |
| 9 | 0.8371 / 163 / 128 / 225 | 0.8285 / 146 / 116 / 191 | 0.8212 / 157 / 119 / 222 | 0.8294 / 138 / 104 / 184 | 0.8351 / 154 / 112 / 227 |
| 10 | 0.9182 / 57 / 38 / 209 | 0.9206 / 70 / 57 / 220 | 0.9192 / 83 / 62 / 219 | 0.9197 / 50 / 37 / 221 | 0.9179 / 65 / 49 / 206 |

</details>

## Extension: A vs E over seeds 11–20 (20 extra runs, about 30 s wall time)

The A−E identity-change gap at 10 seeds (+7.0, t = 1.45) was ambiguous, so seeds 11–20 were run for A and E only.

| Seeds | Custody A / E (A−E, SE) | Identity changes A / E (A−E, SE) | Swaps A / E (A−E, SE) | Transfers A / E (A−E, SE) | Bytes / drone-s A / E (A−E, SE) |
|---|---|---|---|---|---|
| 1–10 | 0.8468 / 0.8459 (+0.0009, 0.0017) | 130.2 / 123.2 (+7.0, 4.8) | 103.4 / 99.2 (+4.2, 4.9) | 202.6 / 198.3 (+4.3, 5.4) | 464.4 / 489.6 (−25.3, 7.0) |
| 11–20 | 0.8100 / 0.8091 (+0.0008, 0.0022) | 126.9 / 132.1 (−5.2, 6.2) | 99.7 / 106.0 (−6.3, 4.9) | 189.5 / 189.0 (+0.5, 5.7) | 459.3 / 482.4 (−23.1, 4.6) |
| **1–20** | **0.8284 / 0.8275 (+0.0009, 0.0014)** | **128.6 / 127.7 (+0.9, 4.1)** | **101.5 / 102.6 (−1.1, 3.6)** | 196.1 / 193.7 (+2.4, 3.9) | **461.8 / 486.0 (−24.2, 4.1)** |

The sign of the identity-change and swap gaps reverses in seeds 11–20. Over 20 seeds the rulings leave identity changes, swaps,
custody and transfers unchanged within about a quarter of a standard error. The bytes saving holds in both halves.

## R2: slot retirement and re-opening at the priority-2 boundary (variant A, instrumented)

Seed 1 has 8 `Reason::SlotRetired` events, all on slot index 1. The run has 368 slot acquisitions, 140 of them of slot 1.

| t (s) | Drone | Track | True vehicle (estimate error) | Priority at true / estimated position | Slot-1 win on same track or vehicle within 10 s |
|---|---|---|---|---|---|
| 99.9 | 31 | (12, 26) | 1 (9 m) | 1.0 / 1.0 | none |
| 230.4 | 6 | (2, 20) | 3 (1 m) | 1.0 / 1.0 | none |
| 286.0 | 20 | (12, 28) | 6 (5 m) | 1.0 / 1.0 | none |
| 354.4 | 6 | (13, 6) | 10 (3 m) | 1.0 / 1.0 | none |
| 681.1 | 29 | (12, 28) | 1 (3 m) | **2.0** / 1.0 (boundary flicker) | none |
| 766.0 | 20 | (14, 36) | 6 (4 m) | 1.0 / 1.0 | none |
| 929.3 | 7 | (37, 5) | 0 (6 m) | 1.0 / 1.0 | none |
| 1141.3 | 7 | (15, 0) | 5 (4 m) | 1.0 / 1.0 | none |

**Seed 1: 0 of 8 retirements are followed within 10 s by a slot-1 win on the same track id, and 0 of 8 on the same true
vehicle.** None is followed within 30 s or 60 s either. Seven of the eight are genuine exits, where the vehicle has
left the priority-2 area. One is estimate noise at the boundary.

Seeds 1–10 (A vs F, instrumented; both match the uninstrumented digests):

| | Retirements | Slot-1 wins | Re-opened within 10 / 30 / 60 s | Retirements with the true vehicle still in the priority-2 area |
|---|---|---|---|---|
| A | 51 (1–8 per seed) | 511 | 2 / 2 / 4 | 5 |
| F (5-round grace) | 47 | 514 | 2 / 2 / 2 | 0 |

**Reading.** Retire-and-re-open churn at the boundary is negligible: 2 in 10 runs, against about 1,300 identity changes. A grace
period cannot move identity changes or swaps through this path. F confirms this: it removes the 5 boundary-flicker retirements
and leaves every headline metric within noise of A (table above). F is harmless, since it keeps R2's bytes saving (464.0 vs 464.4),
but it buys nothing measurable, so it is not recommended on these numbers.

## Conclusions per question

1. **Is seed 1's rise real or seed noise?** It is seed noise. Seed 1 swings between 111 and 177 identity changes across behaviours that each alter only a few
   events per run. The 20-seed means of HEAD and the plan differ by +0.9 ± 4.1 identity changes and −1.1 ± 3.6 swaps. The same pattern holds for the
   custody gaps: seed 1 at 0.8666 vs 0.8725, and the 20-seed means at 0.8284 vs 0.8275 (A−E +0.0009 ± 0.0014).
2. **Which ruling drives it?** None does. Each ruling's 10-seed effect on identity changes and swaps is below one standard error
   (R1 −1.0 / −1.7, R2 −2.7 / −1.8, R3 +2.2 / +2.2). The effects are not additive.
3. **R2's real effect** is on message load, not identity. It cuts about 25–30 bytes per drone-second (about 6 %) and about 0.05 messages
   per drone-second, because an outgrown slot-1 holder stops reporting.
4. **Grace period:** not warranted. The boundary re-open rate is 0 of 8 on seed 1 and 2 of 51 on seeds 1–10, and F's 10-seed means are
   within noise of both A and E.

Implication for the release notes: the identity-swap weakness is inherited from the plan's design
(global nearest neighbour fusion and association). HEAD and the plan give the same numbers over 20 seeds, about 128 identity changes and 102 swaps
per run, so none of the three rulings introduced a regression. A single seed cannot resolve a change in identity changes smaller than about 20.
Any future attribution of identity metrics needs at least 20 paired seeds.
