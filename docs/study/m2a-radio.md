# M2a Radio — study note

2026-11-25: this note's figures are as read when it was written. The files it links have been made
again since, on later code, and the table at its end, [Since this note](#since-this-note), lists
what moved.

2026-11-28: the code links were anchored again. Each opens on its symbol as the tree stands after
the merge with `main` (`ac62861`), which moved code and unit tests into module files; the line
numbers are no longer those of the commit named below.

A study note explains one milestone's mechanisms well enough to explain and defend them: the
idea, the key equations, the tuning, the measured results, and where each piece
breaks. This one covers M2a's engine part, branch `m2a-engine` at `3b55ea7`; code links point at that
commit's line numbers. The [release note](../releases/m2a-radio-engine.md) lists the evidence, and
the [M2 spec](../specs/2026-09-28-m2-contested-design.md) §3 the design. §11 adds the UI part, branch
`m2a-ui` ([its release note](../releases/m2a-ui.md)): what the operator sees of the station's
knowledge, and why.

**How to use it.** Read a section, open its code links, run its test, then answer the questions in
§9 aloud before expanding the answers. If you can't explain a number in §7, reread the section that
produced it.

1. [The idea](#1-the-idea)
2. [Custody first](#2-custody-first)
3. [Key equations](#3-key-equations)
4. [Tuning, and the lock](#4-tuning-and-the-lock)
5. [One tick of the channel](#5-one-tick-of-the-channel)
6. [Determinism](#6-determinism)
7. [Measured results](#7-measured-results)
8. [Limits, and the stronger models](#8-limits-and-the-stronger-models)
9. [Questions to be able to answer](#9-questions-to-be-able-to-answer)
10. [Try it](#10-try-it)
11. [What the operator sees](#11-what-the-operator-sees)
12. [Further reading](#12-further-reading)

---

## 1. The idea

"Walk me through what you built in M2a":

> Until M2a every message arrived. Now fifty drones and a ground station talk over a modeled radio.
> Physics decides the links: free-space loss plus one knife-edge over the real terrain gives every
> directed link a signal-to-noise ratio, which must reach 13 dB to come up and stays up until it
> falls below 11. Tactical mesh radios route for you, so the channel delivers each message to every
> node in the sender's connected component within the tick, down a best-SINR tree, with a small
> per-hop packet error shared downstream. Autonomy never forwards a packet. The station learns whom
> it hears from 1 Hz heartbeats: a drone unheard for 5 s is silent, and silent drones are grouped by
> the links the model predicts between their last reports. It is all deterministic: the link cache
> lives in the simulation state on a fixed stagger, and the only randomness is one counter-based
> draw per (message, receiver), so native, WASM and a restored snapshot agree to the bit. The ideal
> channel stays, so every M1 gate still runs on it. And before any of it, I fixed custody churn:
> custodians hovered while their vehicles drove away.

Three properties to be able to state:
- **The radios route** (M2 spec §3.1). Silvus, Persistent Systems and Doodle Labs radios form a
  self-forming mesh, so the application sees delivery to its whole component. Skein models that
  inside the channel. Blind flooding and gossip would put forwarding in decision code; OLSR sits
  below Skein's abstraction.
- **Physics decides links; the channel delivers; autonomy never forwards.** Decision code sees
  messages that arrived, never a link, a component or a cut (`check_boundary.py`). The station's
  picture layers are checked the same way: swapping the true links and vehicles changes none of them
  (`the_picture_layers_and_the_station_card_read_no_true_link_or_vehicle`).
- **The ideal channel stays.** `channel: "ideal" | "radio"` is per scenario. `valley-watch.json`
  keeps `ideal`, so its 0.80 custody gate and every M1 figure are unchanged in meaning.

---

## 2. Custody first

M2 measures custody under a contested channel, so custody had to be measured on the behaviour M2
keeps. The M1 visitor saw T15.0 change hands five times in 51 s
([the investigation](../perf/m2a/custody-churn-investigation.md)).

### 2.1 Why custodians hovered

- **The bid** is `priority × visibility × travel × (1 + continuity)`. A challenger must beat the
  holder's claim × 1.10 (hysteresis), and the holder re-bids with a 5 % continuity bonus, so the
  switching band is 1.10 × 1.05 = 1.155.
- **The planner** offered "stay where I am" at travel 1.0 and ring points 350 and 700 m round the
  forecast's mid-horizon position at travel 1 / (1 + d / 500 m), about 0.5–0.6 for a custodian 950 m
  out. So 93.9 % of custodian rounds stayed put.
- **The drift.** The vehicle drove away, range grew, visibility fell, and the custodian's bid decayed
  16–18 %. A searcher flying the same way bid from its own position at travel 1.0 and crossed the
  band. Then it hovered in its turn, and the drone it displaced overtook it back.
- **Drift, not noise.** A steady custodian's bid changes by a median 1 % a round (p90 3 %); it
  crosses ln 1.155 in 1.4 % of rounds. A round trip needs the two drones' ratio to swing by
  1.155² ≈ 1.33, which only a trend supplies.
- **The cost was legibility, not tracking.** The operator track's σ, age, error and NEES were no
  worse after a handoff than before, and the new custodian's NIS matched every other update's (mean
  1.91 against 1.92; the investigation's §4).

### 2.2 Keep-station

Every bidder gets one more candidate
([`best_point`](../../crates/skein-autonomy/src/observe.rs#L143)): its own offset from the vehicle,
carried forward by the forecast's displacement to mid-horizon, at its current height, at travel 1.0.
A custodian then moves with its vehicle. It flies there at `max_speed`; matching the vehicle's speed
was never measured, so it is left for a measured refinement (CD-M2a-1), and a custodian can run
ahead of its vehicle meanwhile. `a_custodian_keeps_station_with_a_vehicle_driving_away` pins the
point.

### 2.3 The churn metrics

Counted per operator track ([`Churn`](../../crates/skein-engine/src/evaluator.rs#L166)), the track a
custody event names on the timeline, never the winner's own slot identity, which differs between
nodes.
- **Transfer:** a win that displaces a holder. **Flip:** a transfer reversed within 30 s. **Chain:**
  three or more alternating transfers. **Rapid:** within 60 s of the track's previous transfer;
  **sub-second:** within 1 s; **same tick:** a double win, counted twice in transfers.
- `rapid` alone flags 56 % of M1's transfers, so it is reported beside the others, never read alone.
- **Renames.** The Codex review found that the count ignored the operator picture's renames: a
  transfer, a rename, then the reverse read as no flip. Each track's record now follows its renames
  ([`Churn::rename`](../../crates/skein-engine/src/evaluator.rs#L212);
  `churn_follows_a_rename_between_a_transfer_and_its_reverse`).
- **The merge edge case.** When a rename lands on a track that has its own record, the more recent
  record stays. That loses one genuine flip in 268 (Valley Watch seed 8, tick 8744). Keeping the
  survivor's record instead would lose others. The real fix is a short history per track (M2d).

### 2.4 "Hand off when you must, not whenever you can"

| Valley Watch, seeds 1–20, and the ridges | Before | After |
|---|---|---|
| Transfers; per held vehicle-minute | 3,921; 0.986 | 1,193; 0.298 |
| Flips; chains; rapid | 268; 44; 2,370 | 36; 7; 675 |
| Custody | 0.8284 | 0.8330 |
| Ridge Handoff, 1,000 seeds: in view; handoffs counted | 1,000; 504 | 1,000; 2 |
| Tall ridge, 1,000 seeds: in view | 953 | 999 |

([`keep-station.json`](../perf/m2a/keep-station.json).) A custodian that can follow its vehicle over
the ridge now does, so Ridge Handoff almost never hands off, and its in-view gate still passes. The
2 crossings the check counts are duplicate custody, not handoffs. The anticipatory handover is still
there when following fails: on Crossing seed 6, D1 predicts losing sight 14 s ahead, D2 outbids it,
and D1 hands over after the new custodian reports
(`a_custodian_about_to_lose_sight_hands_over_before_it_does`). North-star moment 2's demo, a world
where following is impossible such as a keep-out area, is decided with M7's scenarios (OD20).

### 2.5 Why not stickier bids

Every sticky lever cut churn and every one cost the tall ridge, paired over 1,000 seeds (the
investigation's §5): hysteresis 0.25, 46 seeds newly failing against 16 newly passing; continuity
0.20, 47/17; continuity only while the holder predicts an unbroken view, 43/14; a 30 s take-back
cooldown, 19/8. A tall-ridge handoff needs the better-placed drone to win **before** the holder's own
forecast sees the loss, on a small range advantage, through the same low margin that let T15.0 flip.
Churn and early handoff were one mechanism. Keep-station removes the drift that fed it instead.

---

## 3. Key equations

Powers in dBm, gains and losses in dB, distances in m unless marked
([`radio.rs`](../../crates/skein-model/src/radio.rs)).

### 3.1 The link budget

$$
P_r = P_t + G_t + G_r - L, \qquad \text{SINR} = P_r - N_I, \qquad \text{up} \iff \text{SINR} \ge 13\ \text{dB}
$$

In M2a the noise-plus-interference N_I is the noise floor: −174 dBm/Hz + 10 log₁₀(5 MHz) + a 5 dB
noise figure = −174 + 67 + 5 = −102 dBm. The up threshold is the lowest rate's SNR, 3 dB, plus a
10 dB fade margin. So the largest loss a drone-to-drone link survives is

$$
L_{max} = 27 + 2 + 2 + 102 - 13 = 120\ \text{dB}
$$

(27 dBm transmit, 2 dBi at each end). Drone to station is 27 + 2 + 6 + 102 − 13 = 124 dB, and station
to drone 33 + 6 + 2 + 102 − 13 = 130 dB ([`l_max_db`](../../crates/skein-model/src/radio.rs#L178);
`the_link_budget_table`).

**Free space** (ITU-R P.525) over the slant distance
([`fspl_db`](../../crates/skein-model/src/radio.rs#L194)):

$$
\text{FSPL} = 20\log_{10} d_{km} + 20\log_{10} f_{MHz} + 32.44
$$

At 1 km and 2,400 MHz: 0 + 67.60 + 32.44 = 100.04 dB. Every 20 dB of budget is a factor of 10 in
range, so free-space ranges are 10^((L_max − 100.04)/20) km: 9.95, 15.77 and 31.46 km. On a 10 km tile,
range alone never breaks a link; terrain does. The constant 32.44 is the textbook rounding of
20 log₁₀(4π · 10⁹ / c) = 32.4478, so the model's free space is 0.0078 dB low, far below the 2 dB
hysteresis.

### 3.2 The knife-edge, worked

The profile runs along the horizontal path in 10 m steps at the nearest terrain sample, endpoints
excluded. At each sample, the clearance h is the ground plus the earth bulge minus the ray's height.
The largest ν is the dominant edge (ITU-R P.526):

$$
\nu = h\sqrt{\frac{2(d_1+d_2)}{\lambda d_1 d_2}}, \qquad
J(\nu) = 6.9 + 20\log_{10}\left(\sqrt{(\nu-0.1)^2+1} + \nu - 0.1\right)\ \text{for}\ \nu > -0.78,\ \text{else } 0
$$

([`fresnel_nu`](../../crates/skein-model/src/radio.rs#L213),
[`knife_edge_db`](../../crates/skein-model/src/radio.rs#L199),
[`path_loss_db`](../../crates/skein-model/src/radio.rs#L228)). ν is h in units of the first Fresnel
radius, times √2: r₁ = √(λ d₁ d₂ / (d₁ + d₂)).

**A 30 m ridge at the midpoint of a 5 km drone link.** λ = c / f = 0.1249 m and d₁ = d₂ = 2,500 m:
- r₁ = √(0.1249 × 2,500 × 2,500 / 5,000) = 12.5 m, so the ridge stands 2.4 Fresnel radii into the ray;
- ν = 30 × √(2 × 5,000 / (0.1249 × 2,500²)) = 30 × 0.1132 = 3.39;
- J = 6.9 + 20 log₁₀(√(3.29² + 1) + 3.29) = 6.9 + 20 log₁₀ 6.73 = 6.9 + 16.6 = 23.5 dB;
- free space at 5 km is 100.04 + 20 log₁₀ 5 = 114.0 dB, so L = 137.5 dB, 17.5 dB past the 120 dB
  budget. SINR = 29 − 137.5 + 2 + 102 = −4.5 dB: the link is down.

`a_ridge_30_m_above_the_ray_at_the_midpoint_of_5_km_costs_23_5_db` builds exactly this ridge.
Grazing, ν = 0, costs J(0) = 6.03 dB: half the first Fresnel zone is blocked.

**A departure to know.** P.526 measures h perpendicular to the ray and d₁, d₂ along it. The model
takes h vertical and d₁, d₂ horizontal, which for a ray inclined at θ overstates |ν| by 1/cos^{3/2} θ
(h⊥ = h cos θ, and each slant distance is d / cos θ). That is 1.26× at 31°, the slope of a station
link 500 m out and 300 m up. J's slope near ν = 1 is about 6.5 dB per unit of ν, so the overstatement
there is about 1.7 dB. It is pessimistic for an obstructed steep link and optimistic for a cleared
one, and it vanishes for the near-level drone-to-drone links that dominate.

### 3.3 The bulge

$$
b = \frac{d_1 d_2}{2 k a}, \qquad k = 4/3,\ a = 6{,}371\ \text{km}
$$

At the midpoint of 10 km: 5,000² / (2 × 4/3 × 6.371 × 10⁶) = 1.47 m
([`earth_bulge_m`](../../crates/skein-model/src/radio.rs#L208)). k = 4/3 is standard refraction
bending the ray over an earth a third larger. On this tile the bulge is a metre or two, and the radio
horizon, 4.12(√h₁ + √h₂) km, is 71 km from a 2 m antenna to a drone at 250 m AGL: terrain decides
connectivity, not curvature.

### 3.4 SINR, hysteresis and the packet-error ramp

- **Hysteresis** ([`next_up`](../../crates/skein-engine/src/links.rs#L40)): a down link comes up at
  SINR ≥ 13 dB, and an up link goes down below 11 dB. Each direction keeps its own state; a pair is
  linked when both directions are up.
- **Packet error** (D5, *proposed*; [`packet_error`](../../crates/skein-model/src/radio.rs#L188)):

$$
p(s) = 0.10 \cdot \max\left(0,\ 1 - \frac{s - 13}{6}\right)
$$

  0.10 at 13 dB, 0.05 at 16 dB, 0 from 19 dB, and up to 0.133 in the band down to 11 dB. It stands for
  residual fading inside the margin; it is a modeling choice, not a vendor figure. Links below 19 dB
  are "weak", the ones the Comms layer will draw dashed.
- **The station pair is asymmetric:** 124 dB up, 130 dB down. Drone to station decides, since both
  directions must be up (`each_direction_of_the_station_pair_keeps_its_own_state`).

---

## 4. Tuning, and the lock

| Parameter | Default | Anchor |
|---|---|---|
| Band; bandwidth | 2,400 MHz (λ = 0.1249 m); 5 MHz | Silvus, Doodle Labs, Persistent Systems (spec §3.3) |
| Transmit power; gain | Drone 27 dBm, 2 dBi; station 33 dBm, 6 dBi | Doodle Labs 24–32 dBm; typical omni antennas |
| Noise floor; up threshold | −102 dBm; 3 + 10 = 13 dB | kTB at 5 MHz + 5 dB noise figure; Silvus −99 dBm sensitivity; a 10 dB fade margin |
| Hysteresis | 2 dB (down below 11) | OLSR's link hysteresis (RFC 3626 §14); D7 |
| Packet error | 0.10 at 13 dB, to 0 over 6 dB | *Proposed* (D5) |
| Profile | 10 m, nearest sample, endpoints excluded | The tile's 10 m cells; a Fresnel radius of 12.5–17.7 m |
| Refresh | 2 s, a stagger of 20 | Lever 1 of §3.5 |
| Cull | Free space past the stronger direction's L_max + 2 dB | The down threshold's loss |
| Contact | Silent after 5 s without a heartbeat | D5 |
| Mast | 90 m | Elistair Orion HL |

All are scenario-overridable in a `radio` section, validated by name
(`params_are_validated_by_name`; a profile step under 1 m is refused, since a step near 0 hangs).

**The lock** (M2 spec §3.5). The knife-edge is kept if its per-tick refresh costs ≤ 0.4 ms in Node's
WASM; otherwise the levers are tried in order: a 2 s refresh, a 20 m step, a 0 dB cull margin. On
Valley Watch at tick 3000 (51 nodes, 1,275 pairs; medians of five guarded runs,
[`bench-links-runs.json`](../perf/m2a/bench-links-runs.json)), the 10 m profile costs 3.16 µs a pair
in WASM: 0.4023 ms a tick at a 1 s refresh. That misses by 0.6 %, so lever 1 was taken strictly:
0.2012 ms at 2 s. It was a marginal call. The price is a link lagging its geometry by up to 2 s, 40 m
at the drones' 20 m/s. Binary line of sight costs 2.6× the model natively (5.05 against 1.93 µs a
pair) because it marches half-cells with bilinear heights; the knife-edge on that same march costs
6.63 µs. So "line of sight costs the same" (D16) holds only on the same march.

---

## 5. One tick of the channel

Step 4 of [`Sim::step`](../../crates/skein-engine/src/sim.rs#L878), from the antennas' positions
after the drones have flown (step 2): [`RadioChannel::deliver`](../../crates/skein-engine/src/channel.rs#L370).

1. **Refresh what is due** ([`LinkCache::refresh`](../../crates/skein-engine/src/links.rs#L124)).
   Pair k is recomputed when `(k + tick) mod S == 0` ([`due`](../../crates/skein-engine/src/links.rs#L35)),
   S = 20: a twentieth of the 1,275 pairs a tick, every pair every 2 s, all of them at `Sim::new`. A
   link lags by at most 2 s (`a_moved_node_keeps_its_links_until_its_pair_is_due`).
   - **The cull.** A pair whose free-space loss alone exceeds its stronger direction's L_max by 2 dB
     skips the profile and caches free space. It is down either way, because 2 dB is the hysteresis:
     free space alone is already past the down threshold.
   - **Lever 3's forced-down case.** At a cull margin below the hysteresis, free space could hold an
     already-up link inside its band, so a culled pair caches a blocked loss instead
     ([`pair_loss`](../../crates/skein-engine/src/links.rs#L294);
     `at_a_cull_margin_below_the_hysteresis_a_culled_pair_is_down`). On Valley Watch no pair is
     culled at all.
2. **Directed states** ([`relink`](../../crates/skein-engine/src/links.rs#L141)): every pair, every
   tick, from its cached loss and its last state, with the 13 / 11 dB hysteresis.
3. **Cuts.** A scripted cut downs every link with exactly one end on its side. It sets a separate
   `cut` flag and never touches the radio's state, so a lifted cut restores the links at once
   (`a_cut_is_reported_apart_from_the_radio_state_it_leaves_alone`).
4. **Components** ([`label`](../../crates/skein-engine/src/links.rs#L178)): BFS over linked pairs in
   ascending id, each labeled by its lowest id, so the station's is 0.
5. **Trees** ([`Tree::build`](../../crates/skein-engine/src/channel.rs#L292)). Messages go in
   `(sent_tick, from, seq)` order, so one tree serves each sender's run. BFS gives every reachable
   node its hop count; its parent is the neighbour in the layer before with the highest SINR into
   it, ties to the lower id. Hop counts stay minimal, and floods avoid long marginal hops
   (`each_node_takes_the_best_sinr_parent_in_the_layer_before_it`).
6. **The shared loss** ([`outcomes`](../../crates/skein-engine/src/channel.rs#L331)). Each node's
   hop survives when its own draw u ≥ p(SINR of the hop into it). A node receives when its hop and
   every hop above it survive, so a loss near the sender is lost by its whole subtree, as in a real
   flood (`a_loss_near_the_sender_is_shared_downstream` and its statistical twin). For a node k hops
   down its tree, with p_i the packet error of the i-th hop on its path:

   $$
   P(\text{node } k \text{ hops down receives}) = \prod_{i=1}^{k} (1 - p_i)
   $$

   On a healthy hop (SINR ≥ 19 dB) p_i = 0, so only marginal hops cost anything. Two hops at 13 dB
   give 0.9 × 0.9 = 0.81.
7. **Sorted inboxes:** `(sent_tick, from, seq)`, whatever the path
   (`radio_inboxes_are_in_sent_tick_sender_and_sequence_order`).

`delivery_is_exactly_the_senders_component_on_loss_free_links` is the property test that ties steps
4–6 together: with no packet error, the receivers are exactly the sender's component.

**The station's side** ([`station.rs`](../../crates/skein-autonomy/src/station.rs)). It reads only
heartbeats. A drone is heard while its newest heartbeat is at most 5 s old
([`FleetEntry::contact`](../../crates/skein-autonomy/src/station.rs#L46)), and silent after. Silent
drones are grouped by single linkage: two share a group when `radio::drones_linked` predicts a
two-way link between their **last reported** positions
([`regroup`](../../crates/skein-autonomy/src/station.rs#L390)). The station heartbeats at 1 Hz, so a
drone knows how recently it heard the station (D4).

---

## 6. Determinism

- **The cache is state.** A pair refreshed 1.9 s ago holds 1.9 s-old geometry, so the cache depends
  on history and cannot be recomputed on restore. It lives in `SimState` (`LinkCache` inside
  `RadioChannel`): snapshots, seek, digests and parity cover it. A snapshot whose cache does not fit
  its nodes, or from the other channel, is refused
  (`a_snapshot_from_the_other_channel_or_with_a_cache_that_does_not_fit_is_refused`).
- **The memo is not.** The station's link predictions are keyed by the bits of the two reported
  positions, so a prediction is a pure function of its key. The memo is skipped by serde, two memos
  always compare equal, it is pruned to pairs of drones still silent (122 B an entry, by the Task 10
  review), and a restored station rebuilds it on demand
  (`a_restored_station_regroups_its_silent_drones_as_the_direct_run_does`).
- **Exactly reciprocal.** `path_loss_db` orders its endpoints first, so loss(a, b) and loss(b, a) are
  the same bits (`the_loss_is_exactly_reciprocal`), and one cached loss serves both directions.
- **One draw per (message, receiver):** `draw(seed, Stream::Channel, from, sent_tick, (seq << 32) |
  receiver)` ([`hop_draw`](../../crates/skein-engine/src/channel.rs#L267)). The key names the message
  and the receiver, not the path or the order of evaluation. So another message's traffic shifts no
  draw, and no other stream moves: the vehicles' trajectories are identical on the ideal and radio
  channels (`vehicle_truth_is_identical_on_the_ideal_and_radio_channels`), and the arms are paired.
  The key has no hop index, so a future retry or multipath model needs one.
- **Arithmetic.** `+ − × ÷ sqrt` on f64, `log10` and `pow` from `libm`, and the stagger in integer
  arithmetic (`is_multiple_of`); no float `%`.
- **Sequence numbers.** Each node's `seq` is a `u32` counter with an explicit `wrapping_add`, so debug
  and release builds count alike (`a_nodes_counter_wraps_the_same_in_debug_and_release`). Wrapping
  within a 10⁶ s run needs more than 2³² / 10⁷ ≈ 429 sends per node per tick.
- **Parity resumes inside the cut.** Cut Off's parity case (7,200 ticks) snapshots at tick 3,600,
  inside the cut over ticks 3,000–4,200, and every later tick's digest must match in WASM
  (`bash tools/parity/parity.sh`; natively,
  `a_radio_world_resumes_identically_from_a_snapshot_taken_during_a_cut`).

---

## 7. Measured results

| What | Value | Source |
|---|---|---|
| Free-space ranges: drone–drone, drone→station, station→drone | 9.95 / 15.77 / 31.46 km | `the_link_budget_table` |
| Station's direct reach, 2 m → 90 m antenna, at 250 / 150 m AGL | 54.0 → 90.8 %; 50.0 → 82.2 % | [`bench-links.json`](../perf/m2a/bench-links.json) |
| Drone pairs within 8 km with line of sight, 250 / 150 / 60 m AGL | 98.80 / 86.31 / 45.35 % | same |
| Line of sight and the knife-edge disagree | 0.21 / 0.77 / 1.44 % | same |
| The model's refresh in Node's WASM, 1 s / 2 s | 0.4023 / 0.2012 ms a tick | [`bench-links-wasm.json`](../perf/m2a/bench-links-wasm.json) |
| Cut Off: silent after the cut; heard after the heal | 4.9 s; 0.9 s, all 20 seeds | [`check-contact.json`](../perf/m2a/check-contact.json) |
| Cut Off, in the cut: custody with the cut − ideal | −0.0244 (SE 0.0081), 12 of 20 seeds lower | [`arms.json`](../perf/m2a/arms.json) |
| Cut Off, seed 1: custody before the cut, lowest in it, first 10 s after the heal | 0.917, 0.774, 0.983 | same |
| Valley Watch (radio), seed 1: mesh contact; most hops; receptions lost | 0.99954; 2; 129,406 | same |
| Mesh contact on an ideal run | 0.9995: the first second, before each drone's first heartbeat lands | same |
| WASM tick, Valley Watch (radio); the radio's share | 1.544 ms (51 % of 3 ms); 0.230 ms | [`wasm-tick.json`](../perf/m2a/wasm-tick.json) |
| Native tick at 50 / 200 / 500 drones, steady state | 1.275 / 8.94 / 47.8 ms | [`bench.json`](../perf/m2a/bench.json) |
| Tree-building link checks a tick, steady state, 50 / 200 / 500 drones | 5.3 thousand / 511 thousand / 7.0 million (mean) | same |
| Keep-station: transfers; flips; tall ridge | 3,921 → 1,193; 268 → 36; 953 → 999 of 1,000 | [`keep-station.json`](../perf/m2a/keep-station.json) |

**Why exactly 4.9 s and 0.9 s on every seed.** Drones heartbeat at 1 Hz on a phase set by their id,
and the 15 cut drones cover all ten phases. The cut starts at tick 3,000. The drone whose heartbeat
went out at tick 2,998 was heard at 2,999 and turns silent once that report is more than 50 ticks
old, at tick 3,049: 4.9 s. When the cut lifts at tick 4,200 the links are up at once (step 3), so
each drone is heard on its next heartbeat, at most 9 ticks later. The figures are set by the
heartbeat schedule and the 5 s rule. What the 20 seeds test is that nothing else falls silent.

---

## 8. Limits, and the stronger models

| Limit | Evidence | Stronger option, or fix | When |
|---|---|---|---|
| One dominant knife-edge | §3.2; 98.80 % line of sight at 250 m AGL, so rarely binding | ITU-R P.526 delta-Bullington (the core of P.1812 and P.452), or Deygout over three edges | When partitions hinge on multi-ridge paths and `bench-links` allows 2–3× the cost |
| Vertical h, horizontal d | §3.2: 1.26× ν at 31° | Perpendicular h and slant d | If steep obstructed links matter |
| No shadowing, no fading beyond the ramp | Shadowing is correlated over tens to hundreds of metres; UAV air-to-ground paths over hills measured close to free space (spec §3.2) | A correlated shadowing field drawn once per scenario | If measured links disagree |
| No MAC, no capacity budget | One component shares the tick | §4.4's airtime budget with priority shedding | M2b or M2e |
| Delivery within one tick | ≤ 10 hops fit at ≤ 10 ms a hop; M2a's runs need ≤ 2 | Per-hop latency | If routes exceed 10 hops |
| Delivery trees grow as n³ in the worst case | 511 thousand / 7.0 million checks a tick at 200 / 500 drones | Test the hop before the link, or adjacency lists once a tick; skip the regroup when nothing changed | M4 |
| Labelling the components is n² a tick, the same order as relinking every pair and the due check | 2,601 / 40,401 / 251,001 iterations a tick at 51 / 201 / 501 nodes (`bench.json`) | Adjacency lists, with the trees | M4 |
| The regroup is O(S²) in silent drones | 0.065 ms at 50, 1.41 ms at 200, 42 ms at 1,000 (the Task 10 review's probe) | Skip it when no report changed | M4 |
| A scripted cut ignores antennas | `links.rs`, `relink` | Far Valleys' terrain shadow (done in the UI part, §11.6), and M2c's jammer partition with the climb | M2c |
| The cut group is by id (36–50) | The plan's R10 | Fleet groups (D23), built in the UI part; no committed scenario uses two (OD38), so Cut Off keeps its ids | When a scenario needs two groups |
| The packet-error key has no hop index | §6 | Add a hop or attempt index | With retries or multipath |
| Keep-station flies at `max_speed` | CD-M2a-1 | Match the vehicle's speed, measured | Later refinement |
| Churn's merge rule loses a flip | 1 in 268 | A per-track history | M2d |

---

## 9. Questions to be able to answer

Answer aloud first, then expand.

<details><summary><b>1. Derive the drone-to-drone link budget and its range.</b></summary>

The receiver needs SINR ≥ 13 dB: 3 dB for the lowest rate plus a 10 dB fade margin. The noise floor
is −174 dBm/Hz + 67 dB for 5 MHz + a 5 dB noise figure = −102 dBm, so the received power must be at
least −89 dBm. With 27 dBm out and 2 dBi at each end, the path can lose 27 + 2 + 2 + 102 − 13 = 120
dB. Free space at 2.4 GHz is 100.04 dB at 1 km and gains 20 dB per decade, so 120 dB is reached at
10^(19.96/20) = 9.95 km. On a 10 km tile, range rarely decides; terrain does.
</details>

<details><summary><b>2. Why the knife-edge, rather than binary line of sight or a full propagation model?</b></summary>

Binary line of sight is a cliff: a link one metre into a ridge's shadow is the same as one deep
behind it, and a grazing path counts as clear though it loses 6 dB. The knife-edge grades margins at
ridge edges with one number, ν, and later lets a ground jammer reach over a crest at small ν. On M0's
half-cell march it costs 1.3× the binary test (6.63 against 5.05 µs a pair natively), and on the
model's 10 m nearest-sample profile it costs 1.93 µs, 2.6× less than the binary test. Multi-edge
models (delta-Bullington, Deygout) are the named upgrade, taken only if partitions hinge on several
ridges and the budget allows.
</details>

<details><summary><b>3. Why no shadowing draw per refresh?</b></summary>

Shadowing is spatially correlated over tens to hundreds of metres (Gudmundson 1991), so an
independent draw every 2 s would make links flicker with no cause in the geometry, and hysteresis
would be fighting noise the model invented. UAV air-to-ground measurements over hilly terrain found
path loss close to free space with Ricean fading. So the link state is deterministic in the geometry,
and the only randomness is per-packet error inside the margin. A correlated shadowing field, drawn
once per scenario, would be the honest way to add it.
</details>

<details><summary><b>4. Why deliver to the whole component instead of forwarding in autonomy code?</b></summary>

That is what the radios do: Silvus, Persistent Systems and Doodle Labs form a layer-2/3 mesh, and the
application sees delivery to everyone it can reach. Forwarding in decision code would mean flooding
(broadcast storms) or gossip (bimodal delivery), and it would mix routing into the autonomy being
evaluated. Instead, autonomy treats partitions as a fact and heals durable state by anti-entropy
(M2c). The channel still models routing honestly: min-hop trees with best-SINR parents, and a loss
near the sender is shared downstream.
</details>

<details><summary><b>5. What does link hysteresis prevent?</b></summary>

A link near its threshold would toggle with every refresh as the geometry moves by metres, and every
toggle can split or join a component, reroute every tree and flip drones between heard and silent.
With 2 dB of hysteresis, a link comes up at 13 dB and stays up until it falls below 11, as in OLSR's
link hysteresis. Each direction keeps its own state, and the cull respects it: a culled pair is down
because free space alone is past the down threshold, and at a smaller cull margin it is forced down.
The cost is that a marginal link can sit up at up to 13 % packet error inside the band.
</details>

<details><summary><b>6. How do you keep a staggered cache deterministic across native, WASM and a snapshot?</b></summary>

The cache is state, not a derived cache: a staggered pair holds geometry up to 2 s old, so it cannot
be recomputed on restore, and it lives in `SimState` with the up bits, the cut flags and the
components. Which pair refreshes is integer arithmetic on (pair index + tick), and the physics uses
only correctly rounded operations plus `libm`. The loss is exactly reciprocal, so the pair's order
never matters. Parity checks every tick's digest natively and in WASM, including a resume taken inside
Cut Off's cut.
</details>

<details><summary><b>7. Why key the packet-error draw by (message, receiver)?</b></summary>

Counter-based draws make each random number a pure function of its key. Keyed by (from, sent tick,
seq, receiver), a draw does not depend on the path, the tree, the order receivers are visited or any
other message, so adding traffic or changing a route shifts no other draw. That keeps arms paired:
the vehicles are identical across the ideal and radio channels, and two arms differ only where their
links differ. The key has no hop index, so a retry or multipath model would need to add one.
</details>

<details><summary><b>8. What breaks at 500 drones?</b></summary>

The tick: 47.8 ms native at steady state against a 3 ms budget, about 16× over; 200 drones are about
3× over. The growth tracks the delivery trees, which scan every node for each node in each layer: 7.0
million link checks a tick at 500. Pairs grow as n² (125,250), and the station's regroup is O(S²) in
silent drones. Snapshots grow to 9.2–10.6 MB, so about 6 fit in the 64 MiB session budget. The remedy
is known (test the hop first or keep adjacency lists, skip unchanged regroups) and routed to M4 with
these figures as the baseline.
</details>

<details><summary><b>9. How does the station know a drone is silent, and why group silent drones by predicted links?</b></summary>

Only from heartbeats: a drone is heard while its newest heartbeat is at most 5 s old, counted from
its sent tick, and silent after. The station cannot see the links of drones it cannot hear, so it
groups them by the same model the engine uses, fed their last reported positions and the noise floor
instead of truth. That gives the operator "these four are probably together" without a leak.
`separately_cut_drones_share_a_group_by_their_reports_not_by_truth` proves the grouping reads
reports: two drones cut separately share a group because their reports say they could link.
</details>

<details><summary><b>10. Was the custody churn a bug, and why keep-station rather than a bigger margin?</b></summary>

Not a bug: the auction did what the spec says. Custodians hovered at their stay point while the
vehicle drove off, their bids decayed through the 1.155 band, and a drone flying the same way won;
the track's quality did not suffer, only its legibility. A bigger margin, more continuity or a
cooldown each cut churn, but each also delayed the tall ridge's early handoff, which wins on the same
small margin, and paired over 1,000 seeds each lost more seeds than it gained. Keep-station removes
the cause: transfers fell 70 %, custody rose slightly, and the tall ridge went 953 → 999. Its price is
that Ridge Handoff rarely hands off, so moment 2 becomes "hand off when you must".
</details>

<details><summary><b>11. Why can't Cut Off show the mast relaying?</b></summary>

Its partition is a scripted cut: it downs every link with exactly one end on the cut side, whatever
the antennas. So raising the mast changes nothing across it, and on the uncut side the 50-drone mesh
already relays everyone in at most 2 hops. On Cut Off the mast only reshapes routes (heartbeat p95
1.4 s up against 1.9 s off). Showing relay needs a physical partition: Far Valleys' terrain shadow
for the mast, and M2c's jammer partition for the climb.
</details>

<details><summary><b>12. Your headline says 4.9 s and 0.9 s on all 20 seeds. Why identical?</b></summary>

Because they are set by the schedule, not the radio. Heartbeats go out at 1 Hz on a phase by id, the
15 cut drones cover all ten phases, and the station's rule is "silent after 5 s": the drone heard
last, one tick before the cut, goes silent 4.9 s in. A lifted cut never touched the radio's up state,
so links return at once and every drone is heard on its next heartbeat, within 0.9 s. What varies by
seed, and what the gate also checks, is that no other drone falls silent for longer than 0.9 s.
</details>

<details><summary><b>13. What does the cut cost custody, honestly?</b></summary>

Inside the cut, over 20 paired seeds, custody averages 0.726 with it against 0.751 on the ideal
channel: −0.0244 with a standard error of 0.0081, about 3 SE. It is not universal: 8 of 20 seeds keep
more custody with the cut. Over the whole 720 s run the cost is −0.0052, which is why the headline
is the in-window figure. That is about 4.7× smaller, not the 6× that 120 s of 720 would give: about
a fifth of the whole-run cost (−0.0011) falls outside the window, most likely just after the heal,
since the cut and uncut arms are identical until the cut. On seed 1 custody recovers above 0.98
within 10 s of the heal, and starts recovering before it.
</details>

---

## 10. Try it

```bash
# The physics: reference values, the 30 m ridge, reciprocity, the budget table
cargo test -p skein-model -- radio

# The cache and the channel: stagger, hysteresis, cuts, components, trees, the shared loss
cargo test -p skein-engine -- links channel

# Cost and coverage (bench-links), natively, then in Node's WASM after parity has built the package
cargo build --release -p skein-cli
./target/release/skein bench-links --scenario scenarios/valley-watch.json --at-tick 3000
node tools/perf/bench-links.mjs scenarios/valley-watch.json

# Cut Off: the contact gate, a paired arm, and custody over time with its chart
./target/release/skein check-contact --scenario scenarios/cut-off.json --seeds 20
./target/release/skein check-custody --scenario scenarios/cut-off.json --seeds 20 --min 0 --cuts off
./target/release/skein custody-series --scenario scenarios/cut-off.json --seed 1 --out target/cut.json --svg target/cut.svg
node tools/metrics/arms.mjs --check
```

The web app loads any scenario by URL: `cd web && npm run wasm && npm run dev`, then open
`http://localhost:5190/?scenario=/cut-off.json&seed=1&at=360` for Cut Off a minute into its cut
(add `&lens=truth&comms=1` for the true links), or `?scenario=/far-valleys.json&seed=1&at=471` for Far
Valleys ten seconds before the mast rises at 481 s. `?at=` stays paused at its second, so the scene can be
read; Space plays on from it (watch the mast come up). §11 explains what you see.

```bash
# Far Valleys: the station's reach before and after the mast, and the gate across the raise
./target/release/skein coverage-map --scenario scenarios/far-valleys.json --out target/far-valleys-coverage.json
./target/release/skein check-mast --scenario scenarios/far-valleys.json --seeds 20
```

**Break the hysteresis on purpose.** In [`next_up`](../../crates/skein-engine/src/links.rs#L40),
compare against `radio.sinr_up_db()` in both branches, so a link goes down as soon as it falls below
13 dB. Run `cargo test -p skein-engine -- links`: four tests fail, among them
`a_link_comes_up_at_13_db_and_goes_down_below_11` and
`a_drone_link_in_the_band_keeps_its_last_state_across_refreshes`. Undo with
`git checkout -- crates/skein-engine/src/links.rs`.

**Do the ridge by hand.** Repeat §3.2 for a 30 m ridge 1 km from one end of the 5 km link
(d₁ = 1,000, d₂ = 4,000), and say whether the link closes.

---

## 11. What the operator sees

"What does the operator see of all that?":

> Only what the station knows. The Picture lens draws each drone from its last heartbeat at the
> station: heard drones in the friendly blue, silent ones in the same blue a tone darker, held where
> they were last heard, with a broken-ring badge and `LAST 0:42` in amber. Silent drones the model
> says can still reach each other are ringed together on the top-down map and counted, `15 OUT`. The strip reads
> `Mesh 35/50 · 1 group out`, amber after 30 s. Custody links and custody alerts come from the same
> engine function over the heartbeats the station heard, so a link means "the station heard this
> drone report holding this track". The Truth lens shows where the silent drones really are and
> the true radio links. Far Valleys shows the mast: a team the station cannot hear is heard again a
> second after the mast goes up.

### 11.1 The station's knowledge against truth

When the station stops hearing a drone, it has nothing newer to place it by. FLEET dead-reckons it
from its last heartbeat's sent tick for 5 s, then holds it at its `picture_position`, and the symbol
stays there until a heartbeat arrives; then it snaps to the reported position. Truth draws a ghost at
the true position, joined to the held symbol by an error line (U1, OD27). So the two lenses show "the
station's picture" and "what happened" side by side, and the cut-off drones carrying on show only in
Truth, as they should.

**A silent custodian's slot names no operator track and no station number.** Its last heartbeat said
"I hold slot D12·#3", in the drone's own track identity, at the position it reported then. Matching
that position against the operator picture now is a stale match: the vehicle has moved on, and
another track may be the nearer. The engine part's Task 12 review measured it: re-matched every tick,
1,926 silent rows over seeds 1–6 named a different vehicle's track. So the engine blanks the match
while the drone is silent, no web layer rebuilds one (Review Focus 1), and the card reads
`holding D12·#3`, the drone's own identity as last heard, under the banner
`Out of contact · last 1:00 — as last heard at the station`.

### 11.2 Two tones and a badge, not a ramp

The spec first asked silent drones to "age on the staleness ramp". The build draws two tones at a
constant hue instead (OD22, the M1.5c age ruling; U3): heard `--friendly` `#4da3ff`, silent
`--friendly-silent` `#4492e5`, each channel at 0.78 of its linear-light value, so the chromaticity
stays and only the tone drops. That step is small, 1.23:1 (relative luminance 0.3499 against
0.2744), and on purpose it is not the code. MIL-STD-1472H allows brightness coding with at most two
levels at least 2:1 apart (§5.17.26.2), and a friendly blue 2:1 darker would fall to about 2:1 on lit
terrain, under the 3:1 a symbol needs. The silent tone keeps 3.16:1. The meaning is carried by shape
and words: the NE no-contact badge, a ring broken at its upper right in the attention ink, and
`LAST 0:42`, aged from the heartbeat's reported tick. Amber stays a status (the badge, the words,
the Mesh readout) and never an identity, so no drone turns into an "amber thing" (OD22).

### 11.3 Why the outline uses the planning model's links

The station cannot see the links of drones it cannot hear. It groups silent drones by single linkage
on the same radio model the engine uses, fed their last reported positions and the noise floor
(spec §3.6): two silent drones share a group when the model predicts a two-way link between their
reports. `separately_cut_drones_share_a_group_by_their_reports_not_by_truth` proves the grouping
reads reports, not truth.

**The shape: beads, not a hull** (X1, the owner's choice, 2026-10-12). Task 7 first drew the padded
convex hull of each group. Cut Off's group, D36–D50, spans 6.5 × 7.2 km
([measurements](../perf/m2a-ui/measurements.md#figures-from-tasks-12c-to-13)), and its hull took in the
ground station and most of the heard fleet: the outline answered "which drones are out of contact?"
with "everything in here". The outline is now the union of 16 px discs round each member and its
badge (`groupOutlineGeometry.ts`): a tight group is one blob, a scattered one a string of beads, and
no edge crosses open ground. In OD26's scene the station stands 51.7 px outside the outline at
1600 × 900, and every member clears it by 15.75 px, the 16 px pad less a chord's sagitta
([five-second scene](../perf/m2a-ui/five-seconds-cut-off.md)). The outline never encloses the station,
but a heard drone flying within a pad of a member stands in that member's bead: D7, 13.7 m from D38,
14.9 px inside at 1600 × 900, and seven heard drones at 1366 × 630, where a pad covers more ground. The
design-lead allowed that, since no pad can leave such a drone out. In Truth with the Comms layer on, the outlines are not drawn:
`--link` and `--truth` are 1.9:1 apart, and an outline's edge would read as a link (ruling (c)). And
they are drawn only on the top-down tactical map, hidden in 3D and on a tilted map alike (the
controller's ruling on Task 13's review). The discs are ground geometry: under 3D's 55° perspective
they flattened into ellipses that crossed the members' symbols, and at 30° tilt (Cut Off seed 1,
T+06:00, near tier) they cross members' frames by up to 1.7 px and badges by up to 5.1 px, from the
squash plus the height offset, where top-down they clear frames by 3.2 px and badges by 10 px. Either
breaks the rule that no outline crosses a member's frame or badge. 3D and the tilted map keep the
badges, the `n OUT` label and the lists. Running the same disc union in screen pixels over the
projected marks would be exact in every mode and bring the outlines back to both; it is later work.

**The label never covers its own members** (Task 16, the close-out's design review, STOP 2). Each
member's cell box (its frame, its badge and their halo) is a hard obstacle for its group's label in
both placement passes, the cover pass's too, where an alert's name may otherwise lie over symbols.
Before covering anything, the label tries the other members on the stage as anchors: Task 12c's member
first, then by screen top, ties by id. With no place clear of them all it hides, counted as a hidden
alert. So where no outline is drawn, the badges the label counts stay in view beside it. Every capture
scene that places the label checks that it covers no member's box.

### 11.4 Custody links from one function

**Before M2a's UI part** the Picture lens drew custody links and drone activity from the drones' own
state: departure 5, a known leak since M1c. Now `Sim::custody_holders` reads the station's heard
fleet whose last heartbeat matched an operator track, and the LINK layer, the custody events and so
the custody alerts all come from it (U6). Two layers cannot disagree when they are one function. A
Rust test holds the LINK layer equal to CONTACT's held rows on every tick of the cut world, a silent
custodian linked to nothing.

**What a link promises** is restated: "the station heard this drone report holding this track in its
last heartbeat", not "this drone is holding this track now" (the controller's H-2 ruling). The match
is made at the report's tick: each operator track is moved back along its own velocity to when the
slot was reported, so a passing vehicle no longer takes the link between heartbeats.
- **The figures, Valley Watch seeds 1–3:** 440,692 link-ticks lie within 100 m of the slot each heartbeat reported,
  and none links a drone the station does not hear.
- **The gated figure is a consistency check.** `custody_quality` copies the match's own gate, so the count beyond 100 m
  is 0 by construction (the Step 6 autonomy review's m-3). The test is `#[ignore]`d, run in release at the close-out.
- **Against truth,** 2,022 link-ticks (0.46 %) join a neighbouring vehicle, 2,014 of them while the two vehicles are
  within 50 m of each other. That figure is reported, not gated
  ([measurements](../perf/m2a-ui/measurements.md#the-stations-custody-links-against-truth-custody_quality-c)).

**A departure from the literature** (n-1). The match moves only each track's mean back to the report's tick,
`p − v·dt`, and gates at a fixed 100 m, each drone taking its nearest track. Bar-Shalom's out-of-sequence retrodiction
(Bar-Shalom 2002; Bar-Shalom, Li and Kirubarajan 2001) would move the covariance back too, with a process-noise term,
for a chi-square gate that widens with `dt`. A heartbeat's held slot carries no covariance, so that gate would need an
assumed drone-side term; the match is presentation only.

**Two counts, kept apart on purpose.** The operator's log tells the operator what the station knows; the evaluator
measures what the team did.
- **The churn metrics** still read the drones' own wins (H-1), so every transfer counts, and Cut Off's committed churn
  and final digest did not move.
- **The log** (U10, as Task 15 restated it after the Step 6 autonomy review's I-1) names a custody take only from the
  station's own data.
  - **A take.** A drone is logged taking a track on the tick the station's custody picture first shows it holding that
    track's number, unless the change is a link move. The usual causes are the drone's own win once a heartbeat
    reports it, its custody carried onto a renumbered track, and a drone heard again. A few have another, such as a
    drone re-linked after the station's match lost it (the table's "other").
  - **Not a take: the station's own link move.** A report of the same slot re-matched onto another track still in the
    picture, whether or not a new heartbeat brought it. That is why D23's re-win at 11,107 on Valley Watch seed 1 is
    not logged: its new report named the slot its last one did and moved the match onto another live track. Had the
    match not moved, the station would have seen no change. A loss and a win again of the same slot between two
    heartbeats is never a take; a re-win onto another track's slot shows as a normal take.
  - **The previous holder** is the lowest drone the picture showed on the taker's very slot on the tick before, still
    holding it or let go. A drone heard again, or reporting for the first time, names none: its report says it holds
    the slot, not whom it took it from. A renumber names none either: the drone's custody carried onto the successor is
    continuity, not a handover.
- **Why Task 4's version leaked.** It took each entry from the drone's record at the drone's own estimate, and dropped
  it only for a drone the 5 s contact rule no longer heard. In Cut Off the 5 s lease lapses on the very tick the rule
  last hears a cut drone. So the log named 7, 5 and 6 takeovers on seeds 1–3 that no heartbeat ever reported, and every
  other entry a tick early.

| Run | Takes (transfers) | Causes | Drone transfers: same previous holder / none / a different drone |
|---|---|---|---|
| Valley Watch s1 | 219 (84) | 177 wins, 42 renumbers | 71 / 1 / 12 of 84 |
| Valley Watch (radio) s1 | 214 (73) | 175 wins, 39 renumbers | 60 / 0 / 12 of 72 |
| Cut Off s1 | 119 (48) | 111 wins, 4 renumbers, 4 regains | 41 / 5 / 7 of 53 |
| Cut Off s2 | 110 (32) | 93 wins, 14 renumbers, 2 regains, 1 other | 23 / 9 / 6 of 38 |
| Cut Off s3 | 104 (43) | 91 wins, 9 renumbers, 2 regains, 2 other | 32 / 18 / 9 of 59 |

The logged transfers are the drones' own, less those whose take names none (most of Cut Off's, a cut drone's take that
no report showed), plus the wins whose take names a holder the drone's record does not, where two drones reported the one
slot: Valley Watch (radio) s1's 73rd is D11's win of T022 at 9,789, taken from D5, which had reported that slot at 9,785
and still held it ([the traced cases](../perf/m2a-ui/measurements.md#the-previous-holder-against-the-drones-record)).

- **"None" is an honest reading:** a first report, a regain, or a cut drone's take that no report showed.
- **Fifteen "different drone" cases were traced, three per run.** Each is real double custody: two drones in custody
  of one slot, their own estimates of its track within 18 m. The station names the lower id; the record names the
  holder in the winner's claims.
- **Where the figures come from.** The causes and the three-way split come from a scratch probe that compares each take
  with the drones' own records. The soundness behind the table (no take unshown on its tick, none with a wrong
  previous holder) is `check_log`'s: a consistency check of the code's own rule, since it reads the same frame layers.
  The independent evidence is the red runs against the old rule, the pure unit cases and these traces
  ([measurements](../perf/m2a-ui/measurements.md#task-15-the-operators-log-names-custody-from-the-stations-data)).

### 11.5 A drone never heard

A drone the station has never heard has no position the station knows. Drawing it anywhere, its
launch point say, would invent one. The roster knows it exists, so it is counted in N (`Mesh 35/50`
counts the fleet) and listed as a `NO REPORT` row in Out of contact, with a roster card: its id,
class, fleet group and that group's policy, never a field of a drone record (OD28). Its row selects
without flying, the card's Center on and Footprint say "No position reported", and `F` says so too.
It is listed only once MESH counts it silent, past the run's first contact time, so the first second
of every run does not flash 50 `NO REPORT` rows. One function, `namesNeverHeard`, decides it for the
Mesh tooltip, the Drones list and Truth's ghosts.

### 11.6 The mast, and why a mesh hides it

Raising the station's antenna from 2 m to 90 m grows its direct reach from 54.0 % to 90.8 % of the
tile at 250 m AGL (§3.3, `bench-links.json`). Yet on Valley Watch (radio) the mast changes nothing the
operator sees: custody 0.8797 and mesh contact 0.99954 with it and without it (`arms.json`). A
50-drone mesh relays everyone in at most two hops, so a drone the station cannot reach directly is
heard through a teammate. The mast only shows where no teammate can bridge: Far Valleys' six drones,
alone in the station's radio shadow (OD38). They are heard at launch, fall silent as one group within
half a minute, read `Mesh 0/6 · 1 group out` until the raise at 481 s, and are heard again 1.0 s after it
on every one of 20 seeds. From the raise on the station hears 99.8 % of the team's drone-seconds,
against none with the mast down (`check-mast.json`).

### 11.7 The Comms layer, and the links it leaves out

The Comms layer (`C`, off by default) draws true links in Truth only. Healthy two-way links are not
drawn, or a 50-drone mesh would be about 1,200 lines. As the owner amended D25 (2026-10-12), a weak
two-way link is drawn whole only where one of its ends, the station among them, has no healthy
two-way link: where a drone hangs by a weak link. Otherwise it appears only at the selection, with
the selected drone's own links, the rest dimmed. One-way links draw with a chevron toward the end
that hears, dotted when weak. Scripted cut links draw only at the selection, broken, since a cut is
an exercise script, not physics (OD29). The lens bar counts what is not drawn,
`COMMS · 316 weak · 533 cut by script` on Cut Off seed 1 at T+06:00.

### 11.8 NEES and position error over the full association (OD39)

Out of the plan, the owner's ruling OD39 changed what the evaluator's NEES and position error measure (main spec §6.8).
M1 sampled only held vehicles, the pairs inside the track's own 3σ gate. That keeps the samples whose truth lies inside
the gate, so it cuts off the overconfident tail and biases NEES low: a filter can look consistent because its worst
moments were never sampled. Now both read the *full association*: every vehicle paired, one-to-one, with an operator track
whose position covariance is positive definite and whose nearest true vehicle it is, with no age or gate, the most pairs
and then the least total d²; position error split fresh and stale at 5 s, each with a p95 by bins; one tie rule; and a
non-finite sample skipped and counted. Every digest moved once, and the snapshot format went from 7 to 8 (the
[release note](../releases/m2a-ui.md#od39-nees-and-position-error-over-the-full-association)). Straight Road's gate reads
1.974 over 1,106 steady samples against its bound of 4.168, below its lower bound of 3.835 too, as its position NEES, 1.471,
is below 1.884: a conservative filter, its covariance larger than its errors, a side OD39 reports and does not gate; the
maneuvering class, 13.397, is reported, the IMM case.

**Why the nearest vehicle, and not a distance cutoff.** Without any condition, "the most pairs first" forces a complete
matching, and a duplicate track's displacement passes along a chain of neighbors: on Valley Watch (M0) seed 1 it paired
fresh tracks with vehicles up to 10 km away. The usual guard is a cutoff. GOSPA caps each pair's distance at c
(Rahmathullah, García-Fernández and Svensson 2017), and CLEAR MOT counts a correspondence only within a threshold T
(Bernardin and Stiefelhagen 2008). Both are covariance-free, which is what an evaluator of covariance consistency needs:
a gate on d² would discard exactly the overconfident samples NEES exists to count. But here no one distance separates
the pairs to refuse from those to keep. A forced link moves a track one neighbor over, so it is about as long as the
vehicles' spacing (98 m and 99 m at 100 m spacing in `a_duplicate_track_does_not_push_pairs_along_a_chain_of_neighbors`),
while a stale track coasting on its last estimate can lie far from its nearest vehicle (Valley Watch (M0) seed 1: 261
stale samples past 200 m, the farthest 563 m, `docs/metrics/valley-watch-m0.json`). A cutoff short enough to refuse the
forced links drops those stale pairs, and one long enough to keep them admits the forced links. The nearest-vehicle
condition asks the question that does separate them, which vehicle the track is nearest, and is just as free of the
covariance. Its cost is where vehicles pass close: on Crossing seed 1 it leaves 78 vehicle-ticks unpaired (0.33 %), 69
of them (0.29 %) the vehicle's own custody track
([measurements](../perf/m2a-ui/measurements.md#od39-what-the-nearest-vehicle-condition-drops-on-crossing)). Two more
limits: a p95 by bins is an upper bound, by up to the bin's width, and coincident vehicles' tracks all pair to the lower
id.

### 11.9 Limits of the UI part

- **Alert keys without group lineage** (Task 12). A silent group's alert is keyed by its anchor, the
  member with the newest heartbeat. The row re-annunciates when that anchor is heard while the others
  stay out; a fragment that splits off without the anchor opens a new row; and a freshly silent drone
  whose last report links into a long-silent group hides that group's row for up to 30 s. All three
  need a stable silent-group id the landed frame does not carry (to M2c or M2d).
- **The time-aligned match can still mislink** when a track is re-estimated between two heartbeats:
  constant-velocity back-prediction does not recover where it stood at the report. Valley Watch seed
  1, D48 and T010, ticks 3,148–3,152, is the measured case.
  - **A limit of the method, not a leak:** the match reads the station's data alone.
  - **How long it lasts.** Until the next heartbeat the station receives: a heartbeat period on the ideal channel, up
    to the contact time on the radio.
  - **The alerts.** It stays under the 10 s on-delay, so no alert fires, only while `radio.contact_s` is under 10 s
    (the Step 6 autonomy review's m-2).
  - **The log** names no take for it.
  - A trail-sample match is parked to M2d.
- **"n inside" under View as** counts the viewed drone alone (OD43; U15): a drone keeps no record of
  the heartbeats it hears.
- **A heard drone lags its record** by up to the contact time (on the radio, up to 5 s), so a handover
  shorter than that may never show.
- **The log's custody takes come from the station's picture** (§11.4).
  - **When a take is logged.** When its heartbeat arrives: a tick after the win on the ideal channel, later when a
    heartbeat is lost.
  - **What is never logged.** A take the station never hears of.
  - **The previous holder is the station's reading.** Where two drones reported one slot it names the lower id.
- **Guards in the log are world truth.** A heard drone's clearance guard in the log is world truth that no heartbeat
  carries. The station never learns of a guard before M2c's heartbeat guard flag, so the entry is not a report up to a
  heartbeat early. View as shows none until then.
- **Outlines only on the top-down map.** The outlines are drawn only on the top-down tactical map,
  hidden in 3D and on a tilted map alike (§11.3): at 30° tilt the discs cross members' frames by up to
  1.7 px and badges by up to 5.1 px, against 3.2 px and 10 px of clearance top-down. There a silent
  group is read from its badges, its `n OUT` label and the lists.
- **No shipped world draws a dense dimmed mesh** under the amended D25: Cut Off peaks at 4 weak one-way
  links drawn with nothing selected, at T+07:16
  ([measurements](../perf/m2a-ui/measurements.md#figures-from-tasks-12c-to-13)). The selected drone's
  full fan over a dimmed mesh is pinned by a unit test (`radioLinks.test.ts`), not by a scene.
- **The lens bar meets Map · 3D** below about 1,100 px wide (measured at 1,095 px, Truth with Comms on
  and the Drones list open).
- **M1's error lines measure 2.59:1 on lit terrain**, under design §4.1's 3:1 for non-text marks (the
  design batch's probe); not changed here.
- **A heard drone can draw under a silent holder.** One that takes over custody from a silent holder flies to the same
  vehicle: in OD26's scene D7, heard, draws under silent D38, 13.7 m away (`m2a-five-seconds-cut-off-1600`). It recurs
  in every contested world; a stacking rule is M7's.
- **The strip's message rate counts what the drones send**, not what the station hears, so it keeps counting silent
  drones' sends: a faint truth channel in every lens, older than M2a. A station-received rate is M2c's.

### 11.10 Questions on the UI part

<details><summary><b>14. Why does a silent custodian's card name its slot by the drone's own identity, and never by an operator track or station number?</b></summary>

Because naming an operator track would be a match the station cannot make honestly. The heartbeat
said "I hold D12·#3" at a position that is now stale; the vehicle has moved, and the nearest operator
track to that old position may be a different vehicle. Re-matched every tick, 1,926 silent rows over
seeds 1–6 named the wrong vehicle's track. So the engine blanks the match while the drone is silent,
the custody links give a silent drone no link, and the card says only what the station heard:
`holding D12·#3`, the drone's own identity as last heard, under "as last heard at the station".
</details>

<details><summary><b>15. Where could a stale match mislead an operator, and what stops it?</b></summary>

Two places. A silent drone's held slot matched against the moving picture: stopped by blanking the
match while silent, and pinned by the Rust test that holds the LINK layer equal to CONTACT's held rows
on every tick of the cut world. And a heard drone between heartbeats: its slot was reported at the
heartbeat's tick, but matched against the picture now, a passing vehicle could take the link. The
match now moves each operator track back along its own velocity to the report's tick. What remains is
a track re-estimated between heartbeats (D48 and T010, 3,148–3,152). It lasts until the next heartbeat the station
receives, a heartbeat period on the ideal channel and up to the contact time on the radio. So it stays under the 10 s
on-delay only while `radio.contact_s` is under 10 s. The log names no take for it, and a trail-sample match is M2d's.
</details>

<details><summary><b>16. Why is the Comms layer Truth-only in M2a?</b></summary>

Because the station does not know the links in M2a. It knows whom it hears, not who hears whom: that
needs each drone's neighbor table in its heartbeat, the radio observations that are M2's one
boundary change, landing in M2c (D1). Drawing true links in Picture would put world truth in the
operator's picture. So M2a draws them in Truth, in `--truth`; station-known links come later in
`--link`, and since the two inks are only 1.9:1 apart, a lens never draws both (F41).
</details>

<details><summary><b>17. Why does Far Valleys need a sparse geometry to show the mast?</b></summary>

Because a mesh hides the mast. The plan's layout put a heard team beside a shadowed one, but read
strictly (a link that came up holds down to −2 dB, so "no link" has to be judged there), no two-team
site on the tile passes, and the plan's candidate was bridged in the engine: 18 of 18 drones heard
before the raise, over Near–Far links at −1.5 to +1.0 dB, inside the hysteresis band. With any
teammate in reach, the shadowed drones are relayed and the mast changes nothing. So one 6-drone team
stands alone in the shadow (OD38; [`far-valleys-design.md`](../perf/m2a-ui/far-valleys-design.md)).
</details>

<details><summary><b>18. What may a card say about a drone the station has never heard?</b></summary>

Only roster facts: its id, its class, and the tasking the station knows from the scenario, its fleet
group and that group's policy. Never a field of a drone record, since the station has none, and no
position: Center on and Footprint are `aria-disabled` with "No position reported", the row selects
without flying, and `F` says so. Under the Picture lens's poison test a roster card shows nothing
from the drone's own state.
</details>

<details><summary><b>19. The log once dropped a drone's custody win only when the station no longer heard the drone. Why was that not enough, and what replaced it?</b></summary>

Because "heard" by the 5 s contact rule is not "reported".
- **The coincidence.** In Cut Off the custody lease and the contact time are both 5 s. So a cut drone sees its
  teammates' leases lapse, and takes their slots, on the very tick the station last counts it heard.
- **The result.** The filter kept those entries: 7, 5 and 6 on seeds 1–3, each a take no heartbeat ever reported. Every
  other entry also came a tick before its report.
- **What replaced it.** The log now diffs the station's own custody picture. A take is logged when the picture first
  shows the drone on that track's number, so it waits for the heartbeat.
- **The previous holder** comes from the same picture, the drone shown on the taker's very slot the tick before. A drone
  heard again names none, because its first report after the silence says it holds the slot, not whom it took it from.
  Nor does a renumber, the drone's custody carried onto its track's successor.
- **The cost.** A take is a tick late, or later when a heartbeat is lost, and a take the station never hears of is never
  logged. The evaluator keeps the drones' own wins, so the team's churn is still measured in full.
</details>

<details><summary><b>20. An alert's label may lie over symbols in the cover pass. Why may the `n OUT` label never lie over its own members?</b></summary>

Because it would hide what it counts. Where the outline is not drawn (3D, a tilted map, Truth with
Comms), the members' no-contact badges and the label are all that mark the group. The design review
found `15 OUT` over D48's whole symbol and over D44's badge, which broke the 3D ruling's premise that
3D "keeps the badges".
- **The rule.** A member's cell box is a hard obstacle for its own group's label in both passes. The
  cover pass may still lay the label over any other symbol, as it does for every alert.
- **The cost of no place.** The label first stands by another member on the stage. With no place
  clear of them all it hides and counts in `data-hidden-high` as a hidden alert, which the readability
  gate counts against its scene, rather than lying over the drones it names.
- **Why only its own group.** Another group's silent drone is coverable as any symbol, and is no
  anchor: a label beside it would read as naming drones it does not count (the unit test that keeps a
  second group out pins this).
</details>

<details><summary><b>21. Why does NEES now sample every vehicle, not only the held ones, and why with a nearest-vehicle condition rather than a distance cutoff, as GOSPA and CLEAR MOT use?</b></summary>

Because sampling only the held vehicles keeps only the samples whose truth lies inside the track's own 3σ gate, which
cuts off the overconfident tail: a filter can pass a consistency test because its worst moments were never sampled.
- **The full association** (OD39, main spec §6.8) pairs every vehicle with a track, one-to-one, with no age or gate, so
  the tail is counted. Straight Road's gate still passes on it: 1.974 over 1,106 steady samples, under 4.168.
- **Some condition is needed**, or "the most pairs first" pushes a duplicate track's displacement along a chain of
  neighbors, pairing fresh tracks with vehicles 10 km away on Valley Watch (M0).
- **A distance cutoff**, the GOSPA and CLEAR MOT practice, is covariance-free, as it must be: a gate on d² would discard
  the very samples NEES exists to count. But a forced link is about as long as the vehicles' spacing, while a stale
  track can lie hundreds of metres from its nearest vehicle (563 m on Valley Watch (M0)), so no one distance refuses the
  first and keeps the second.
- **The nearest vehicle** asks which vehicle the track is nearest, which is what separates them, and is covariance-free
  too. Its cost is at crossings: on Crossing seed 1, 78 vehicle-ticks (0.33 %) lose their pair.
</details>

<details><summary><b>22. Select T014 at the head of Cut Off seed 1 and seek back to T+06:00, before T014 existed. Why does the card still say T014, "not in the operator picture", while the map shows T006 lost?</b></summary>

Because a track selection is the operator track it was made on, and the operator's name for a track is its station number
(M1.5 design: "the station number, the operator's only track name"). Numbers are never reused; identities are.
- **The case.** D1·#13 enters the picture as T006 at tick 760 and is dropped at 3,299, its number retired. D25·#5 enters
  as T014 at 3,966, and at 4,204 T014 takes the lower reported identity, D1·#13, T006's (measured with
  `skein export-run`).
- **The old rule.** The selection was keyed by identity, followed through renames forward only, and the card named an
  absent identity by the number it last held at the tick shown. So a T014 selection read `T006` anywhere in
  [760, 4,204): T006's full card before 3,299, "T006 not in the picture" after it, even while T014 stood on the map as
  D25·#5. The naming rule is M1.5b's, over M1c's identity-keyed selection, so it predates M2a; Cut Off's silence, which
  drops and brings back identities, is what exposed it.
- **The rule now** (the controller's ruling on M2a Task 17). `select` pins the station number the identity holds at the
  tick shown. A merge that retires it moves it to the survivor's, going forward only, so a seek back never jumps the
  selection. One rule (`showsTrack`) finds the track holding that number at the time shown, under whatever identity, or
  none. The card, the ring, the focus dim, the list row, the custodian query, the HUD and the chevrons all read it, so the
  card and the map cannot name two tracks.
- **What stays by identity.** View as, whose tracks are the drone's own and number nothing; a numberless selection; and
  drones.
</details>

---

## 12. Further reading

- ITU-R P.525, *Calculation of free-space attenuation*; ITU-R P.526, *Propagation by diffraction*
  (the knife-edge J(ν), delta-Bullington and Deygout).
- M. Gudmundson, "Correlation model for shadow fading in mobile radio systems," *Electronics
  Letters*, 1991.
- R. Sun, D. W. Matolak, "Air–ground channel characterization for unmanned aircraft systems, part II:
  hilly and mountainous settings," *IEEE Trans. Vehicular Technology*, 2017.
- RFC 3626, *Optimized Link State Routing Protocol* (§14, link hysteresis).
- S. Ni, Y. Tseng, Y. Chen, J. Sheu, "The broadcast storm problem in a mobile ad hoc network,"
  MobiCom 1999.
- S. Kaul, R. Yates, M. Gruteser, "Real-time status: how often should one update?," INFOCOM 2012
  (Age of Information).
- H.-L. Choi, L. Brunet, J. P. How, "Consensus-based decentralized auctions for robust task
  allocation," *IEEE Trans. Robotics*, 2009 (CBBA, whose guarantees assume fixed bids).
- A. S. Rahmathullah, Á. F. García-Fernández, L. Svensson, "Generalized optimal sub-pattern assignment
  metric," FUSION 2017 (GOSPA, its cutoff c; §11.8).
- K. Bernardin, R. Stiefelhagen, "Evaluating multiple object tracking performance: the CLEAR MOT
  metrics," *EURASIP Journal on Image and Video Processing*, 2008 (the correspondence threshold; §11.8).

---

## Since this note

Since v0.3.2 a drone reads a teammate's claim by position, so every run is another run, and the
files this note cites were made again on that code
([design note](../specs/2026-11-24-identity-under-scarcity.md)).

| The note says | Where | The file says now | File | Last held at |
|---|---|---|---|---|
| Cut Off, inside the cut, custody with the cut less ideal: −0.0244 (SE 0.0081), 12 of 20 seeds lower and 8 keeping more; 0.726 against 0.751; −0.0052 over the whole run | §7's table; §9, question 13 | −0.0161 (SE 0.0041), 18 of 20 seeds lower and 2 higher; 0.745 against 0.762; −0.0038 over the whole run. Question 13's "about 3 SE", its 4.7× and its share outside the window were worked from the old figures | [`arms.json`](../perf/m2a/arms.json), `cut_off_20_seeds` | `27efb11`. From `6533a12` to `11197a7` the file read −0.0227 (SE 0.0079), 12 of 20 |
| Cut Off, seed 1: custody 0.917 before the cut, 0.774 at its lowest in it, 0.983 in the first 10 s after the heal | §7's table | 0.914, 0.748 and 0.990 | The same file, `cut_off_seed_1.around_the_cut` | `11197a7` |
| Valley Watch (radio), seed 1: 129,406 receptions lost | §7's table | 155,684. Mesh contact is 0.99954 and the most hops 2, as they were | The same file, `valley_watch_radio_seed_1.mast_up.channel` | `27efb11`; 165,913 from `6533a12` to `11197a7` |
| On Valley Watch (radio) custody is 0.8797 with the mast and without it | §11.6 | 0.8807 with it and without it, 5 vehicle-ticks of 144,000 apart (126,819 up, 126,814 off). Mesh contact is 0.99954 either way, as it was | The same file, `valley_watch_radio_seed_1` and `mast.reading` | `27efb11`; 0.8792 from `6533a12` to `11197a7` |
| On Cut Off the heartbeat's p95 is 1.4 s with the mast up against 1.9 s off | §9, question 11 | 1.3 s up against 1.9 s off | The same file, `cut_off_seed_1`: `picture_age.heartbeat.p95_s` of the cut's two arms | `27efb11`; 1.5 s up from `6533a12` to `11197a7` |
| Keep-station on Valley Watch, seeds 1–20: transfers 3,921 → 1,193, flips 268 → 36, chains 44 → 7, rapid 2,370 → 675, custody 0.8284 → 0.8330 | §2.4's table; §7's table; §9, question 10 | The pair is the rule's own before and after, and [`keep-station.json`](../perf/m2a/keep-station.json) still holds it. The same 20 seeds on the code as it is now: 1,155 transfers, 39 flips, 8 chains, 678 rapid, custody 0.8357 | [`custody.json`](../perf/m2b/custody.json): the seeds' `churn`, summed, and `mean` | `60c71d3`, in `keep-station.json` still |
| Cut Off seed 1: D1·#13 enters the picture as T006 at tick 760 and is dropped at 3,299; T014 enters at 3,966 and takes T006's identity at 4,204 | §11.10, question 22 | The case was that run's. Cut Off seed 1 loses no track now (`4a0041f`): its alert count reads no lost track and no downgraded drop, and the alert logs' lost track is seed 10's T013, dropped at 3,297 | [`c-alerts.json`](../perf/m1-5/c-alerts.json), Cut Off seed 1's `fromLost` and `downgraded`; `tools/fixtures/alert-logs.mjs` | `85e2c2e`, in `web/src/ui/fixtures/alert-logs.json`, whose lost track was seed 1's T006 to tick 3,299 |
