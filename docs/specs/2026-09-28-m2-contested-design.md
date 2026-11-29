# Skein — M2 Contested: design

Status: the design from the owner's decisions of 2026-09-27 and 2026-09-28 (§16(a)), written up for
review · 2026-09-28. Choices beyond those decisions are the writer's and are marked *proposed* or by
D-number. The owner confirmed all of them, D1–D29, on 2026-09-28; the reviews' refinements are applied
as controller rulings (§16(b)).

This spec builds on the system design, [`2026-09-24-skein-design.md`](2026-09-24-skein-design.md)
("main §n"), which stays binding: its content boundary (main §2), information boundary (main §4.2),
tick order (main §5.1), determinism (main §5.4), readability (main §9) and dependencies (main §10).
Every cited figure and citation comes from the M2 research memo (2026-09-27, repository at `5b42bd7`);
tuning values the memo does not give are the writer's proposals (§16(b), D5). **(scratch)** marks
throwaway-script results on the committed Valley of Fire tile and **(est.)** an estimate; both are
measured in the repository before a release note or README claims them. §18 gives the source legend.

## 1. Purpose and success

**Headline.** Autonomy resilience: the team keeps working when the network breaks. The radio model is
credible, not a physics showcase, and the operator view makes the degradation legible. The evidence
figure is custody over time on one seed, ideal channel against contested (§13).

**Demo moment: "jam, partition, relay, recover"** (Valley Watch (contested), §14):
1. A jammer switches on over part of the valley.
2. Links drop and the team splits.
3. Cut-off drones keep working on their last intent, while a new operator order shows as pending.
4. A drone repositions or climbs to relay, and the 90 m mast extends the station's reach.
5. The partition heals: the order lands, identities and duplicate custody reconcile, and custody
   recovers.

**Success.** In 10 seconds a reviewer sees drones fall out of contact and age on the map while the
rest keep working. In 2 minutes they see an order pend, a relay form and the order land, and learn
that the picture holds only what reached the station. In an interview the author can derive the link
budget, the knife-edge loss and burn-through, and say why the radios route, why anti-entropy heals and
where the model is simplified.

**What M2 resolves from M1** (M1c release note, "Carried forward"; roadmap):

| Carried item | Resolution | In |
|---|---|---|
| The Picture lens reads drone activity and custody links from drone state (M1c departure 5) | Heartbeats carry activity and the held slot; the Picture lens draws station knowledge only (§9) | M2a |
| Intent is broadcast only on change and never acknowledged | Version in heartbeats, anti-entropy re-sends, a 10 s station re-broadcast; `Received by N of M` | M2b |
| Identity collisions and duplicate custody | Position-carrying claims, originator authority, a report age gate | M2b |
| The custody-link residual | Re-measured and reported | M2b |
| High priority lost across identities; one-round lag after a station rename | High-priority entries carry the station's estimate and resolve by position | M2b |
| An advisory fixture guard | Enforced over every contract enum | M2b |

## 2. Scope and non-goals

**In scope:** §3–§9 (radio channel and mast, messaging, identity, jamming, relays, exercise control,
operator view) and the scenarios and evidence of §13–§14.

**Out of scope:** MAC and routing-protocol depth; spot and reactive jamming; a mobile jammer
(optional later); emitter localization and counter-jamming (§6.6); dedicated relay aircraft (M4);
WILCO and the autonomy dial (M3); consensus protocols (every datum has one writer, §4.1).

**Carried constraints.** The phone is best-effort: measured and reported, never gated, never a design
constraint (main §8.2, owner decision 2026-09-27); everything is sized for the laptop. Hosting and the
release presentation are M7. No new dependency (main §10): the release-note figure is SVG drawn
without a plotting library.

## 3. The radio channel

### 3.1 The radios route

Silvus, Persistent Systems and Doodle Labs radios form a self-forming layer-2/3 mesh, so the
application sees delivery to its whole connected component. Skein models this inside
`ChannelModel`: physics decides the links, and the channel delivers each message to every node in
the sender's component. Autonomy never forwards packets. It runs anti-entropy on durable state (§4.2,
§4.3), so partitions heal.

**"Within the tick."** A message sent in tick t is delivered in step 4 of tick t + 1, as on the ideal
channel, whatever its hop count: the multi-hop route completes inside one tick. Per-hop latency is
≤ 10 ms (Silvus 7 ms average at 20 MHz, possibly more at 5 MHz; Doodle Labs 1.5–10 ms), so ≤ 10 hops
fit in 100 ms; M2 scenarios span ≤ 5 hops (est.), which fits even at twice the latency. The evaluator
reports the largest hop count delivered; a case over 10 is reported, not modeled. Unicast follows the
delivery tree (§3.4).

**Two channels.** `IdealChannel` stays; the Valley Watch 0.80 gate and every ideal arm use it.
`channel: "ideal" | "radio"` selects per scenario; `valley-watch.json` keeps `ideal`. **Rejected:**
blind flooding (broadcast storms, Ni et al. 1999) and probabilistic gossip (bimodal delivery, Haas,
Halpern & Li 2006) put forwarding in decision code; OLSR multipoint relays (RFC 3626, RFC 7181) sit
below Skein's abstraction; delay-tolerant bundles (RFC 4838, RFC 9171) store perishable track data.

### 3.2 Propagation and link budget

Powers are in dBm, gains and losses in dB, and distances in m unless marked.

```
P_r  = P_t + G_t + G_r − L                                    received power          [dBm]
L    = FSPL + J(ν_max)                                        path loss               [dB]
FSPL = 20 log10(d_km) + 20 log10(f_MHz) + 32.44               ITU-R P.525; d slant    [dB]
h(x) = z_terrain(x) + d1·d2/(2·k·a) − z_ray(x)                k = 4/3, a = 6,371 km   [m]
ν    = h · √(2·(d1 + d2) / (λ·d1·d2))                         d1, d2 horizontal       [—]
J(ν) = 6.9 + 20 log10(√((ν − 0.1)² + 1) + ν − 0.1) for ν > −0.78, else 0   ITU-R P.526 [dB]
N    = −174 dBm/Hz + 10 log10(B_rx) + NF = −107 + 5 = −102    noise floor             [dBm]
SINR = P_r − NI,  NI = 10 log10(10^(N/10) + Σ_k 10^(J_k/10))  J_k in §6.2             [dB]
up   ⇔ SINR ≥ SINR_up = SNR_min + M = 3 + 10 = 13 (down below 11, §3.4)              [dB]
```

**Geometry.** FSPL uses the slant distance `d` between the antennas; ν uses the horizontal path length
`d1 + d2`, to match its horizontal `d1` and `d2` (the two differ by 17 % for a station link 500 m out
and 300 m up). The profile follows the horizontal path in 10 m steps at the nearest DEM sample,
endpoints excluded, and `z_ray` interpolates the antenna heights. `ν_max` is the largest ν on the
profile: one dominant knife-edge. The 2.4 GHz Fresnel radius is 12.5 m at the midpoint of 5 km and
17.7 m at 10 km, one or two DEM cells, so bilinear interpolation buys nothing. Earth bulge is 1.47 m at
the midpoint of 10 km. **Reference values** (unit tests): FSPL(1 km, 2,400 MHz) = 100.04 dB;
J(0) = 6.03 dB (grazing); a ridge 30 m above the ray at the midpoint of a 5 km link gives ν = 3.39 and
J = 23.5 dB, which breaks a drone link.

**Deterministic, with no shadowing.** Shadowing is correlated over tens to hundreds of meters
(Gudmundson 1991), so redrawing it per refresh would flicker links without cause; UAV air-to-ground
measurements over hilly terrain found path loss "close to free space", with Ricean fading (Sun &
Matolak 2017). **Per-packet error is the link model's only randomness.** An up hop with SINR `s` loses
a packet with probability `p(s) = p_edge · max(0, 1 − (s − SINR_up)/Δ)`, with `p_edge` = 0.10 and
Δ = 6 dB (*proposed*, D5): residual fading inside the margin, a modeling choice, not a vendor figure.
In the hysteresis band below 13 dB, p rises to at most 0.13.

| Link, no interference (P_r = −89 dBm) | Maximum path loss L_max | Free-space range |
|---|---|---|
| Drone to drone | 27 + 2 + 2 + 89 = 120 dB | 10 km |
| Drone to station (the weaker direction) | 27 + 2 + 6 + 89 = 124 dB | 16 km |
| Station to drone | 33 + 6 + 2 + 89 = 130 dB | 31.5 km |

On the ≈ 10 × 10 km tile, terrain and jamming decide connectivity, not range or the radio horizon: the
horizon, `4.12(√h1 + √h2)` km, is 71 km from a 2 m antenna to a drone at 250 m AGL (11.7 km between two
2 m antennas). Within 8 km, drone pairs have line of sight 98.80 % of the time at 250 m AGL, 86.31 %
at 150 m and 45.35 % at 60 m (`skein bench-links`' `agreement`, 200 random points on Valley Watch), so
terrain barely partitions drones at search altitude. The contest comes from jammer placement and
power, low custodians and the mast-off baseline.

### 3.3 Parameters and the mast

The defaults are representative figures, not a model of any vendor's radio. All are
scenario-overridable in a new `radio` section.

| Parameter | Drone (Group 1) | Ground station | Anchor |
|---|---|---|---|
| Band; bandwidth B_rx | 2.4 GHz (λ = 0.125 m); 5 MHz | same | Silvus, Doodle Labs, Persistent Systems (v) |
| Transmit power P_t | 27 dBm (0.5 W) | 33 dBm (2 W) | Doodle Labs 24–32 dBm (v); Silvus to 4–10 W (v); MPU5 at 0.955 W (v) |
| Antenna gain | 2 dBi omni | 6 dBi omni | Typical dipole or collinear |
| Noise floor N | −102 dBm | same | kTB at 5 MHz + 5 dB noise figure; Doodle Labs 4 dB (v) |
| Sensitivity, lowest rate | −99 dBm (SNR_min 3 dB) | same | Silvus −99 dBm at 5 MHz (v); Doodle Labs −93 dBm at 20 MHz (v) |
| Fade margin M | 10 dB | same | Engineering practice, 10–15 dB (not verified to a vendor page) |
| Antenna height | The drone's altitude | 2 m; 90 m on the mast | Elistair Orion HL, 90 m (s); Hoverfly, 200 ft (s) |
| Packet error p_edge, ramp Δ | 0.10, 6 dB | same | *Proposed* (D5) |
| Rate ladder (M2c) | 1.35 / 2.7 / 5.4 / 11.8 Mbps at SINR ≥ 3 / 10 / 17 / 24 dB | same | Doodle Labs MCS0 5.4 and MCS7 47.3 Mbps at 20 MHz, ÷ 4 (v); middle steps a doubling fit (*proposed*). Up hops (≥ 11 dB) never use the 1.35 rung, which only defines sensitivity |
| Measurement noise σ_m (M2c) | 2 dB | same | *Proposed* (D5) |

**The mast is the station's antenna height, not a node:** the tether carries power and data
(Elistair; Hoverfly with MPU5). The default is 90 m (Elistair Orion HL), where main §5.3 says "about
100 m". `mast: { height_m, up_at_s }` puts the antenna at 2 m before `up_at_s` and at `height_m` after;
without the section there is no mast. The height switches at once and the cache follows within one
refresh (2 s, §3.4); the climb is not modeled.

Share of Valley Watch's tile (the centres of its 100 m cells) with a closed two-way station link at
124 dB, by the model's loss (`skein bench-links`; `station_coverage_on_valley_watch_is_the_specs_table`):

| Station antenna | 2 m | 30 m | 60 m | 90 m | 100 m |
|---|---|---|---|---|---|
| Drones at 150 m AGL | 50.0 % | 57.4 % | 78.5 % | 82.2 % | 83.5 % |
| Drones at 250 m AGL | 54.0 % | 64.5 % | 88.0 % | 90.8 % | 91.3 % |

Earlier figures came from a scratch run with a bilinear 10 m profile, which reads 0.1–1.3 points higher
(most at antennas of 2–30 m); the model takes the nearest DEM sample (§3.2).

The gain is terrain clearance near the station, with diminishing returns above about 60 m. This is
*direct* coverage. In a routed mesh, a drone outside it stays connected to the station through any
teammate inside it. The mast therefore changes contact only where no teammate bridges the gap: a sparse team, or low
custodians in the station's radio shadow. The M2a demo is designed for that case (§14).

### 3.4 Link cache, components and delivery

**The link cache.** The nodes are the station (node 0) and drones 1..N; 51 nodes make 1,275 pairs,
each caching its reciprocal path loss L. Pair k (fixed order) is recomputed when
`(k + tick) mod S == 0`, with the stagger S = `refresh_s` / 0.1 s = 20 (a 2 s refresh, lever 1 of
§3.5): a twentieth of the pairs each tick, every pair every 2 s, all of them at `Sim::new`; L lags the
geometry by ≤ 2 s (≤ 40 m of travel). **Range culling:** a pair whose FSPL
alone exceeds L_max + 2 dB (the down threshold's loss, step 2) in its stronger direction skips the
profile and caches FSPL; it is down either way, and interference only lowers the threshold. The cache (~1,300 × 16 bytes) and each directed pair's up
state (for hysteresis) live in `SimState`, so snapshots, seek, digests and parity cover them;
jammer-to-node losses sit beside them on the same stagger, filled whole when a jammer is placed.

**Step 4 of each tick:**
1. Refresh the tenth of the cache that is due, from positions after step 2.
2. **Directed links:** `SINR_ij = EIRP_i − L_ij + G_j − NI_j`, with `NI_j` once per receiver per
   tick, so a pair needs only additions. A directed link comes **up** at SINR ≥ 13 dB and goes down
   below 11 dB: 2 dB of hysteresis, as in OLSR's link hysteresis (RFC 3626 §14), so a marginal link
   does not toggle with each refresh (*proposed*, D7). **M2a:** `NI_j = N`, and a pair is up when both
   directions are up (at the station, drone → station decides). **M2c:** `NI_j` includes jammers and
   links become asymmetric (§6.3).
3. **Link cuts:** `link_cuts: [{ nodes, from_s, to_s }]` downs, for the window, every link with
   exactly one endpoint in `nodes`: scripted partitions for tests and Cut Off, never live.
4. **Components:** BFS over two-way up links, neighbors in ascending id; each component is labeled by
   its lowest id, so the station's is 0.
5. **Delivery tree:** per sender with messages, a BFS from the sender gives each reachable node its hop
   count; its parent is, among its neighbors in the previous layer, the one with the highest SINR into
   it, ties to the lower id (*proposed*, D7). Hop counts stay minimal, and floods avoid long marginal
   hops.
6. **Per-packet error:** for message `(from, seq)` sent at tick t and receiver r,
   `u = unit(draw(seed, Stream::Channel, from, t, (seq << 32) | r))`; the hop into r succeeds when
   `u ≥ p(SINR_parent(r)→r)`, and **r receives the message when its hop and every hop above it
   succeed**, so a loss near the sender is shared downstream, as in a real flood. One draw per
   (message, receiver); no other stream shifts (main §5.4), so paired runs keep common random numbers.
7. **Inboxes** are sorted by `(sent_tick, from, seq)`, whatever the path.

### 3.5 `bench-links` before the model is locked

`skein bench-links` extends `skein bench-los` (4.04 µs per pair at 5 km, M0). It reports µs per pair,
native and in Node's WASM, for binary line of sight (the M0 half-cell march), the knife-edge on that
march and the knife-edge on the 10 m nearest-sample profile; the full-round and per-tick stagger cost
on Valley Watch (radio); how often line of sight and the knife-edge disagree (0.21 % of pairs at
250 m AGL, 0.77 % at 150 m, 1.44 % at 60 m: `bench-links`' `agreement`); station coverage at 150 and
250 m AGL for antennas of 2–100 m; and a jammer probe (footprint and longest closable link) at 250 m
and 400 m AGL, the relay and climb altitude.

**Decision rule.** The knife-edge is locked when its per-tick refresh costs ≤ 0.4 ms in Node's WASM
(**(est.)** 1–2 µs per pair, 0.1–0.2 ms per tick native). If it misses, levers that keep the model are
tried in order: a 2 s refresh (a stagger of 20), then a 20 m profile step, then a tighter range cull.
The owner is asked only if none reaches 0.4 ms; binary line of sight costs the same as the knife-edge
(the M0 march measured 4.04 µs per pair), so it is a fidelity choice, not a cost fallback, taken only if
the owner prefers cliff edges (*proposed*, D16). The knife-edge earns its place though it barely
changes connectivity: it costs the same (98 % of pairs have line of sight, so the binary test's early
exit rarely fires), it grades margins at ridge edges, and a ground jammer reaches over crests at
small ν.

**Measured, and the lock** (`docs/perf/m2a/bench-links.json` and `bench-links-wasm.json`: Valley Watch
at tick 3000, 51 nodes and 1,275 pairs, the median of five guarded runs each). The 10 m profile costs
1.93 µs per pair native and 3.16 µs in Node's WASM: 0.402 ms per tick at a 1 s refresh in WASM, just
over the bar, and 0.201 ms at 2 s. Lever 1 holds, so `refresh_s` is 2. Binary line of sight on the
half-cell march costs 5.05 µs per pair native and 5.69 µs in WASM, the knife-edge on that march 6.63
and 7.83 µs, and the 20 m profile 1.00 and 1.71 µs. No pair on Valley Watch's tile is culled, so
lever 3 changes nothing there.

### 3.6 One model, three kinds of knowledge; tick order; simplifications

**One model, three kinds of knowledge.** The link budget, the profile and `J(ν)` are pure functions in
`skein-model::radio` over the public `Terrain`, antenna positions, radio parameters and a receiver NI.
The engine's `RadioChannel` passes truth positions and true jammers; the station's grouping of silent
drones (§9) passes last reported positions and the noise floor; the station's relay planner (§7.2)
passes last reported positions and measured levels. Only the engine ever passes truth.

| Step (main §5.1) | M2 addition |
|---|---|
| 1 | Exercise inputs act on the world (§8); scripted events due now (jammer windows, link cuts, the mast) take effect; operator inputs go to the station as before |
| 4 | §3.4. From M2c: capacity admission (§4.4) before the draws, and radio observations for step 5 (§6.4) |
| 6–7 | The engine stamps each outgoing message with `(from, seq)` from per-node counters in `SimState` |
| 7 | The station groups silent drones (M2a), keeps the interference grid (M2c) and plans relays (M2d) |
| 8 | The evaluator adds the communication metrics (§13) |

**New cadences:** link refresh 1 Hz staggered and a station heartbeat 1 Hz (M2a); coverage slices
1 Hz and a station intent re-broadcast every 10 s (M2b); radio measurements 1 Hz staggered by id
(M2c); the station's grouping of cut-off drones every 5 s, planner runs on the standing-plan
triggers, spread over ticks, and helper release at most every 10 s (M2d).

**Simplifications** (release notes and M7's "About the model"): no shadowing and no fading beyond the
packet-error ramp; no MAC, one airtime budget per component using the whole tick; min-hop routing with
the best-SINR parent in each hop layer; routing with one tick of latency; static barrage jammers only;
one-way receptions only from a message's original sender; a measured interference region that is
altitude-agnostic (levels measured at one height stand for all); no mast climb.

| Piece | M2 choice | Stronger option | Upgrade when |
|---|---|---|---|
| Propagation | Single knife-edge + free space + bulge | P.526 delta-Bullington (the core of P.1812 and P.452), or Deygout over three edges | Partitions hinge on multi-ridge paths, and `bench-links` allows 2–3× the cost (est.) |
| Relay placement | Minimum-relay widest-path BFS on a coarse corridor lattice (§7.2) | Burdakov et al.'s full planner; λ2 connectivity control (Zavlanos & Pappas 2007) | Chains over 3 relays, or several stranded groups at once |

## 4. Messaging and durability

### 4.1 Identity, writers and classes

Every message carries `(from, seq)`, with `seq` from a per-node `u32` counter in `SimState`; inboxes
on both channels sort by `(sent_tick, from, seq)`, so the ideal channel's order changes once, at M2a.
Each datum has one writer: the station writes intent, each drone its own claims, heartbeats and
observations. A scalar version per writer is a version vector restricted to what exists, so no vector
clocks are needed; the one multi-writer object, track identity, is resolved by fusion (§5).

| Class | Payloads | Rate | Durability | Shed order (§4.4) | M2 change |
|---|---|---|---|---|---|
| Intent | `Intent` | On change + anti-entropy | Durable, versioned | Last | §4.2 |
| Coordination | `Allocation`; `RelayPlan` (M2d) | 1 Hz; 5 s | Lease-bounded (5 s; 15 s) | 2nd last | Claims carry the track's position (§5.2) |
| Reports | `TrackReport` | 2 Hz, custodians | **Perishable**: never stored or forwarded | 3rd | Dropped when the measurement is > 2 s old (§5.4) |
| Heartbeat | `Heartbeat` | 1 Hz | Perishable, latest wins | 4th | New fields (below) |
| Coverage | `Coverage`, `CoverageSlice` | 1 Hz each | Durable, max-merge | First | Anti-entropy slice (§4.3) |

M0's `PatrolArea` (patrol scenarios only) keeps its M0 behavior, is shed with intent, and gains no
anti-entropy in M2.

**Heartbeat fields:** M2a adds `activity`, `held` (the slot held or handed over, the track's
position, a handover flag) and `heard_station` (the tick of the latest message from node 0); M2b adds
`intent_version`; M2c adds `noise_dbm` (§6.4), `jammed` and `neighbors` heard within 5 s with received
power; M2d adds the `Relay` activity, a `climbed` flag and `value`, the current task's score (§7.4).
The heartbeat also carries `guarded`: whether the drone's own terrain guard acted since its previous
heartbeat (amended 2026-11-21: built with `intent_version`, `climbed` and `value` in the heal slice,
and missing from this list).
That is about 150 B, plus up to ~250 B of neighbors from M2c (est.). From M2a the station also
heartbeats at 1 Hz, so a connected drone's `heard_station` is at most about 1 s old (*proposed*, D4).

**Load.** Today 3.52 messages and 478.97 B per drone-second (Valley Watch, seed 1), about 190 kbit/s
for the fleet; M2 raises it to about 0.6 Mbit/s (est.), 0.1 Mbit/s of it neighbor lists. That is
small against healthy mesh rates (1–20 Mbps), not against the jammed ladder (§4.4).

### 4.2 Intent anti-entropy and receipt

**What a version counts** (*proposed*, D21). The station bumps the intent version only for an
operator-applied change, or when high priority ends because the picture dropped the track (that
changes the order). Station renames and refreshed estimates never bump it: they ride under the same
version with a `refresh_tick`, and `Received by` counts versions only. (M1's station bumps on any
difference; M2b changes that.)

A drone keeps the newest station-authored intent version it hears from any sender (M1 took intent
from node 0 only). **Re-send:** a holder of version v that hears a heartbeat advertising an older
version re-broadcasts v at its next heartbeat phase (`on_phase(10)`, staggered by id), unless an
`Intent` of version ≥ v sent within 5 s reaches it first, and at most once per 5 s per version
(*proposed*, D5); so at most the ~5 drones sharing a phase send together.

**Backoff for deaf drones** (D17). A jammed, deaf drone's stale heartbeats would otherwise draw a
top-priority flood every 5 s that it cannot hear, and a per-holder count would not stop it: each phase
slot would spend its copies in turn. So holders count **bursts heard**. A burst is the copies of v sent
in one tick; it carries at most the ~5 holders that share a phase, since same-tick senders cannot hear
each other first.
- **State.** It is kept per (stale advertiser a, version v), so a new operator version starts afresh.
  Every holder remembers the `sent_tick`s of the copies of v it has heard, from any holder, its own
  included. A burst counts against every stale advertiser it answers.
- **Allowance.** A holder counts the bursts since a's reported `heard_station`, so a holder that
  arrives mid-cycle agrees with the rest. Cycle 0 allows two bursts. All holders, having heard the same
  bursts, then back off together: 30 s after the cycle's last burst, cycle 1 allows one burst; 60 s
  after that, cycle 2 allows one; the wait doubles each cycle. A holder that lost every copy of a burst
  to packet error counts one burst fewer and may add one; each such miss adds at most one burst.
- **Reset.** The state for (a, v) resets when a's heartbeat shows a `heard_station` newer than the last
  burst heard.
- **The station** never re-sends on a stale heartbeat. Its only intent sends are on change and the
  10 s re-broadcast, which neither counts nor backs off: it is the floor.

**Station re-broadcast** every 10 s, carrying refreshed high-priority estimates (§5.3); a receiver
takes a same-version copy whose refresh tick is newer.

**Receipt.** Heartbeat versions tell the station who holds each order: a reference C2 task model's
STATUS_MACHINE_RECEIPT ("the task has been received"), learned over the mesh. The operator sees the
order card's chips, `AT STATION` → `RECEIVED 31/50` → `DONE` (§9; M1.5 design §4.10); a WILCO-like
state is M3.

**Design bound after a heal.** A stale heartbeat reaches a holder within 1 s, its phase comes within
1 s and delivery takes one tick: about 2.1 s. A drone that was deaf needs about 1 s more to hear the
station and advertise a fresh `heard_station` before its backoff resets, so about 3.1 s. A lost copy is
retried after 5 s, and the 10 s re-broadcast bounds the rest: about 12 s. The bound assumes at most
two consecutive losses per (drone, version) and no shedding; §13 gates delivery from its baseline and
reports the bound (D18).

### 4.3 Coverage anti-entropy

Deltas (cells observed this tick) cannot heal a partition, so each drone also sends a `CoverageSlice`
once a second: a contiguous run of 1/60 of its grid with each cell's last-observed tick as a `u32`.
Valley Watch's 10,609 cells give 177-cell slices, about 700 B (est.). Each drone sends slice
`(second + id) mod 60`: ids 1–50 cover 50 consecutive slices a second and each later second adds one,
so the fleet covers the grid in 11 s. The merge is the existing
idempotent, order-free maximum (main §6.4).

### 4.4 Capacity (M2c)

Each connected component shares one airtime budget: the whole 100 ms tick (on a 10 km tile most nodes
contend for one channel; MAC overhead is not modeled). A message of b bytes (the postcard size already
counted) costs `Σ_x 8·b / r_x` over its transmitters x, where `r_x` is the ladder rate (§3.3) of x's
weakest child hop: for a broadcast, the sender and each node with children in its delivery tree; for a
unicast, the nodes on its path except the destination. Up hops run at ≥ 2.7 Mbps. Admission walks the
messages in (class priority, `sent_tick`, `from`, `seq`) order and admits each one that still fits, so
a smaller later message can use the remainder; the rest are **shed**, dropped for every receiver and
counted per class (*proposed*, D22). Queues are not modeled. **(est.)** A healthy 50-node component
spends about 20 ms per tick; a jammed one (2.7 Mbps hops, five transmitters per flood) nears the
budget, and coverage sheds first. Whether it binds is reported.

### 4.5 The fixture guard (M2b)

For every enum crossing the engine boundary (`Payload`, `OperatorInput`, `ExerciseInput` from M2c,
the activity codes with M2d's `Relay`, the frame's style codes), a test maps each variant to an index
through an exhaustive `match` and asserts that the generated fixture samples cover
`0..VARIANT_COUNT`. A new variant fails to compile until mapped, and fails the test until sampled.

## 5. Identity and references

### 5.1 The problem

Over Valley Watch seeds 1–3, M1b measured 24 duplicate-custody episodes longer than 30 s, counted on
slot 0 only (§13's measure takes every slot index), the longest 552 s; 98.6 % of their vehicle-ticks
were cross-node identity collisions, one `(origin, seq)` naming different vehicles at different
nodes (M1b study note §6). Claims name slots by identity, so the auction sees two slots on one
vehicle. A partition creates collisions by construction, because each side names new tracks by
itself.

### 5.2 Position-carrying claims

A `Claim` gains `pos`, the claimant's estimate of the track's position at the claim's `tick` (+16 B).
Each round, a receiver resolves every known claim to a local track by gated association **at the
claim's own tick** (D20):
- **Comparison tick.** The local track's position is extrapolated back to the claim's tick along its
  velocity. Its covariance is the linear map's plus process noise over |Δt|. σ_c then covers only the
  claimant's error, not the claim's age (claims can be up to the 5 s lease old): σ_c ≈ 20 m
  (*proposed*, D5), a gate radius of about 86 m around a tight local track.
- **Cost:** the squared Mahalanobis distance d², with `S = P_local,pos + σ_c²·I`, plus 4.0 in d² units
  when the claim's identity differs from the local track's. Identity is thus evidence between
  near-coincident vehicles, but position wins beyond about 40 m at σ_c = 20 m.
- **Gate:** d² ≤ `identity_gate` (18.42, chi-square with 2 degrees of freedom at 99.99 %).
- **Resolution:** each claim resolves independently to its lowest-cost gated local track, ties to the
  lower identity. Several claims may resolve to one track: that is how two custodians of one vehicle
  under different identities meet, contend for one slot, and leave the higher bid (ties to the lower
  id). One-to-one assignment stays only for high-priority entries (§5.3), which name distinct
  vehicles.
- **Leftovers:** a claim that resolves to nothing stays under its identity, as in M1.

The evaluator reports misresolutions (false merges) against truth.

### 5.3 High-priority references

Each `MissionIntent.high` entry carries the station's estimate: identity, state `[e, n, ve, vn]`,
covariance and tick, about 130 B, refreshed under the same version (§4.2). A drone predicts the entry
to its own tick and resolves the entries with the same gate and d² cost, using `S = P_entry + P_local`,
by the existing one-to-one optimal assignment (Kuhn 1955). The
binding then follows the drone's own renames until a newer copy arrives. This retires two M1c limits:
high priority lost across identities, and the one-round lag after a station rename.

### 5.4 Originator authority and report age

**Originator authority.** Identity `(o, s)` belongs to node o, as tactical data links give reporting
responsibility to one unit (Link 16 "R2"†). Suppose node r receives a report *from o itself* carrying
`(o, s)`, and r's own `(o, s)` falls outside the identity gate. Then r's track yields: it takes a fresh
private identity, and the report associates by position. The collided identity stops circulating.
Reports from other sources keep M1b's rules: gate first, a private identity yields, and the lower of
two public identities wins.

**Report age.** A report whose `meas_tick` is more than `report_max_age_s` = 2 s (*proposed*, D28;
the memo's "~2 s") old at receipt is dropped and neither starts nor updates a track. In M2 the gate never fires: custodians report only
tracks with a fresh own detection, and nothing queues or forwards. It is kept as defence in depth for
later milestones that queue or forward, and is unit-tested with a hand-built message (*proposed*,
D14). Covariance Intersection is consistent for any unknown cross-correlation (Julier & Uhlmann 1997),
so a delayed report predicted forward is safe, only less informative; out-of-sequence retrodiction
(Bar-Shalom 2002) serves measurements into one filter, not fused tracks. Rejected: gossiped alias sets
(wrong merges are permanent). JPDA and MHT stay behind main §6.10's trigger.

## 6. Jamming

### 6.1 The jammer

Jamming is static **barrage**: power spreads over a band B_j, and a 5 MHz channel takes B_rx/B_j of
it. Spot jamming is 12 dB more efficient, but real radios evade it (Silvus interference avoidance,
Doodle Labs' spectrum scanner), and modeling that evasion is scope creep; reactive jamming needs a MAC
model. **Defaults:** a site on the tile, 2 m above ground; power 10 W (40 dBm), bounded to (0, 100] W;
gain 3 dBi; band 80 MHz (the ISM band is 83.5 MHz), so −12.0 dB in-channel; a schedule
`on: [[start_s, end_s], …]`. At most 4 jammers exist at once, counting scripted ones (in or out of
their windows) and placed ones not yet lifted (§8; *proposed*, D26). Lifting a scripted jammer removes
it for the rest of the run: it does not return at its next window and no longer counts toward the
four. The jammer types live in `skein-engine`, so
`skein-autonomy` cannot name them (`check_boundary.py`).

### 6.2 Interference and burn-through

```
J_r   = P_j + G_j − 10 log10(B_j/B_rx) − L(jammer → r) + G_r                    [dBm]
ΔEIRP = (P_j + G_j − 10 log10(B_j/B_rx)) − EIRP_s                               [dB]
Burn-through (free space, J ≫ N):  d_link ≤ d_jam · 10^(−(SINR_up + ΔEIRP)/20)  [m]
```

`L(jammer → r)` uses the same cached link code, terrain included. With the defaults, the jammer's
in-channel EIRP is 40 + 3 − 12 = 31 dBm against a drone's 29 dBm. So ΔEIRP = 2 dB, and a drone link
into a receiver at d_jam from the jammer comes up while `d_link ≤ 0.18 · d_jam` and, once up, stays up
to 0.22 · d_jam (the 11 dB down threshold, §3.4). Short hops burn through, which is why relay chains
matter under jamming. The J/S concept comes from NAWCWD TP 8347
§4-7 and §4-8, a radar handbook; this is its one-way communications form.

**(scratch)** A 10 W, 3 dBi jammer 2 m above ground, drones at 250 m AGL:

| Site | Tile raised ≥ 6 dB | Longest closable link < 1 km | < 2 km | Median NI |
|---|---|---|---|---|
| Valley floor, 1.5 km east of the station | 30.7 % | 25.6 % | 27.0 % | −101.3 dBm |
| Highest ridge point (south edge) | 98.3 % | 44.6 % | 98.0 % | −82.7 dBm |

Terrain masking makes placement the dominant control. A ridge-top 10 W jammer is likely too strong for
a demo, while a valley jammer leaves a contested pocket.

### 6.3 Asymmetric links (M2c)

Jamming acts at receivers, so links become directed. **Routing uses only two-way links,** as OLSR's
link sensing does (RFC 7181): components form as in §3.4. **One-way receptions:** a node outside the
sender's component that hears the sender *directly* receives the message, one hop, drawn with that
hop's error, never forwarded, at no extra airtime (forwarders' transmissions are not delivered
one-way, a stated simplification; *proposed*, D3).

So a custodian near the jammer hears nothing, while the station on its mast still hears it directly:
its reports get out while its orders pend, and the model produces this by itself. The station sees a
drone that is heard but **deaf** (`heard_station` more than 10 s old; *proposed*, D27; §7.2 defines
both terms) and marks it comms-degraded (§9).
Station → drone also closes to 130 dB against drone → station's 124 dB, so from M2c drones in that
band hear the station directly.

### 6.4 Radio observations and jam classification (M2c)

**Radio observations** (the boundary change of §10). The radio is a sensor: Silvus sells a "MANET
Spectrum Analyzer" and Doodle Labs has a built-in spectrum scanner. Step 4 gives every node, the
station included:
- **its own NI level** once a second (at `(tick + id) mod 10 == 0`), as `NI_r + σ_m·n`, with n a
  standard normal from `rng::normal` on `Stream::RadioMeasure` keyed `(node, tick, i)` with i = 0, 1;
- **a neighbor table**, kept by the engine as a link-layer neighbor table is kept: every neighbor whose
  directed link to this node was up while that neighbor transmitted (as sender or forwarder) within
  the last 5 s, with its last received power (`P_r + σ_m·n`, i = 2 + 2k and 3 + 2k for neighbor id k)
  and last-heard tick. One-way receptions count; per-packet error is not applied to the table. This
  refines the owner's "for packets actually received" to what a link layer sees (*proposed*, D29).

**Jam classification.** No single statistic separates jamming from a poor link; Xu, Trappe, Zhang &
Wood (2005) use "signal strength measurements as a reactive consistency check for poor packet delivery
ratios". A drone's **robust level** is the minimum of its last three measurements. It classifies
itself **jammed** when its robust level is ≥ 6 dB above its quiet baseline (its radio's nominal noise
floor, an own type parameter, −102 dBm; nothing else raises the floor in M2) **and** its heartbeat
delivery ratio is below 0.5 (heartbeats received in the last 10 s over 10 × the distinct senders heard
in the 10 s before; hearing nothing for 3 s after hearing someone counts as 0) (*proposed*, D5). The
heartbeat's `noise_dbm` is the robust level rounded to 1 dB (D19). At σ_m = 2 dB a single quiet
measurement exceeds the floor by 6 dB with probability 0.135 %; the robust level does so with
probability 2.5 × 10⁻⁹, or 2.6 × 10⁻⁸ after rounding. The classification rides in the heartbeat and
drives only the comms-degraded modifier.

### 6.5 The measured interference region

The station keeps a 500 m grid (21 × 21 cells; *proposed*, D5). Each cell keeps the maximum
`noise_dbm` whose oldest contributing measurement is within the last 60 s, from heartbeats at the
drones' reported positions, and is **raised** while that maximum, as rounded, is ≥ N + 6 dB. The
heartbeat carries `window_start_tick`, the oldest of its three contributing measurements; its
send tick remains separate provenance. At 1 Hz the report normally remains eligible for 58 s after
its newest measurement. **Integration clarification, 2026-10-02:** retention starts at that actual oldest
observation, rather than the heartbeat's send tick. This prevents a single quiet outlier after two
elevated measurements from extending the region past D24's strict 60 s quiet interval; no source
knowledge enters the station's expiry rule and the gate gains no grace period. **Owner reaffirmation,
2026-10-16:** keep this rule after the two seeds that missed the original quiet-region check by
0.8–0.9 s; the roadmap records the decision and its reason. Because `noise_dbm` is the robust
level, noise alone raises a cell about 0.005 times an hour for 50 drones. The Picture lens draws the
raised cells' union as a hatched outline labeled **"Interference (measured)"**; unsampled ground stays
blank, since the region is where drones measured, not a prediction.

The Truth lens adds each jammer's ghost and its true footprint **at 250 m AGL**: the 500 m cells where
that jammer alone raises NI by ≥ 6 dB for a receiver at that height, computed as presentation when a
jammer changes. Drones measure at 150–400 m, and 100 m of receiver height can move a ridge's
diffraction edge by kilometers, so a correct measurement can raise a cell outside the 250 m footprint.
The region gate (§13, D24) therefore checks each raised cell against the true noise rise at the
reporting drone's own position and altitude, and reports the comparison with the 250 m footprint. The
region is altitude-agnostic (§3.6); the relay planner adds a margin for that (§7.2).

### 6.6 The content boundary

Skein measures *where comms are degraded*: sensing for avoidance and supervision. It **never estimates
an emitter's position**, because localizing an adversary emitter reads as targeting. No planner, view
or metric computes a jammer's site; the planner uses only levels drones measured where they flew.
There is no counter-jamming, no effector and no model of effects on the jammer. The true site appears
only in the Truth lens and in the exercise panel's own list.

## 7. Relays

### 7.1 Relays as auction tasks

Relays are tasks in the existing custody auction, after "CBBA with Relays" (Ponda et al. 2012), so
they reuse its leases, hysteresis, decision records and "Why?". Rejected: λ2 connectivity control
(Zavlanos & Pappas 2007), which assumes disk links, constrains custody positioning all the time and is
hard to explain in "Why?"; and a dedicated relay role, which wastes drones on healthy links (dedicated
relay aircraft are M4).

A `RelayTask { id, slot, group, members, point, agl }` (§7.2) means: fly to `point` at 400 m AGL (the top
of the band) and hold; its holder's activity is `Relay`. A claim now names a task, a custody slot or a relay task. The bid is
`relay_weight × f × travel × (1 + continuity + bridge)`: `relay_weight` = 1.0 (*proposed*, D5), equal
to a normal-priority slot and **fixed in M2** (M3's autonomy dial makes it tunable); f is the task's decay
factor (1, falling to 0 once released, §7.3), which enters every bid for it, the holder's included, so
a decaying task is outbid rather than dropped; `travel` and `continuity` are the custody factors;
`bridge` = 0.25 for a drone the station lists as a bridge (*proposed*, D5: five times the 0.05
continuity, so displacing a bridge custodian takes about a 1.4× bid). Custodians' continuity keeps them
on their slots, so relays come mostly from searchers. Decision records gain the relay option and the
reasons `RelayWon`, `Climbed` and `Bridge`.

### 7.2 The chain planner (station)

Only the connected side can reach the station, so the station generates tasks, as the single writer
of `RelayPlan` (D8). Two terms are used exactly as defined here, from the station's knowledge:
- **Heard:** the station holds a heartbeat from the drone sent within the last 5 s: at tick t,
  t − s ≤ 50 ticks, where s is the tick at which the drone sent the newest heartbeat the station has
  received from it (every message carries its sent tick, §4.1). A drone from which the station has
  received no heartbeat is silent. The HUD's `Mesh` figure and the Picture lens's silent tone and badge
  (U3) use it; a drone that is not heard is *silent* (owner ruling OD39, 2026-10-03).
- **Reconnected:** heard, with a `heard_station` within 10 s. A drone that is not reconnected is **cut
  off**: silent, or *deaf* (heard, but its `heard_station` is more than 10 s old; D27).

The station's **two-way component** is the set of nodes it reaches over the station-known graph of
two-way links (§7.3).

**Groups and their ids** (D8, refined). Every 5 s the station groups the cut-off drones, silent and
deaf alike, by §9's single-linkage predicate over their last reported positions. This grouping differs
from §9's display grouping, which covers silent drones only. Ids are inherited so that plans survive
renames:
- Ids go by member overlap with the previous grouping's groups, largest overlap first (ties to the
  lower previous id, then to the new group's lower lowest member id). Each previous id is used at most
  once.
- A group left without an id takes its lowest member id that is neither a current group's id nor the
  group of any task not yet withdrawn. If there is none, it takes the next value of a station group-id
  counter that starts above the fleet's largest drone id and never reuses a value. Leftover groups
  are handled in ascending order of their lowest member id, which fixes the order in which they take
  member ids and counter values.

**Tasks and their withdrawal.** A task is `RelayTask { id, slot, group, members, point, agl }`:
- its `id` comes from a station task-id counter that never reuses a value;
- its `slot` is its position in the chain (0–2);
- it records its group and the member set it serves. A task that a re-plan keeps takes the re-planned
  group's members.

A drone treats a task as live while it appears in a `RelayPlan` heard within the last 15 s, and the
station lists a task until it is withdrawn. A task is withdrawn in only two ways:
- by release (§7.3), when its decay factor reaches zero;
- when no claim for it has been heard at the station for 15 s since it was created or last claimed (it
  lapses unheld).

A rename, merge, dissolution or re-plan never withdraws a task; a task can still lapse unheld.

**Standing plans.** The station plans a group that has no task, unless bounded re-planning (below)
holds it back: the two-failure stop and the 60 s lapse wait take precedence. It re-plans a group only
when:
- a task lapses unheld;
- every holder of the group's plan has reached its point (within 50 m), and the group is still cut off
  10 s after the last arrival (the plan has *failed*); or
- the group's membership changes.

A plan is *empty* when it emits no task: A → T is already predicted linked, or no chain of ≤ 3 relays
exists. After an empty plan the anchor is re-chosen at the next plan, and a second consecutive empty
plan counts as a failure.

A re-plan keeps a held task whose new point in the same slot lies within 250 m (one lattice step) of
its old point, keeping the old point, the id and the holder. A held task that the re-plan omits enters
release at once, without waiting for the trigger (§7.3), since it no longer belongs to the plan. So
does an *orphaned* task, whose group was merged into a group that inherited a different id, or
dissolved. Such a task still leaves only through release's connectivity check, decaying over 30 s.

**Bounded re-planning** (D8, refined). The kept anchor is a node, not a position, so the chain follows
that node's motion rather than re-anchoring, and the two-failure stop bounds how far a failing chain
can move:
- **The anchor stays.** A group's anchor (below) is kept from plan to plan while it stays in the
  station's two-way component and is not a helper, and until an empty plan. Only then is a new one
  chosen.
- **Failed plans stop.** After a group's second failed plan (a failure being a failed plan or a second
  consecutive empty one), its tasks enter release, and the group is left to the climb (§7.4) until its
  membership changes. A membership change resets the failure count.
- **Lapses pause.** After two unheld lapses of a group's plan, the station waits 60 s before
  re-planning it. The lapse count restarts when the wait begins, and the wait simply runs out; a
  membership change does not end it.

**Scheduling.** Groups are planned largest first, ties to the lower group id, sharing the per-tick
evaluation budget below. A run in progress is not preempted; it completes within 25 ticks. A run whose
group's membership changes is abandoned, and the group is planned afresh.

**The planner** seeks the minimum relay count on a line-of-sight graph over terrain (Burdakov et al.
2010):
1. **Anchor and target.** The anchor A is the node in the station's two-way component nearest the
   group that is not a helper (§7.3): the station, or a drone at its last heartbeat, ties to the lower
   id. It is chosen at the group's first plan, and again only after an empty plan or when the kept
   anchor leaves the component or becomes a helper. The target T is the member nearest A, ties to the
   lower id. If A → T is itself predicted linked, the plan is empty and the climb (§7.4) acts.
2. **Lattice:** points 250 m apart along A→T in five lanes (0, ±250 m, ±500 m), at 400 m AGL
   (*proposed*, D5).
3. **Search:** a widest-path BFS from A over predicted two-way links, using the planning model (§3.6)
   with public terrain and drone radio parameters.
   - *Receiver NI:* a node in the station's two-way component uses its last `noise_dbm` (the station's
     own level for the station); a cut-off drone, its last `noise_dbm`; a lattice point, where the cell is raised, the cell's
     maximum plus 6 dB, since levels measured at 250 m understate a 400 m point's exposure, else N.
     A reported level under N reads as N (§7.3; amended 2026-11-20).
   - *Order:* layer k + 1 is built from the frontier (the points first reached in layer k) in
     ascending lattice index, each tested against the points not reached in an earlier layer, in
     ascending index. A point already reached in the layer being built can still improve its
     bottleneck from a later frontier point. Each point keeps the best bottleneck (minimum) margin over
     chains from A of its layer's length, ties to the lower predecessor index. A pair culled by
     free-space loss alone costs no evaluation.
   - *Target links:* each point's link to T is tested once, when the point is first reached, and
     counts as an evaluation.
   - *Result:* the search stops at the end of the first layer holding a point linked to T, and returns
     the chain whose bottleneck, including the last hop to T, is largest (ties to the lower lattice
     index). At most 3 relays.
   - *Budget:* evaluations are spread over ticks, at most 80 per tick for all groups together, and at
     most 2,000 per group run (*proposed*, D5, refined from a single-tick cap of 400). A run's partial
     state lives in `SimState`. At the per-group cap the planner emits the best complete chain found,
     else nothing, and the evaluator counts the run as `capped`.
4. **Emit** 1–3 tasks into `RelayPlan { seq, tasks, bridges, release }`, which is broadcast every 5 s
   while non-empty. With no chain of ≤ 3 relays the plan is empty, and the stranded side's climb
   (§7.4) is the only move.

**Hops shorten under jamming by construction:** measured NI raises the signal needed, so predicted
links shrink to §6.2's burn-through ratio and the chain gains relays, without the planner ever using
a jammer's site. **(est.)** 80 evaluations cost 0.08–0.16 ms native, only in ticks while a run is
active; a full 2,000-evaluation run spans 25 ticks (2.5 s). A group re-planned at every 5 s grouping,
as after empty plans, costs at most 2,000 evaluations per 5 s (0.04–0.08 ms per tick), and the
failure stop ends that within four plans, about 20 s. Averaged over a run, planning costs under
0.02 ms per tick; the probe reports it.

### 7.3 Bridges, release and thrash

The station-known graph used here has only two-way links, links where both ends list each other
(§6.3). It is built from the current neighbor lists of heard drones only, never from silent drones'
stale lists.

A release (below) leans only on **predicted** links (amended 2026-11-20). A link is predicted when
both ends list each other and the planning model (§3.6) gives it 13 dB, the up threshold, both ways
between the two nodes' last reports, each receiver at its last `noise_dbm` (the station at its own
level) and never under N.
- A neighbor table lists a link for 5 s after it was last heard (§6.4), and a link once up holds to
  11 dB (§3.4). A listed link alone can be one that is gone or going.
- `noise_dbm` is the lowest of three measurements (§6.4). In the quiet it reads about 1.7 dB under N,
  and a link predicted at such a level is one N does not close. So a level under N reads as N.

Which nodes reach the station *now* is still read from the lists alone.

**Bridges.** Each second the station finds, by a DFS in ascending id, the articulation points of the
station-known graph that separate it from at least one drone (§9; Tarjan 1972), and lists them in
`RelayPlan.bridges`. A listed drone adds `bridge` to its current task's continuity.

**Release** (D8, refined). A helper is a relay-task holder or a climbed drone. Each serves a member
set: the one its relay task records (§7.2), or, for a climbed drone, the members of the group it
belonged to at the last grouping before its `climbed` flag was heard. A climbed drone the station never
grouped serves a one-member group of its own id.

A released climbed drone stays a helper until it has levelled off (amended 2026-11-20). Its `climbed`
flag clears when it starts down, about 150 m above where it will fly, and it holds its links most of
the way. Until it has levelled off it counts as a helper already released, and as a climbed drone. One
heard climbed again before that keeps the served set, pre-climb altitude and level it had.
- **Levelled off** is the first heartbeat, after its first without the flag, that reports it sinking
  slower than 1 m/s (*proposed*). The reading is its vertical speed, not its height above the ground:
  over falling ground that height rises under a drone that is still coming down.
- **A bound stands behind it**, for a drone that follows falling ground or is not heard: the time to
  lose its whole height above the ground in its last heartbeat with the flag, at 2 m/s, and 10 s more:
  210 s from 400 m (*proposed*; the station is told none of the fleet's limits, and 2 m/s is half the
  default descent rate, so a fleet set to sink slower is counted down early). After it the drone
  counts as down whatever it reports. The whole height, not the height it climbed (amended again
  2026-11-20): the station knows no floor for a released drone, and a custodian that climbed from a
  350 m point into a search at 150 m was counted down at 260 m, still sinking.
- **Level is not low.** A released custodian keeps the height it has: the point it is at, at its own
  height, is one of the observation points it chooses from. It counts as an ordinary node there a
  second after its flag clears. If its task takes it lower later it moves as any node does, and
  nothing then protects what was released against it. In Far Valleys with the climb on, over 20
  seeds, all 61 released drones were counted down at 382 to 401 m, 36 of them then sank 50 to 192 m
  as ordinary nodes, and no drone was cut off for 5 s after a release (a trace of the runs; with one
  passing turn the review read 48 sinking 50 to 206 m).
- The first amendment of this date read "until its heartbeat reports it within 10 m of its pre-climb
  altitude". A released drone need never return there: its task may fly it 100 m higher, and it then
  stayed "on its way down" for the rest of the run.
- **Trigger.** A helper is considered for release only when every member of the set it serves has been
  reconnected (§7.2) for 10 s, or while no drone is cut off. An in-flight relay is therefore never
  released before the drones it serves are reconnected, unless a re-plan omits its task, its task is
  orphaned, or its group's plan has failed twice (§7.2); those tasks skip the trigger. Deaf members
  count as cut off.
- **One at a time.** Two parallel helpers are each non-articulation, so a per-node test alone would
  let both leave together. The station releases at most one helper per 10 s (*proposed*, D5), trying
  helpers in order of lowest `value`, ties to the lower id (a relay that holds no slot has `value` 0,
  §7.4, so relays are tried first). A helper that fails a check is skipped, and
  the next is tried in the same 10 s turn (every candidate is checked on every turn: "The checks hold
  for 50 s", below). The check: every node that now reaches the station without
  a listed helper stays in the component, over predicted links, without that helper and without every
  helper already released (amended 2026-11-20, from "every node now in the station's two-way
  component").
  - *What a release in progress protects.* A helper on the release list is taken as gone, and with it
    what reaches the station only through it: those nodes lose that helper anyway. A helper that has
    started down is no longer listed, and what reaches the station only through it is protected: it
    may level off still carrying those nodes, so no other helper is released from under them while it
    comes down. The drone on its way down is itself not required (its own link was checked at its
    release), and nothing is counted as staying through it.
- **Climbers keep their own links.** A climbed drone is released only if, in addition, the planning
  model predicts a two-way link that clears the 13 dB up threshold both ways. The link runs from the
  drone's own position at its pre-climb altitude (from its last heartbeat before the `climbed` flag)
  to a node that reaches the station over predicted links without any climbed drone: no helper, and
  no drone whose heartbeat shows `climbed` (amended 2026-11-20, from "a node in the station's two-way
  component that is not a helper"). A teammate that is in the component only through a climber is no
  such node: on a team behind terrain every teammate is in range, and the check would prove nothing.
  The drone's receiver NI is taken as the largest of its pre-climb `noise_dbm`, its current one and
  N. Otherwise the drone would descend, drop out of the component and climb again.
  - *Known limit* (accepted 2026-11-20): on a team behind terrain no climber's own link reaches such
    a node, so every climber stays up, two where two climbed. The reading that would bring one of
    them down, a far end that reaches the station through a helper that stays, is the one this rule
    excludes.
- **The checks hold for 50 s** (amended 2026-11-20, from "the first passing turn"). A helper is listed
  only when its checks, the trigger with them, have passed on six release turns in a row (*proposed*),
  50 s from the first to the sixth. A turn on which a check fails, or on which the helper is no
  candidate, starts its count again. Every candidate is checked on every turn, and the first in order
  to have passed six is listed, one a turn. A listing does not start the others' counts again: a
  second helper that has also passed its six, and passes again without the first, is listed on the
  next turn, 10 s after it. So on Cut Off with the climb on, a seed's climbers, six or so, are listed
  10 s apart, the first 60 s after the heal and the last at 110 s (20 seeds).
  - Each check reads one tick's lists and reports, where the trigger asks its members for 10 s. A low
    drone of a team behind terrain links to the station for some seconds as it flies, and at the first
    passing turn the station released every relay on one such link. Over 100 seeds of Stranded at the
    fleet's default altitudes (250 m search; 150, 250 and 350 m observation) the team was cut off
    again in 89 seeds with one turn, 78 with three, 31 with six and 5 with twelve; at Stranded's own
    150 m, where no drone links low, in none with any (measured before the rule was built, with the
    number of turns as a setting; `docs/perf/m2c/stranded-design.md`). Six is the least that halves
    it. Each turn more keeps every climber up 10 s longer after a heal: with six the first release
    comes 59 s after Far Valleys' mast and 60 s after Cut Off's heal, where it came after 9 and 10 s.
- **Effect.** `RelayPlan.release` lists released helpers. A released relay task's decay factor f falls
  linearly to zero over 30 s (*proposed*, D5), and the task is then withdrawn. A released climbed drone
  may descend (§7.4).

*Limits of the release as built* (known and deferred, 2026-11-20):
- The checks read the station's lists and its model, not the future. A link that holds for the six
  turns and then goes still brings a climber down: 31 of 100 seeds of Stranded at the default
  altitudes are cut off again without the order (40 with it), where one turn gave 89 and twelve gave
  5. A floor, "the last climber of a group is not released", was not built.
- A heard node whose listed link the model does not predict holds every helper up. It is in the
  component by its list and in no predicted remainder, whoever the candidate is. The error is toward
  keeping climbers up.
- A helper that fails its check is tried again on every turn for the rest of the run, and under the
  known limit above a relay never passes. A turn costs one search of the graph per candidate it
  tries. That cost is not measured at scale with many climbers held up.

All of this is station state in `SimState` (§11), from the groups and plans through the bridges and
the release queue to each helper's served set, pre-climb altitude and descent.

**Thrash.** Leases, the 10 % hysteresis, standing plans with inherited group ids, the release trigger,
one-at-a-time release (a released drone counting as released until it has levelled off), the
predicted links of the release check, the climbers' own-link check and the six turns the checks must
hold are there to stop drones oscillating in task or climbed state. They do not stop it everywhere
(amended 2026-11-20, from "stop drones oscillating"). On Stranded at 150 m no climber is released and
no seed of 100 is cut off again. At the fleet's default altitudes the station still releases
climbers on a low drone's link that lasts its 50 s: 50 descents over 100 seeds with the operator's
order, and the team is cut off again for 5 s or more in 40 of them, 51 times in all
(`docs/perf/m2c/check-reconnect-default-altitudes.json`; 31 seeds without the order). Not every one
of those is a release's doing: off 150 m a passing link also heals a cut with no help, and in 3 of
the 40 seeds no climber came down in the run. With no help the same seeds are cut off again in 98
(`check-reconnect-default-altitudes-none.json`). (As read again on 2026-11-25, on the code that reads
a claim by position, v0.3.2: the two files now give 48 descents, 39 seeds cut off again, 46 times in
all, a climber down in each of the 39, and 96 seeds cut off again with no help. The figures above,
and the "40 with it" of the first limit, are the files' as `bce6d1d` and `63bf715` hold them. The 31
without the order was not read again.) A property
test is to check it on worlds that include parallel relays and a relay
beside a climbed drone (§13). It does not exist yet: it is due with the relay tasks, M2e (amended
2026-11-20, from "A property test checks it").

### 7.4 The stranded side (mission command)

Cut-off drones keep executing the last intent they received (main §2). A drone that has been without
the station for 10 s ranks itself and the drones it heard in the last 5 s by their heartbeat `value`;
if it ranks lowest (ties to the lower id), it climbs to 400 m AGL, sets its `climbed` flag and carries
on with its task until the station names it (the relay, below). Every further 20 s without the
station, the next-lowest climbs too, up to half the drones it hears, so custodians climb last (timings
*proposed*, D5). Altitude is the cheapest relay: line of sight among drones rises from 45.35 % at 60 m
AGL to 98.80 % at 250 m (§3.2). A climbed drone descends only when the station releases it (§7.3), and
never within 30 s of climbing (*proposed*, D5); one that is never reconnected stays climbed.

**Without the station** (amended 2026-11-20, from "has not heard the station"). A drone is without
the station while it has not heard it, and also while the station does not hear the drone's side:
from the first station heartbeat whose neighbor table (§6.4) names neither the drone nor a drone it
heard in the last 5 s (*proposed*), until one that names one of them.
- The station closes 130 dB to a drone against the drone's 124 dB (§6.3), so a drone in that band
  hears the station that cannot hear it. The station counts it silent, cut off (§7.2); by its own
  inbox alone it would count itself in contact, never climb, and at the lowest `value` keep the
  drones that had lost the station waiting on it.
- Only the station's heartbeat is read for this. Its other messages neither count as contact while
  its heartbeats name none of the drone's side, nor end the count.
- A heartbeat without a radio report (the ideal channel) is contact.

**The relay** (amended 2026-11-20). A climbed drone that hears a teammate, and that the station's
heartbeat names, itself and not merely a teammate, is the team's relay. Its link is a path from the
team to the operator, the only one where one drone climbed, and relaying is its work: it no longer
carries on with its task. "Names" means the station's radio lists the drone among the transmitters it
hears (§6.4): it hears the drone's carrier, which is not to say it decodes every packet.
- **It holds.** It hovers where it is, commanding its own position, and keeps climbing if it is still
  on the way up. It keeps no search goal, so its gossip keeps no teammate off that ground.
- **It takes no slot.** It makes no custody bid. A slot it holds it gives up: its claim stands at a
  bid of zero, so any teammate's bid takes the slot by the make-before-break handover (main §6.6),
  and until one does it watches from where it holds.
- **Its `value`** is the score of the option it carries out, as any drone's: 0 once it holds no slot.
- **How long.** Until it starts down on a release (§7.3), or until the station has not named it for
  10 s (*proposed*: the time after which a drone counts itself without the station, and 20 s before
  the next drone would climb). Through those 10 s it holds. Then it carries on with its task and bids
  again.
- **Before it is named** it carries on with its task. A climbed drone with a teammate in hearing
  makes no new bid in the first 30 s of its climb (*proposed*: the time it cannot descend in), so it
  takes no slot that it would hand back seconds later. (Amended 2026-11-20, from "A drone that climbs
  with a teammate in hearing": the teammate is one heard in the last 5 s when the bid would be made,
  not when the drone climbed.)
- A climbed drone that hears no teammate (the deaf drone below) has nobody to relay for, and carries
  on with its task whatever the station names.

Without this rule a lone climber followed its vehicle, or flew to its next search cell, out of the
ground its link covers, and the team waited 30 s for the next climb.

*Limits of the relay as built* (2026-11-20: the first two accepted for v0.2, the others known and
deferred):
- **Every climber the station names is a relay.** Where two or three climbed, each hovers, and nothing
  sheds the second or the third: §7.3's known limit keeps each of them up.
- **A relay keeps a slot nobody bids for**, and watches from where it hovers.
- **A lapsed relay bids at once.** The 10 s without a naming are the only hold. The teammate condition
  has none: the tick its last teammate's heartbeat is 5.1 s old it is no relay, and may bid inside its
  first 30 s too.
- **Three readings differ by a tick.** The custody round reads the relay before the tick's climb step
  and the motion reads it after, so on the tick a relay starts down, or its last teammate ages out,
  the round treats it as the relay and the motion does not. The relay holds through 10.0 s without a
  naming, where a drone is without the station at 10.0 s. And a station heartbeat is judged against
  teammates heard up to 5.1 s before, the 5 s prune coming after it.

A deaf drone hears no teammates, so it ranks lowest among the drones it hears and climbs at 10 s,
even as a custodian. That is the exception to "custodians climb last", and the climbers' own-link
check (§7.3) keeps it from cycling.

Climbing can also lift a drone masked in a canyon into a ground jammer's line of sight. Each climbed
drone's level before and after the climb is reported, and Stranded is designed with `bench-links`'
400 m jammer probe. (Amended 2026-11-20: Stranded as built has no jammer, so the probe is no part of its
design; `check-reconnect` still reports each climb's level before and at the top.)

## 8. Exercise control

The exercise-control panel is the **white cell**: the people who run an exercise and inject its
conditions. It is separate from the operator's C2 and never an operator capability.

**Actions:** place a jammer (click a site; 1 W or 10 W, *proposed*, D26; other parameters as §6.1) or
lift any jammer, scripted or placed. The engine refuses a site off the tile, a power outside (0, 100] W or a fifth
jammer (§6.1), with a reason, as `checkInput` does.

**Recorded like operator inputs.** `ExerciseInput::{PlaceJammer, LiftJammer}` are scheduled for the
next tick and written to the same input log, whose entries carry either `input` (unchanged) or
`exercise`, so existing logs stay valid (*proposed*, D9). Seek, branch, replay and parity treat them
as operator inputs; `SimTransport` gains `inject(e: ExerciseInput): Promise<number>`, mirroring `send`;
a session is its scenario, seed, engine version and this log. Exercise inputs act on world truth in
step 1, and `StationView.operator_inputs` carries operator inputs only.

**Presentation.** The panel opens on `X`, labeled "EXERCISE CONTROL · white cell — not an operator
control", and lists the jammers with site and power. A placed jammer draws on the map only in the
Truth lens: in Picture the operator sees only what the team measures. Exercise inputs mark the
timeline from the session's own input log, the viewer's actions, as operator-input marks do, so they
are exempt from the Picture rule; scripted jammer windows are truth and are not marked. The
white-cell panel occupies the list slot, with its hatched frame, its lens-bar tag,
its own log and the Exercise lane (owner amendment, 2026-10-16). It never appears in Alerts or Orders.

## 9. The operator view

The Picture lens is **station knowledge only**. M2 adds no colors: links, groups and the interference
region are neutral, and amber and red keep their meanings (main §9). A readability check asserts that
no two drone states share a stroke or modifier.

| Element | Picture lens (station knowledge) | From |
|---|---|---|
| Drone contact | A drone is heard while its newest heartbeat at the station was sent within the last 5 s, and silent after (§7.2; *proposed*, D5; owner ruling OD39, 2026-10-03). It is dead-reckoned from that heartbeat's sent tick for at most 5 s, then held. Two tones at constant hue (OD22 and the M1.5c age ruling): heard `--friendly`, silent `--friendly-silent`; the NE no-contact badge and `LAST 0:42` in the attention ink (the M2a UI part's U3). Handover is the north-west role modifier (M1.5 design §4.5, TR1) unless M1.5c's standards rulings change it, and dashed marks no symbol (D15). Never removed; it snaps to its reported position when heard again. A drone never heard is counted in N, with no symbol; a `NO REPORT` row in Out of contact with a roster card (OD28) | M2a |
| Selected silent drone | Its footprint is drawn at the station's position for it; its panel is frozen at the last heartbeat's fields (activity, held, `heard_station`, level) under the banner `Out of contact · last 0:42 — as last heard at the station`. Its live record shows only in View as (*proposed*, D12). A RADIO section on a heard drone's card (when it last heard the station, as its last heartbeat reported; U8) | M2a |
| Activity, custody links | From heartbeats (`activity`, `held`), matched to operator tracks within 100 m; links drawn only while the drone is heard. **Retires M1c departure 5** | M2a |
| Out-of-contact groups | A neutral 1.5 px outline round each display group of silent drones, with a count label at priority 6 (`4 out · last 0:42`). *As built (M2a UI part; X1, the owner's choice, 2026-10-12):* the outline is the union of 16 px discs round each member and its no-contact badge, never a convex hull, so it never encloses the station; a heard drone stands inside it only within one 16 px pad of a member (D7, 13.7 m from D38, 14.9 px inside at 1600 × 900; seven at 1366 × 630; `docs/perf/m2a-ui/five-seconds-cut-off.md`); its label reads `4 OUT` over `LAST 0:42` (a line-1 name in plain ink, the age in the attention ink, Q2); in Truth with the Comms layer on it is not drawn (the design-lead's ruling (c)); it is drawn only on the top-down tactical map, hidden in 3D and on a tilted map alike, where ground geometry under perspective or tilt crosses the members' symbols (at 30° tilt, frames by up to 1.7 px and badges by up to 5.1 px; top-down it clears them by 3.2 px and 10 px; the controller's ruling on Task 13's review), so there a group shows by its badges, its label and the lists. Single linkage: two silent drones share a group when the planning model (§3.6) predicts a two-way link between their last reported positions at the noise floor, cached per pair until a report changes. This display grouping is not §7.2's planning grouping, which also takes deaf drones | M2a |
| HUD | `Mesh 46/50 · 1 group out`: drones heard, over the fleet; "groups out" counts the display groups of silent drones. Amber while any drone has been silent ≥ 30 s | M2a |
| Comms layer (`C`, off by default) | **M2a:** true links, in the Truth lens only (*proposed*, D1). **From M2b:** in Picture, station-known links from neighbor summaries and the station's own table. It draws weak links (station-known SINR below SINR_up + Δ = 19 dB, where packet error is non-zero) dotted, else solid; a link's station-known SINR is the listing end's reported received power minus that end's `noise_dbm`, the weaker direction for a two-way link; a one-way link with a chevron, a weak one-way link dotted with its chevron, and bridges at 3 px, else 1.5 px (M1.5 design §6, F41), plus the selected drone's neighbors (the station's copy in Picture); the ~1,200 healthy links of a well-connected mesh are not drawn (*proposed*, D25). **Owner amendment, 2026-10-16:** View as draws no map Comms in M2b; that rendering moves to M2c Heal. Its existing own RADIO card and neighbor table remain available. *As built in M2a's Truth lens (D25 amended, the owner's choice (B), 2026-10-12):* a weak two-way link is drawn whole only where one of its ends, the station among them, has no healthy two-way link, otherwise only at the selection; the lens bar counts the rest (`COMMS · 316 weak · 533 cut by script`). Station-known links in the neutral `--link` (6.3:1 on lit terrain), never drawn with Truth's true links; at the far zoom tier, links inside one count badge are omitted | M2a, M2b; View-as map M2c |
| Pending orders | The order card's chips, `AT STATION` → `RECEIVED N/M` (`RECEIVED 31/50`) → `DONE` (M1.5 design §4.10). N counts heartbeats at or above the order's version. Hover lists the drones not yet confirmed, with their last-heard ages. Neutral: nothing in M2 blocks on receipt | M2b |
| Comms-degraded drone | A degraded modifier, distinct from the no-contact one, on a heard drone whose last heartbeat reports `jammed` or a `heard_station` more than 10 s old (deaf). Amber only if a held track depends on it (it is the sole heard custodian of an operator track). The deaf-only sole-custodian alarm waits one heartbeat period after received contact returns, or a distinct heartbeat sent after that return; jamming alarms remain immediate. D27's deaf classification is unchanged | M2b |
| Interference (measured) | A hatched neutral outline of the raised cells (§6.5), labeled. *As built (the M2b web lane's change, 2026-10-17):* the hatch runs SW→NE, opposite the Truth footprint's NW→SE; the label stands on the largest 4-connected cluster of raised cells with a cell on the visible stage, falling back to that cluster's other cells and then to the next cluster, ranks as an area label (main spec §9 rule 4, OD42) and keeps its cell while that cell stays raised, in that cluster, on the stage and has room for the label; in Truth with the Comms layer on the region is not drawn, following the design-lead's ruling (c) for the out-of-contact outline | M2b |
| Relays | A relay modifier from the heartbeat's `Relay` activity, and a climbed modifier from its `climbed` flag. "Why?" shows the relay option and `RelayWon`, `Climbed` or `Bridge` | M2d |
| Truth lens | Grey evaluator styling: true links in `--truth` (3.3:1), with the Comms layer's three cues (weak dotted, one-way with a chevron, bridges at 3 px; same filter as Picture), never drawn with Picture's station-known links (M1.5 design §6, F41); the jammer ghost and its true footprint, labeled "at 250 m AGL" | M2a, M2b |

**Amended at M2a's engine close-out (2026-10-01): OD22** (owner, 2026-09-30). A silent or ageing
friendly drone keeps a constant blue hue (MIL-STD-2525D §5.5b). It ages by a ×0.78 tone and carries
an amber no-contact badge, a modifier, not a hue; no drone takes an amber identity. This supersedes
M1.5a's "amber by 30 s" for silent drones in the drone-contact row above. The HUD's `Mesh` readout
keeps its amber: a status caution, not an identity (controller ruling, M2a Task 12). **At the merge
of `main` (2026-10-01),** the row's handover follows M1.5a's slot map: the north-west role modifier,
with dashed marking no symbol, replacing this branch's "dashed stays handover", unless M1.5c's
standards rulings change it.

**Placed in the M1.5 frame (M1.5c).** Each element above takes the place M1.5 design §6 gives it:
`Mesh` in the status strip's reserved slot, the *Out of contact* group in the Drones panel, the Comms
layer as a Layers group with its `COMMS` lens-bar tag, the receipt chips on the order cards, and the
white-cell panel in the list slot (§8; owner amendment, 2026-10-16). The M2 alert rows of M1.5 design §4.9 join
the operator's queue as entries from outside the event log (`ExternalEntry`, the M1.5c plan's S7),
named by drone, so they keep M1.5 design §5's Lenses rule: no lens hides them, and no station number
shows under View as. A Search coverage (age) row joins the Layers panel's Picture group, fed by the
station's merged coverage grid once a simulated second (10,609 `u16` cells: 21,218 B per send).
M1.5c's standards rulings kept handover as the north-west role modifier (two opposed half-arrows;
M1.5 design §4.5). Silent drones' tone stays the M2a UI part's own amendment (its plan's U3), and so
do the drone-contact row's and §19's "staleness ramp" wording, which U3 rewrites.

**Amended at the M2a UI part's close-out (2026-10-13;
[release note](../releases/m2a-ui.md)).** The rows above are as built, with these settled where the
text left them open:
- **U3, done:** two tones and a badge replace the ramp, in the drone-contact row above and in §19.
- **The Comms layer's place** (the design-lead's ruling (d)): a row in the Layers panel's Truth group,
  not a group of its own; the group lands with the slice that puts station-known links beside true
  links. In Truth while the layer is on, the out-of-contact outlines are not drawn (ruling (c):
  `--link` and `--truth` are 1.9:1 apart, F41). Truth's links keep no far-tier filter (U5; carried to
  M2b, which builds the filter both lenses share).
- **Never-heard drones** (OD28): counted in N, each a `NO REPORT` row with a roster card; no symbol,
  outline, footprint or CONTACT row. The never-heard rule is one function, `namesNeverHeard`, which the
  Mesh tooltip, the Drones list and Truth's ghosts read.
- **"n inside" under View as** still counts the viewed drone alone (OD43; U15, the controller's
  ruling): a drone keeps no record of the heartbeats it hears, so the figure is from heartbeats only in
  Picture and Truth.

For a heard drone, the panel stays the drone's own record, as in M1c. It gains a radio section:
when it last heard the station; from M2c, its level, classification and neighbor count; from M2d, its
relay role. New labels use the M1c solver at the priority of the entity they name. The link and
interference layers enter the frame only while the Comms layer is on, or while the lens needs them.

## 10. The information boundary and `LocalView` changes

Every change is additive. Nothing about true links, components, jammers, link cuts or other nodes'
positions enters any view.

| Change | View | From | Kind |
|---|---|---|---|
| `Message.seq` beside `from` | Both, via messages | M2a | Transport header: the sender's own counter |
| Heartbeat fields (§4.1) | Both, via messages | M2a–M2d | Drone- and station-authored content |
| `radio: &RadioParams` | `StationView` (M2a); `LocalView` (M2c) | M2a, M2c | Own type parameters (main §4.2) |
| The station's own antenna height (mast up or down) | `StationView` | M2a | Own state, for the planning model with the station as anchor |
| **Radio observations:** its own measured NI level (1 Hz, with measurement noise) and its radio's neighbor table: every neighbor whose directed link to it was up while that neighbor transmitted, with received power and last-heard tick | `LocalView`, `StationView` | **M2c** | **The one new sensing input: owner decision 4's explicit boundary change** |
| `RelayPlan` | `LocalView`, via messages | M2d | Station-authored content |
| `guarded`: whether this drone's own terrain guard acted in the tick's flight (added to this table 2026-11-21) | `LocalView` | The heal slice | Own state, as its navigation state is: its flight controller's report. The brain latches it and reports it in its next heartbeat (§4.1) |
| The fleet's type parameters, `drone`, `sensor` and `custody` (added to this table 2026-11-22) | `StationView` | The comparison arm (§14; `2026-11-22-why-decentralized.md`) | Public data, the parameters every drone's view already holds for itself (main §4.2). The station scores a drone on a custody slot with them, from the drone's last heartbeat. Never a drone's state |
| `Assignment`: the station's custody assignment (added to this table 2026-11-22) | `LocalView`, via messages | The comparison arm | Station-authored content, sent only in that arm |

**Tests.** The M1c poison tests extend to the new layers: under Picture, poisoning the drone truth
layer, the true links, the jammer layer and the exercise list changes nothing drawn, no trail, no
alert and no list row (from M1.5; the queue reads the log alone, and under View as it names no station
number). The named
exception narrows to the selected drone's footprint and panel, and only while it is heard; a new
poison case selects a silent drone, poisons its query and asserts that Picture draws nothing from it
(D12). No view type can hold a jammer or an exercise input: their types live in `skein-engine`, which
`skein-model` and `skein-autonomy` cannot name (`check_boundary.py`). `autonomy-reviewer` reviews
M2a–M2c for leaks past `LocalView`.

## 11. Determinism and parity

- **Arithmetic:** only `+ − × ÷ sqrt` on f64 in the channel; `log10`, `exp10` and `pow` from `libm`;
  no `mul_add`, `powi` or float `%` (the stagger uses integer `mod`).
- **Streams,** never renumbered: `Stream::Channel = 8` keyed `(from, sent_tick, seq << 32 | receiver)`
  and `Stream::RadioMeasure = 9` keyed `(node, tick, i)`, i = 0, 1 for the level and 2 + 2k, 3 + 2k for
  neighbor id k. A draw in one subsystem shifts no other; a test checks that the vehicles' true
  trajectories match across the ideal, radio and jammed arms of one seed.
- **Order:** `(from, seq)` on every message; inboxes by `(sent_tick, from, seq)`; BFS and the
  articulation DFS in ascending id; best-SINR parents with ties to the lower id; components labeled by
  their lowest id; admission in a total order; dense `Vec`s by node id, no hash containers.
- **State:** all of the following live in `SimState` and the digest.
  - **Channel:** the link cache and each directed pair's up state, jammer losses, neighbor tables,
    sequence counters, jammers and their schedules, component labels, and in-flight messages.
  - **Holders:** each brain's intent sync: the copy it holds, the burst ticks heard, the newest copy
    heard, its own last copy sent and the stale advertisers pending for its next phase (amended
    2026-11-21, from "the re-send backoff state (burst ticks heard)").
  - **Drones' guards** (added 2026-11-21): whether each drone's terrain guard acted in the latest
    flight, and each brain's latch of it, set when the guard acts and cleared by the heartbeat that
    reports it.
  - **Stranded side** (§7.4): each custody brain's teammates heard, its climb, the newest relay plan
    heard, the tick since which the station's heartbeats have named none of its side, and, while it
    is climbed, the newest station heartbeat that named it.
  - **Station:** from M1.5, the ledger of track numbers, last measured positions and trails (M2b's
    identity changes keep the numbers: a merge keeps the older one, with its history); its copy of
    each drone's last heartbeat, with the fields §4.1 lists (intent version, climbed, value and guard
    among them), and the count of messages it has received, in the metrics (both added to this list
    2026-11-21); the interference grid, plus the relay-planning state:
    - the current and previous groupings' member sets and group ids, and the group-id and task-id
      counters;
    - each task (`id`, `slot`, group, members, point) with its creation and last-claim ticks;
    - each group's anchor, its arrival timer, its failed-plan and unheld-lapse counts, and its 60 s
      wait;
    - partial planner runs;
    - the bridges, the release queue (omitted, orphaned and failed-plan tasks awaiting the check), the
      release list and its schedule (the plan's seq, the tick of the last plan sent and of the last
      that listed anyone), the tick since which each drone has been reconnected, and the number of
      passing turns a helper needs (§7.3; spelled out 2026-11-21);
    - each helper's served set, pre-climb altitude and pre-climb level, and the release turns in a row
      on which its checks have passed. A released drone that has not
      yet levelled off is still a helper here (§7.3), with the tick of its first heartbeat without the
      flag and the tick by which it counts as down (amended 2026-11-20, from "no state marks it beyond
      its last heartbeat").

  The evaluator's new accumulators (the last three true NI values per drone, reconnect episodes and
  their attribution) are serialized with `SimState`. **M2b as built:** its true measurement history
  and D24 counters live in `RadioChannel.jamming`; the feedback guard clears those evaluation-only
  fields and proves that state outside them and emitted events remain unchanged. Later reconnect
  attribution belongs in `Evaluator`. **Amended 2026-11-21, as built in M2c:** reconnect episodes and
  their attribution are no evaluator state and are not saved. `skein check-reconnect` computes them as
  a runner, from per-tick reads of the simulation's public state and, for the attribution alone, of
  the true link table (`crates/skein-cli/src/reconnect.rs`); nothing of them is in `SimState` or the
  digest, and a reader of this list should look for none. The single-linkage
  prediction cache is a pure function of the last reported positions and is recomputed after a
  restore.
  `SNAPSHOT_FORMAT` rises with each layout change (7 after M1.5b and the M2a engine; see
  Coordination with M1.5). Footprints and display events are presentation, recomputed after a
  restore.
- **Parity** (never loosened): every new scenario at full length; Valley Watch (contested) with the
  jammer on and mixed operator/exercise inputs; snapshot resume taken while a jammer is active.
  This checks exact restoration under interference, without requiring a group to lose station contact.
- **Review:** cross-model review of the channel (M2a) and the identity changes (M2d under §14's updated slice order), per main §11.

## 12. Performance

| Budget | Target | M2 note |
|---|---|---|
| Engine tick, WASM | ≤ 3 ms (main §8.2) | Gated at each sub-milestone on its heaviest scenario: Valley Watch (radio) in M2a, Valley Watch (contested) with the jammer on from M2b (healing from M2c, relay chains from M2e). The gate is the Node `wasm-tick.mjs` mean; headed Chromium at 16× and the slowest tick are reported (*proposed*, D10) |
| Seek, frame, interaction; WASM size; tile | Main §8.2, as met or recorded at M1d | Desktop at each sub-milestone, laptop at M2d; no new data files |
| Phone | Best-effort, reported | Never gated; no design choice for it |
| Scale probe (200, 500 drones) | Reported | Pairs grow as N²: 20,100 and 125,250 |

**Headroom.** M1c measured 1.27 ms native, 1.44 ms in Node's WASM and 1.90 ms in headed Chromium at
16×, leaving about 1.1 ms. **(est.)** M2 adds per tick, native: link refresh 0.1–0.2 ms; links,
components, trees and draws ≤ 0.05 ms; jammer NI ≤ 0.01 ms; slice merges ≤ 0.05 ms; grouping and
planning ≤ 0.02 ms on average (at most 0.16 ms in a tick while a planner run is active). That totals
0.2–0.35 ms, about 0.3–0.5 ms in headed Chromium at the
measured 1.5×. Each sub-milestone gates its own tick.

**Memory.** M1d's plan targets 245,061-byte snapshots at the end of Valley Watch through patch-encoded
coverage grids. M2 adds the link cache (~20 KB), neighbor tables (≤ 51 × 50 entries) and slices in
flight, about +60 KB (est.); partitions also make teammates' grids diverge and erode the patch
encoding. So `snapshotBytes` is measured on Valley Watch (contested) with interference active, and a
session must still fit M1d's 64 MiB laptop budget.

## 13. Evidence and gates

Evidence follows main §8.4: tests, committed metrics summaries, a release note per sub-milestone.
Arms are **paired**: same scenario and seeds, common random numbers, differing only in the switched
sections. New gates come from the first recorded baseline, as the M1b 0.80 did: for a mean where
higher is better, the mean minus two standard errors, rounded down to 0.01; for a time quantile, the
smallest order statistic of one sample per seed that is a distribution-free one-sided ~97 % upper
bound on it, rounded up to the next second (D6). Over 100 seeds that is the 60th smallest time for the
median and the 96th for p90; over 34 seeds, the 34th for p90 (1 − 0.9³⁴ = 97.2 %).
- **Pass rule.** A later run passes when its sample quantile X(⌈q·n⌉) is at or below the bound: X(31)
  of 34 for p90, and X(50) and X(90) of 100 for the median and p90.
- **What 97.2 % means.** It is the coverage of the baseline's bound (the chance that it lies at or
  above the true quantile), not a pass rate. An unchanged system re-run on fresh draws fails about
  5.7 % of the time (X(31) against X(34)), 5.2 % (X(90) against X(96)) and 7.8 % (X(50) against
  X(60)). The same seeds with unchanged code pass deterministically.

| Measurement | Definition | Scenario, seeds | Gate or report | Set at |
|---|---|---|---|---|
| Custody, ideal | The M1 custody rule (main §6.8) | Valley Watch, ideal, 1–20 | **Gate ≥ 0.80**, unchanged, at every sub-milestone | — |
| Custody under contest | The custody rule in four arms: ideal / radio / radio + jammer / radio + jammer + help (climb and relay tasks) | Valley Watch (contested), 1–20 | **Gate** the full arm at its first baseline; report paired deltas | M2d |
| Custody over time | Share of vehicles in custody per 10 s (main §6.8): bin b covers ticks 100b + 1 … 100(b + 1), and its value is the held vehicle-ticks over the vehicles times the bin's ticks run, so a final bin may be partial; ideal against the full arm, jammer window shaded (owner ruling OD39, 2026-10-03) | Valley Watch (contested), one committed seed | The evidence figure: data in `docs/metrics`, SVG in the release note | M2d |
| Time to reconnect | Three arms: no help / climb only / climb + relay tasks (*proposed*, D13). The first episode after the jammer comes on in which no member of the stranded subteam is reconnected (§7.2), from its first tick to the first tick at which a member is reconnected again. A member that is heard but deaf does not end it. The evaluator attributes each reconnection to the helpers that are bridges on the path. **Amended 2026-11-20, as built in M2c** (`check-reconnect`; Stranded has no jammer and one fleet group, §14): the members are the last fleet group, every drone when there is one; counting starts at the first tick a member is reconnected, or a scripted jammer's first switch-on if later; the episode is the first stretch of 5 s or more (*proposed*) with no member reconnected, and a shorter one is a blip, counted and never an episode; two arms are run, no help and climb, the third being M2e's | Stranded, 1–100 | **Gate** the full arm's median and p90 (if more than 4 runs of 100 are censored, the p90 is undefined and the gate fails; amended 2026-11-20, from two rules, of which the other, 40 runs for the median, could never decide a gate on both). **Amended 2026-11-20:** M2c gates the climb arm, and the gate also fails on a seed with no episode or with a later stretch of 5 s or more with no member reconnected, a team cut off again after its heal. Report the other arms (censored at the run's end), "all members reconnected", "all members heard within 5 s", the attribution, `capped` planner runs, and each climbed drone's level before and after | M2d |
| Intent delivery | Per (drone, version): the connected time (ticks sharing a component with a holder) until the drone holds the version; attempts per delivery. One sample per seed: the slowest cut-off drone's delay, since drones sharing one heal are not independent | Cut Off, 1–34 | **Gate** (D18): every cut-off drone holds the version before the run ends, and the per-seed samples' p90 (the 31st of 34) is at or below the first baseline's 34th of 34. Report the share of drones within the 12 s design bound (§4.2), the maximum and the attempts; re-run at M2c with shedding, against M2b's baseline. *Amended 2026-11-21: built and first baselined in M2c, without shedding (`docs/perf/m2c/check-intent.json`); the re-run with shedding waits for the airtime budget (§4.4)* | M2c |
| Identity | Duplicate-custody episodes over 30 s (defined below the table; M1b's `custody_quality` measure over every slot index, moved into the evaluator); identity changes (main §6.8); claim misresolutions | Valley Watch, ideal, 1–20, paired against the M1 release code (behaviorally M1b's) | **Gate a reduction:** the mean paired difference minus two standard errors > 0. Report identity changes, misresolutions, the link residual and the radio arm | M2b |
| Heal convergence | After a heal, no vehicle is duplicated (defined below the table) | Property test, random static worlds with near-coincident vehicles | **Gate:** within 3 allocation rounds | M2b |
| Group and task ids | Group ids are inherited by overlap and unique in every grouping; no task id is ever reused; a leftover group never takes the id of a current group or of a task not yet withdrawn. Cases: split, merge, rename, a lone drone dropping out, and a dissolved group whose task is still live | Unit test (§7.2) | **Gate** | M2d |
| Relay non-oscillation | The world is static from round R0; within 90 rounds of R0 (*proposed*, D5), no drone changes task or climbed state for the next 100 rounds. The window covers the release pipeline for k helpers, 10 s trigger + 10·(k − 1) s stagger + 30 s decay ≤ 90 for k ≤ 6, so the worlds start with at most six helpers already in place | Property test, random static partitioned worlds with parallel relays and a relay beside a climbed drone | **Gate**; report task and climb switches per drone in Stranded | M2d |
| Measured region (D24) | A *raise* is any report whose rounded `noise_dbm` is ≥ N + 6 dB. It is *explained* when the largest of the three true NI rises at the reporter's true positions and altitudes, over the measurements behind it, is ≥ 1 dB. Only a raise that is not explained can be *noise-explained*: each of its three measurement errors exceeds 5.5 dB minus that measurement's true rise. Explained takes precedence, since a strong real rise also meets the noise condition (5 dB needs errors above 0.5 dB, Q(0.25)³ ≈ 0.064). A raise that is neither is *unexplained*. Noise alone clears the 1 dB bar with probability at most 1.8 × 10⁻⁶ per report (a 3 dB bar would trip on correct reports near the footprint's edge), and quiet reports give about 0.03 expected noise-explained raises per 20-seed arm. Cell retention is 60 s from the oldest contributing observation (§6.5); heartbeat transit and the three-sample window add no grace period. Conditions: with no jammer on and none in the last 60 s, no raised cell other than a noise-explained one; with a jammer on, ≥ 1 raised cell from a report whose full window starts at or after switch-on within 60 s of that activation | Valley Watch (radio), 1–20; Valley Watch (contested), 1–20 | **Gate:** those conditions, no unexplained raise, and at most one noise-explained raise per arm. The contested runner uses `--require-activation true`: every seed must meet at least one activation, so disabled or never-active sources cannot pass. Report noise-explained raises and raised cells against the true footprint at 250 m AGL; overlap is not a pass/fail threshold | M2b |
| Picture age | Age of Information (Kaul, Yates & Gruteser 2012): mean and p95 of operator-track and heartbeat age. Operator-track age: one sample per track per tick while the track is in the operator picture, t − `meas_tick`. Heartbeat age: one sample per drone per tick, t − s for the newest heartbeat the station holds from it (s its sent tick, as for *heard*, §7.2), or t while it holds none. Each is pooled over the run. The p95 is the nearest rank: the smallest age with at least ⌈0.95 n⌉ of the n samples at or below it, counted in whole ticks. It is not reported when there are no samples, or when that age is 60 s or more; the samples at or past 60 s are counted instead (owner ruling OD39, 2026-10-03) | All new scenarios | Report | M2a |
| Mesh contact; mast coverage | Drone-ticks heard (§7.2) over drone-ticks: one sample per drone per tick from tick 1 to the run's end, a drone the station has not yet heard from counting as silent (owner ruling OD39, 2026-10-03); mast up and down (a mast-off arm); direct station coverage at 150 m and 250 m AGL, 2 m against 90 m | Valley Watch (radio), Far Valleys; `bench-links` | Report (54.0 % → 90.8 % at 250 m, §3.3) | M2a |
| Cut Off contact | Each scripted cut is active over the ticks from round(10 · `from_s`) up to, but not including, round(10 · `to_s`). It separates from the station each drone for which exactly one of the drone and the station is in its `nodes`. *Silence:* per separated drone, from the cut's first tick to the first tick of the cut on which the station does not hear it (§7.2); the figure is the longest over those drones. *Recovery:* from the first tick after the cut to the first tick from then on on which the station hears the drone; the longest. *Stayed silent:* once silent, each separated drone stays silent until its cut ends. *Unexplained silence:* from tick 61 on (5 s of contact, one heartbeat period and one tick), the drone-ticks on which a drone is silent while no active cut separates it, and the longest run of them for one drone (owner ruling OD39, 2026-10-03) | Cut Off, 1–20 | **Gate** every seed: silence ≤ 5 s, stayed silent, recovery ≤ 5 s, and no run of unexplained silence longer than 5 s. Report each figure | M2a |
| Delivery by class; jam classification | Sent, delivered, shed, lost to error and unreachable, per class; drone-seconds classified jammed inside and outside the true footprint | Valley Watch (contested), 1–20 | Report | M2c |
| Budget; parity | The WASM tick (§12); native against WASM digests, including snapshot resume with a jammer on | Every case | **Gate** at every sub-milestone | — |

**Duplicate custody** (the Identity and Heal convergence rows). On the state at the end of each tick,
a drone is a *custodian* of vehicle v on slot index i when all three hold, by the drone's own state:
- its duty is custody of slot i of a track (custody as distinct from handover, main §6.6);
- it holds an estimate of that track under the slot's identity;
- v is the true vehicle nearest that estimate's position (horizontal distance, ties to the lower
  vehicle id), at most 50 m from it.

This custodian is duplicate custody's; main §13's Ridge Handoff defines its own.

Vehicle v is *duplicated* on a tick when two or more of its custodians share a slot index. An
*episode* is a maximal run of consecutive duplicated ticks of one vehicle; one still open when the
run ends ends there. An episode is *over 30 s* when it lasts more than 300 ticks. A run reports:
- its episodes and their vehicle-ticks;
- the episodes over 30 s and their vehicle-ticks;
- the longest episode.

The Identity gate's figure per seed is the number of episodes over 30 s (owner ruling OD39, 2026-10-03).

## 14. Sub-milestones and exit criteria

The order is **break, then heal**. Partitions (M2a) already cause the identity and intent failures,
so M2b fixes them before jamming would bury them, and relays come last. Each sub-milestone ships a
local demo, a release note and a study note modeled on `docs/study/m1a-sense-and-track.md`. The
owner re-ordered the slices demo-first on 2026-09-29/30. *Slice order, demo-first* (below, before
M2a) gives the order that binds.

**Standing gates** at every sub-milestone: the ideal Valley Watch gate (≥ 0.80); parity; the WASM
tick (§12); `cargo test`, clippy, `check_boundary.py`, the web tests, smoke, the metrics check and the
automated readability checks. M2a, M2b, M2c and M2e each move their conditions from reserved to live
in `scene/slotMaps.ts`, whose test then checks them (M1.5 design §4.5).

**Fleet groups** (*proposed*, D23). A scenario's `fleet` may be a list of groups, each a count with
its own launch center, radius and policy.
- **Compatibility.** The single-object `fleet` stays valid as one group, so existing scenarios parse
  under `skein-scenario-v1` (whose `FleetSpec` denies unknown fields) and their digests are unchanged.
- **Ids and indices.** Drone ids run in group order. Launch draws stay keyed by drone id, as they are
  today. The evaluator names groups by 0-based index; Stranded's subteam is group 1, the second group
  (amended 2026-11-20: Stranded as built has one group, and `check-reconnect` takes the last group as its members).
- **Policy.** It may differ between groups, and each drone runs its own group's brain, as `DroneBrain`
  already selects per drone. A patrol group does not join the custody auction, as in M0. Stranded
  uses custody for both groups (amended 2026-11-20: for its one group).

| New scenario | Contents |
|---|---|
| `valley-watch-radio.json` | Valley Watch on the radio channel, with the mast |
| `far-valleys.json` | The mast demo: a sparse team with a group in the station's radio shadow (§17, item 1) |
| `cut-off.json` | Radio; a link cut isolating a group for 120 s; a scripted order during the cut |
| `valley-watch-contested.json` | A valley jammer on from 5:00 to 15:00 demonstrates jammed/deaf drones, changes to directed links and a measured region. It does not promise a group losing station contact: one-way reports can keep drones heard while the two-way routing graph splits. Its alarm rates are reported, not gated (owner, 2026-10-16); the quiet radio arm remains gated. A committed input log carries the demo's identity-free order (an `AddWatchArea`) |
| `stranded.json` | A canyon subteam (fleet group 1) and a jammer that stays on, designed with the 400 m jammer probe. **Amended 2026-11-20, as built:** one custody team of six at 150 m AGL on the north-east road loop, with three vehicles, cut off by terrain from a station at (8500, 4300) and heard again by a climb to 400 m; no jammer, no second group. The scene as specified cannot be built on this tile: at 250 m its teams are in line of sight, a climb raises the jammer's noise with the signal, and two custody teams do not stay apart (`docs/perf/m2c/stranded-design.md`) |

### Slice order, demo-first (owner decisions OD7, OD14, 2026-09-29/30)

This subsection re-orders M2. It supersedes the "break, then heal" order above and the letters of
the four sub-milestone sections below. Those sections stay the source for scope, exit criteria and
gates, and the list below says where each part now lands. Nothing else in this spec changes.
- **OD7, demo-first.** The visible contested story comes first:
  - terrain-blocked links;
  - drones going silent and ageing, and the `Mesh 46/50 · k groups out` readout;
  - a jammer placed live, and a drone climbing to relay;
  - intent landing when the mesh heals.

  The multi-hop relay-chain planner (D8's heavy part) is the last slice, and whether to build it is
  decided when it is reached. A central-controller-with-fallback arm joins the evidence, to answer
  "why decentralized?".
- **OD14, the engine now.** Each slice has two parts:
  - an **engine part**, which needs no new UI and can start at once, beside M1.5's UI work;
  - a **UI part**, which builds into the M1.5 frame's slots (M1.5 design §6). It waits for M1.5b (the
    list rail, the card, station track numbers and trails) and M1.5c (alerts, the orders log, the
    Layers panel, and the slot maps with M2's reserved silent, deaf, relay and climbed slots).

**M2a Radio.**
- *Engine, starting now* (plan `2026-09-30-m2a-radio-engine.md`, kept in the plans folder of the
  `archive/build-history` branch since the plans left `main`, a local branch that is not on the remote):
  - `bench-links` for cost and coverage (the jammer probe moves to M2b, where its results are used);
  - `skein-model::radio`, the link cache, scripted link cuts and the mast;
  - `RadioChannel`: components, delivery trees, packet error, `(from, seq)` and sorted inboxes;
  - heartbeats with `activity`, `held` and `heard_station`; the station's 1 Hz heartbeat, and its
    contact knowledge (heard, silent, the display groups);
  - first, the custody-churn metrics the roadmap asks for, and the keep-station custodian planner
    (OD17a), so every M2 baseline is measured on the new custody behavior;
  - picture age, mesh contact and custody over time;
  - Valley Watch (radio), and Cut Off as the break only (its scripted order pends until M2c);
  - the frame and WASM contract for the UI part.
- *UI, after M1.5c:* silent drones in the slot map (the no-contact badge, the silent tone at constant hue (U3,
  OD22: two tones as built), `last 0:42`); the
  Drones list's *Out of contact* group and the card's "as last heard" banner; `Mesh` in the status
  strip; the group outlines; the Comms layer in Truth; activity and custody links in Picture from
  heartbeats, retiring M1c departure 5; the poison tests and the silence alert. Its engine front is
  fleet groups (D23) and Far Valleys, designed from the engine part's coverage maps (§17, item 1,
  which no longer holds up the engine plan), with D2's mast headline.
- *Headlines:* for the engine, "a cut group falls silent at the station within 5 s and is heard
  again within 5 s of the heal", with the release note's measured figures; for the UI, D2's.
- **Amended at the engine part's close-out (2026-10-01).** Measured: silent 4.9 s after the cut
  starts and heard 0.9 s after the heal, on all 20 seeds (`docs/perf/m2a/check-contact.json`;
  [release note](../releases/m2a-radio-engine.md)). **Cut Off does not show the mast relaying**
  (moment 4). Its partition is a scripted link cut, which downs every link crossing it whatever the
  antenna (§3.4, step 3), so neither the mast nor a relay can heal it; it shows the break and the heal
  (moments 3 and 5). Moment 4 is Far Valleys' (the mast, in the M2a UI part, OD18) and M2c's (the
  climb, on a jammer partition).
- **Done at the UI part's close-out (2026-10-13; [release note](../releases/m2a-ui.md)).** M2a is
  done, engine and UI. Far Valleys (OD38, one 6-drone team in the station's radio shadow) shows the
  mast's half of moment 4: its group is out before the raise and heard again 1.0 s after it on all 20
  seeds (`docs/perf/m2a-ui/check-mast.json`); Cut Off at the cut is OD26's five-second scene
  (`docs/perf/m2a-ui/five-seconds-cut-off.md`). The exit criteria's evidence is under *M2a Radio*,
  below.

**M2b Jamming** (was M2c).
- *Engine, after M2a's engine part* (it may overlap M1.5c–d):
  - the barrage jammer and SINR per receiver;
  - directed links, two-way routing and one-way receptions;
  - exercise inputs (`PlaceJammer`, `LiftJammer`) in the input log, and the WASM `inject`;
  - radio observations (the boundary change), jam classification and deafness;
  - the measured region and the jammer probe;
  - Valley Watch (contested).

  The capacity budget (§4.4), with its shed-order test and delivery by class, joins M2b if its plan
  stays within 14 tasks. Otherwise it moves to M2e (D11's rule, re-based).
- *UI, after M1.5c:* the exercise panel (`X`) and its lane; the degraded modifier and the card's
  RADIO section; the measured region; the Comms layer in Picture; the Truth lens's jammer ghost and
  footprint.
- *Headline:* "Place a jammer live: links fail, drones fall silent, and the team outlines the region."

**M2c Heal** (was M2b's delivery half, and M2d's climb). *Engine part done (2026-11-21;
[release note](../releases/m2c-heal.md)): intent delivery on Cut Off within 0.1 s of the heal on 34 of 34
seeds; on Stranded the team heard again in 18.7 s at the median and 23.1 s at the p90 on 100 of 100 seeds
(2026-11-25: 19.1 s and 23.3 s since v0.3.2, `docs/perf/m2c/check-reconnect.json`),
none cut off again, and none heard again with no help. Stranded is one team behind terrain with no jammer
and one fleet group ([design note](../perf/m2c/stranded-design.md)). The console's part done 2026-11-22, to a
shorter design ([note](2026-11-21-heal-console.md)): the climbed mark, the relay named by the station's reading, the
order's receipt and the log's guard from the heartbeat; the map's receipt badge, the queue's info rows, designed
suppression, View-as Comms and the strip's rate wait.*
- *Engine:*
  - the version rule, intent anti-entropy with the re-send backoff (D17), the 10 s re-broadcast and
    receipt;
  - coverage slices;
  - the stranded-side climb (§7.4), with §7.3's release checks for climbed drones: one at a time,
    and the climber's own link;
  - Stranded, with fleet groups.
- *UI:* `RECEIVED n/m → DONE` in the orders log; the climbed chevron; the "back in contact" and
  "order done" alerts.
- *Headline:* "A cut-off drone climbs to relay, and the order lands when the mesh heals."

**M2d Identity, and why decentralized** (was M2b's identity half; the comparison is new).
- *Engine:*
  - position-carrying claims, high-priority references, originator authority, the report age gate
    and the enforced fixture guard. The M1 identity baseline still lands first, as a commit on the M1
    release code;
  - the central-with-fallback arm (below);
  - the five-beat behavior test, with the climb as beat 4's help;
  - the evidence figure, and the M2 release and study notes.
- *UI:* nothing new; the readability re-audit and the cold visitor's five-second test.
- *Headline:* "After the heal one vehicle keeps one custodian, and under partition the decentralized
  team holds more vehicles than a central controller with fallback", with the measured difference.

**M2e Relay chains** (was M2d's relay-task half; last, and decided when reached).
- *Engine:* relay tasks, the chain planner with standing plans, bridges and relay release; the id
  and non-oscillation tests; the capacity budget, if M2b did not take it.
- *UI:* the relay `R` badge, and WHY's relay option.
- *Headline:* the old M2d headline.

**The comparison arm** (OD7; about two tasks, in M2d). The station allocates custody centrally. At
each 1 Hz round it assigns drones to slots over its own picture and its fleet's heartbeat positions,
with the drones' scoring and an optimal assignment (Kuhn 1955), and broadcasts the assignment. A
drone follows the newest assignment it has heard. Once it has not heard the station for 10 s (D27),
it falls back to the decentralized custody brain with its last intent, and it follows again when an
assignment reaches it. The arm is a `DroneBrain` variant, never the default, and is run on the same
scenarios and seeds as the decentralized arms.

**The evidence, re-homed** (§13's rows keep their definitions).
- **M2a** reports picture age, mesh contact (mast up and down) and mast coverage, and custody over
  time on Cut Off, ideal against radio. It gates Cut Off's silence and recovery. The churn metrics
  join the reports, with keep-station's before and after, and Ridge Handoff stays gated at ≥ 95 %.
- **M2b** gates the measured region. It reports delivery by class and jam classification.
- **M2c** gates intent delivery (Cut Off, seeds 1–34), and time to reconnect on the climb arm
  (Stranded, seeds 1–100: no help against climb).
- **M2d** gates the identity reduction and heal convergence. It measures custody under contest in
  five paired arms on Valley Watch (contested), seeds 1–20:
  - ideal, radio, and radio + jammer;
  - radio + jammer + climb, the gated arm, set from its first baseline;
  - central with fallback on radio + jammer.

  It reports the paired deltas, decentralized minus central among them, and draws the evidence
  figure with the climb arm.
- **M2e** gates the group and task ids and non-oscillation. It re-sets the reconnect gate on climb +
  relay tasks, and adds relay tasks to the gated custody arm.
- **Everywhere:** the standing gates above.

**Coordination with M1.5.** Engine branches and M1.5's branches both change digests and
`SNAPSHOT_FORMAT`. M1.5b takes the format from 5 to 6 and `TRACK_STRIDE` from 13 to 14, and M2a's
engine part also takes the format to 6. The later-merged branch merges `main` in **one merge
commit**, not a rebase, and that commit re-bumps `SNAPSHOT_FORMAT` (to 7) and regenerates the
committed summaries, asserting every other figure unchanged (`tools/metrics/unchanged.mjs` with
`--may-change final_digest`; amended 2026-10-01 to the project's rule). An engine part never edits
`web/`'s application. Its new frame layers join `frameStrides()` and the web's `STRIDES` in its UI
part. (M2a's engine part changed one smoke test, whose scene keep-station had changed, so that CI's
web job stays green: controller ruling, 2026-10-01.)

### M2a Radio

**Headline:** "Raise the mast and the station's direct reach grows from 54 % to 91 % of the tile at
250 m AGL; in Far Valleys the group in its radio shadow comes back into contact" (*proposed*, D2). The
percentages are §3.3's, measured by `bench-links` (54.0 % → 90.8 % with a 90 m mast;
`station_coverage_on_valley_watch_is_the_specs_table`). The M2a plan cannot be finalized until Far
Valleys' geometry exists (§17).

**Scope:** `bench-links` first; `skein-model::radio`; `RadioChannel` (component delivery, the two-way
up rule with hysteresis, best-SINR delivery trees, packet error, `(from, seq)`, sorted inboxes, link
cuts); the mast; drone and station heartbeats with `activity`, `held` and `heard_station`; the Picture
lens's drone state from station knowledge, including the selected silent drone (§9); drone staleness,
out-of-contact groups and the `Mesh` HUD; the Comms layer in Truth; fleet groups; Valley Watch (radio)
and Far Valleys, with parity.

**Exit criteria:**
- `bench-links` is in the release note, and the model is locked by §3.5's rule or by the owner.
- Unit tests pin the §3.2 reference values, symmetric loss, hysteresis, delivery equal to the
  component, best-SINR parents, a loss near the sender shared downstream, path-independent inbox order,
  and common random numbers.
- With the mast down, Far Valleys shows at least one out-of-contact group, outlined and counted in the
  HUD; raising the mast brings it back within 5 s (behavior and smoke tests). Mast coverage, mesh
  contact and picture age are reported, mast up and down.
- The Picture poison tests (§10), including the selected silent drone, pass, retiring departure 5;
  the readability check finds no two drone states sharing a stroke. Cross-model review of the channel.
- Release note and study note (link budget, knife-edge, why the radios route, the cache's
  determinism).

**Met (2026-10-13).** The engine part's criteria at its close-out
([release note](../releases/m2a-radio-engine.md)); the UI part's:
- **The headline, measured:** the station's direct reach 54.0 % → 90.8 % at 250 m AGL
  (`docs/perf/m2a/bench-links.json`; Far Valleys keeps Valley Watch's site, so it is Far Valleys' own,
  `docs/perf/m2a-ui/coverage-far-valleys.json`); in Far Valleys the group in the radio shadow is heard
  again within 1.0 s of the raise on all 20 seeds, and from the raise on the station hears 99.8 % of
  the team's drone-seconds against none with the mast down (`docs/perf/m2a-ui/check-mast.json`).
- **Far Valleys:** one out-of-contact group, outlined and counted, before the raise, heard within 5 s
  after it: `skein check-mast` on 20 seeds (CI's gates job) and its Rust tests; the smoke test seeks
  across the raise both ways.
- **Mast coverage, mesh contact and picture age, mast up and down:** `check-mast.json`,
  `docs/perf/m2a-ui/far-valleys-mast-off.json` and `docs/metrics/far-valleys.json`.
- **The poison tests** (§10), the selected silent drone and the roster card among them, retire
  departure 5; the LINK layer equals CONTACT's held rows on every tick of the cut world; no two drone
  states share a stroke or modifier (`readability.test.ts`'s check).
- **A parity case raising the mast mid-run:** Far Valleys, resuming at 480 s, one second before the
  raise; the Rust resume test at the raise − 1, the raise, + 7 and + 25.
- The cross-model review of the channel was the engine part's.

### M2b Delivery

**Headline:** "An order to a cut-off group completes by itself; one vehicle keeps one custodian."

**Scope:** the version rule, intent anti-entropy and `Received by N of M`; coverage slices; the
classes and the age gate; position-carrying claims and high-priority entries; originator authority;
the enforced fixture guard; Cut Off; the duplicate-custody measure in the evaluator. The M1 baseline:
the measure lands first as a commit on the M1 release that leaves every digest unchanged, and its
seeds 1–20 output is committed.

**Exit criteria:**
- The intent delivery gate (§13) on Cut Off, seeds 1–34. Smoke test: during the cut the order reads
  `Received by N of M` with N < M and hovering lists the cut-off drones; after the heal it completes
  with no operator action. A station rename or estimate refresh does not bump the version (test).
- Cut Off, seeds 1–34: after the heal, both sides' coverage grids agree on every cell observed before
  it within 60 s, or 120 s where a slice was lost (reported).
- The identity reduction gate and the heal-convergence property test pass. Tests show that a drone
  whose identity differs from the station's still gives a high-priority track its second slot, that a
  report older than 2 s neither starts nor updates a track, that a collided identity yields to its
  originator, and that the guard fails on an unmapped or unsampled variant of a scratch enum.
- `autonomy-reviewer` and cross-model review of the identity changes.
- Release note and study note (anti-entropy, CRDT merges, single-writer versions, gated association
  of references).

### M2c Jamming

**Headline:** "A jammer switches on; links fail, the team outlines the region, orders pend while
reports still get out."

**Scope:** the barrage jammer and SINR per receiver; directed links with two-way routing and one-way
receptions; radio observations (the boundary change) and jam classification; the measured region and
the Truth footprint; the Comms layer in Picture and the comms-degraded modifier; re-send backoff; the
capacity budget; exercise control; the arms CLI; Valley Watch (contested) without relays. If the M2c
plan exceeds 17 tasks, the capacity budget, its shed-order test and "delivery by class" move to M2d
(*proposed*, D11).

**Exit criteria:**
- Burn-through: with the directed link into a receiver at d_jam from the default jammer and J ≥ N +
  20 dB there, a free-space drone link that starts down comes up at 0.17 · d_jam and not at
  0.19 · d_jam; a link that starts up stays up at 0.21 · d_jam and drops at 0.23 · d_jam. A test world
  shows a jammed custodian whose reports reach the station directly while a new intent version does
  not reach it, and the station marks it comms-degraded.
- In a component around a deaf drone, copies answering its stale heartbeats go out in at most two
  ticks before the backoff, then in one tick per cycle. The test world is loss-free: every link has
  SINR ≥ 19 dB, so p = 0 (§4.2 bounds the effect of a lost burst). The intent delivery gate is re-run
  with shedding.
- The measured-region gate (§13, D24). Truth draws the ghost and footprint; Picture never does
  (poison test).
- Shedding (test): as load rises, coverage sheds first, and no class is shed while a higher class's
  message that would have fit was refused. Delivery by class and jam classification are reported.
- Jammers placed and lifted live are recorded, survive seek and replay (smoke test) and never reach
  the station (test); parity covers exercise inputs, and snapshot resume runs with a jammer on.
- The boundary change is listed in the release note, with an `autonomy-reviewer` run.
- Release note and study note (SINR, burn-through, asymmetric links, why no localization).

### M2d Relays and release

**Headline:** "A stranded group is reconnected (§7.2: heard, and hearing the station) in N s by
climbing and relay tasks, each reconnection credited to the helpers that bridged it; with no help it
stays dark." N is the full arm's median time to reconnect in Stranded (§13), and the wording follows
the evaluator's attribution.

**Scope:** relay tasks, the chain planner with standing plans, bridges and triggered one-at-a-time
release with the climbers' own-link check; the stranded-side climb;
Stranded and the headline on Valley Watch (contested); the M2 release note and study note; the
roadmap. The main-spec amendments (§19) are already applied, so M2d only corrects them if the build
departs from this spec.

**Exit criteria:**
- The reconnect and custody-under-contest gates are set from their first baselines and pass; the other
  arms are reported; the non-oscillation property test and the id unit test (§13) pass.
- A behavior test runs the five beats in order on the committed seed: (1) the jammer comes on;
  (2) within 10 s a group of ≥ 2 drones leaves the station's component and the station marks them cut
  off (outlined when silent, degraded when deaf); (3) the order reads `Received by N of M` with N < M,
  and a cut-off custodian keeps its slot; (4) a relay task is won or a stranded drone climbs, the group
  is reconnected (§7.2), and the evaluator attributes the reconnection; (5) the order reaches every cut-off drone (its time reported against
  the 12 s design bound), no duplicate custody over 30 s follows, and custody recovers.
- The evidence figure is committed; picture age, mast coverage and delivery by class are in the
  metrics table.
- A readability re-audit, and the `cold-visitor` five-second test on the contested scene: how many
  vehicles are held, which one is in trouble, which drones are out of contact.
- The M2 release note checks every exit criterion against its evidence; the M2 study note has
  interview questions with answers.

## 15. Risks and mitigations

| Risk | Mitigation |
|---|---|
| The browser tick budget: 1.90 of 3 ms is already used in headed Chromium | `bench-links` and its levers first (D16); 10 m nearest-sample profiles; the 1 Hz stagger; planning only while a drone is cut off; the tick gated at every sub-milestone |
| Cached link state breaks exact restore | Every channel structure in `SimState` (§11); snapshot-resume parity with a jammer active and mixed operator/exercise inputs |
| A demo that barely changes: realistic parameters keep the mesh connected, and teammates bridge the mast's shadow (98.80 % line of sight at 250 m AGL, §3.2) | The contest comes from jammer placement, low custodians and the mast-off baseline, chosen from `bench-links`; the mast headline measures direct coverage, and Far Valleys is designed for the sparse case (§3.3) |
| Scope creep into a network simulator | The radios route; one airtime budget; barrage only; the simplifications published (§3.6) |
| The identity rework ripples through fusion, claims and intent, and every digest changes | Done alone in M2b; 20 paired seeds; `autonomy-reviewer` and cross-model review |
| Custody regresses on a contested channel | The ideal gate stays; contested gates come from their own baselines |
| Content-boundary drift: measuring interference slides toward localizing its source | A measured region only; no emitter estimate anywhere (§6.6); reviews check it |
| Mechanisms misbehave on first contact: phantom cells, floods at deaf drones, helpers leaving early or together, climbers cycling, plans walking, colliding ids, toggling links | The robust level (D19), backoff on bursts heard (D17), release trigger with one-at-a-time release and the climbers' own-link check, standing plans with a kept anchor and bounded re-planning, never-reused ids (D8), link hysteresis (D7), each with a test |
| Climbing lifts a masked drone into the jammer's line of sight | The 400 m jammer probe; Stranded designed with it; levels before and after each climb reported |
| Clutter from links and groups | The Comms layer is off by default and draws only weak, one-way and bridge links; outlines, not colors; zoom tiers; the audit |
| M2c is the largest sub-milestone (est. 17–19 tasks) | Decided at the M2c plan by task count: over 17 moves the capacity budget, its shed-order test and "delivery by class" to M2d (D11) |
| The packet-error ramp, σ_m and other tuning values are not vendor figures | Marked *proposed* (D5), scenario-overridable, their effect reported |

## 16. Decisions

### (a) Owner decisions (2026-09-27 and 2026-09-28, as briefed)

1. **Headline and demo moment:** autonomy resilience, "jam, partition, relay, recover", with the
   custody-over-time evidence figure (ideal against contested, same seed).
2. **Contested conditions:** scripted scenario files (jammer site, power, band share and on/off times,
   plus link cuts) and a live EXERCISE CONTROL panel, separate from the operator's C2, recorded as
   deterministic inputs through the operator-input pipeline, never an operator capability. On
   2026-09-28 the owner chose the option "Scripted + live exercise control", whose text read "Scenarios
   script jammers and link cuts (reproducible evidence), AND a separate 'exercise control' panel lets a
   viewer place or lift a jammer live…". §3.4 (step 3) defines a scripted link cut.
3. **Decision 1, the radios route:** the channel delivers each message to every node in the sender's
   connected component within the tick, by BFS over up-links; autonomy never forwards and runs
   anti-entropy on durable state.
4. **Decision 2, physics:** P.525 free space plus a single dominant P.526 knife-edge (max ν) plus
   earth bulge on a 10 m nearest-sample profile of the public terrain; deterministic, no shadowing;
   the only randomness is per-packet error drawn per (message, receiver) with counter-based `rng::draw`
   on a Channel stream; the per-pair link cache in `SimState` with a staggered 1 Hz refresh (a tenth
   of the pairs per tick); range culling; `bench-links` before the model is locked; delta-Bullington
   and Deygout as the named stronger alternatives.
5. **Decision 3, parameters:** the memo's defaults (2.4 GHz, 5 MHz, a 0.5 W drone at 2 dBi, a 2 W
   station at 6 dBi, noise floor −102 dBm, sensitivity −99 dBm, 10 dB margin); the mast as the
   station's antenna height, 90 m; all scenario-overridable and cited; the contest from jammer
   placement and power, low custodians and a mast-off baseline; Valley Watch keeps its 0.80
   ideal-channel gate; contested gates are set from their first baseline (mean minus two standard
   errors).
6. **Decision 4, what drones may know:** from M2c, radio observations in `LocalView` (own
   noise-plus-interference once a second with measurement noise; per-neighbor received power and
   last-heard tick), an additive boundary change listed explicitly; a measured "Interference
   (measured)" region at the station (coarse grid, decaying, hatched, unsampled ground blank); no
   emitter localization or counter-jamming; the Truth lens shows the jammer ghost and true footprint.
7. **Decision 5, identity and relays:** claims and high-priority entries carry the track's position
   and resolve by gated association; originator authority; a maximum report age; relays as tasks in
   the custody auction (CBBA with Relays) generated by a chain planner on public terrain (Burdakov et
   al.) over a coarse corridor lattice, at low rate, only while partitioned; the lowest-value stranded
   member climbs first; hops shorten under jamming to meet burn-through; hysteresis, leases and a
   non-oscillation property test; the relay-versus-custody weight fixed in M2 (M3's dial); dedicated
   relay aircraft in M4.
8. **Messaging, operator view and evidence, as briefed:**
   - **Messaging:** the message classes and durability; intent anti-entropy (the version in
     heartbeats, a holder re-sending at most once per 5 s per version, a 10 s station re-broadcast);
     coverage slices of 1/60 of the grid a second; one airtime budget per component with priority
     shedding in M2c; the determinism rules ((from, seq), sorted inboxes, ascending BFS, lowest-id
     components, dense Vecs); the enforced fixture guard in M2b.
   - **Operator view:** the briefed elements (drone contact on the one ramp, group outlines and the
     `Mesh` HUD, the Comms layer, pending orders with `Received by N of M`, the comms-degraded
     modifier, the measured region, the Truth lens).
   - **Evidence:** custody under contest in four paired arms; time to reconnect in Stranded over
     100 seeds, gated on the median and p90; intent delivery within T of the heal; picture age;
     duplicate custody reduced against M1b over 20 paired seeds; delivery by class; mast coverage;
     the WASM tick ≤ 3 ms; parity with snapshot resume.
   - (b) refines some of these: the Comms layer's timing (D1), drone styling (D15), the reconnect arms
     (D13) and the intent-delivery gate (D18).
9. **The sub-milestone split** M2a–M2d in "break, then heal" order, each with a demo, release note and
   study note, and **the out-of-scope list** of §2.
10. **Carried:** the phone is best-effort and nothing is designed for it; hosting and the release
    presentation are M7 (both 2026-09-27). From M1c (owner-confirmed 2026-09-26): drone activity
    becomes station knowledge in M2 (departure 5), and the identity design is M2's.

### (b) The writer's choices

The owner confirmed D1–D22 on 2026-09-28. The re-review's refinements are applied to them as
controller rulings, keeping each choice's intent; the rows below state the refined form. The owner
confirmed D23–D29, writer's choices found later, on 2026-09-28 as proposed; where a later review
refined one, it is marked "Confirmed; refined". M1.5's design refined D15 and D25 on 2026-09-29
(TR1, F41), marked the same way. No entry is pending. All are applied in the text, marked *proposed*
or by D-number where first introduced. The owner amended D25 on 2026-10-12 (its row). The M2a UI
plan's choices, U1–U15, join the table at its close-out (2026-10-13): U1, U2 and U7 are owner
decisions (OD27, OD28, OD29), U15 a controller's ruling, the rest the plan's, each as built.

| # | Choice | Status |
|---|---|---|
| D1 | Comms layer: M2a draws true links in the Truth lens only; station-known links arrive with M2b's neighbor tables under §14's updated slice order, keeping that boundary change in M2b | Confirmed; slice order updated |
| D2 | M2a headline as direct station coverage (55 % → 91 % at 250 m AGL) (measured 54.0 → 90.8, §3.3), with contact restored in Far Valleys (rewords the brief's "~90 % of the tile comes back into contact") | Confirmed |
| D3 | One-way direct receptions in M2c, from the original sender only, at no extra airtime | Confirmed |
| D4 | A 1 Hz station heartbeat from M2a, so `heard_station` and deafness are meaningful | Confirmed |
| D5 | Numeric defaults: p_edge 0.10 over Δ 6 dB; σ_m 2 dB; jammed = robust level ≥ N + 6 dB and delivery ratio < 0.5; 500 m / 60 s grid; σ_c ≈ 20 m at the claim's tick; relay weight 1.0; bridge 0.25; ladder top rung 11.8 Mbps; climb at 10 s then every 20 s; 30 s minimum climb; 30 s decay; 10 s release stagger; 5 s contact; 5 s suppression; planner lattice 250 m × five lanes; planner budget 80 evaluations per tick, shared by groups largest first, and 2,000 per group run (refined from a single-tick cap of 400); non-oscillation settle window 90 rounds (for up to six helpers) | Confirmed; refined |
| D6 | Order-statistic gates for time quantiles, one sample per seed (the 60th and 96th of 100 for the median and p90; the 34th of 34 for p90) | Confirmed; refined |
| D7 | Delivery trees with shared upstream loss, the best-SINR parent in each hop layer, and 13 / 11 dB link hysteresis | Confirmed |
| D8 | A station-authored `RelayPlan` (§7.2–§7.3): "heard" and "reconnected" defined once; planning groups of cut-off drones whose ids are inherited by member overlap, a leftover group taking a free member id or else a never-reused group-id counter value; tasks `{ id, slot, group, members, point, agl }` with ids from a never-reused task-id counter, recording their member set, withdrawn only by release or after 15 s unclaimed; standing plans re-planned only when a task lapses unheld, a plan fails (every holder arrived and the group still cut off 10 s later), or membership changes, keeping held tasks within 250 m in the same slot; omitted and orphaned tasks entering release at once; a kept anchor, a group left to the climb after two failed plans, and a 60 s wait after two unheld lapses; groups planned largest first; a widest-path BFS planner with a defined order, budgets and cap behavior, anchored in the station's two-way component on a non-helper; release only after every served member has been reconnected for 10 s, one helper per 10 s (lowest value, then lower id; failures skipped), with a two-way-component check that excludes every departing helper and, for climbers, an own-link check at the pre-climb altitude clearing 13 dB; lower-id tie-breaks throughout | Confirmed; refined |
| D9 | Input-log entries carry `input` or `exercise`, so existing logs stay valid | Confirmed |
| D10 | The tick gated per sub-milestone on its heaviest scenario, by the Node `wasm-tick.mjs` mean, with headed Chromium reported | Confirmed |
| D11 | The capacity budget moves to M2d if the M2c plan exceeds 17 tasks, decided at the M2c plan | Confirmed |
| D12 | A selected silent drone in Picture: footprint at the station's position, panel frozen at the last heartbeat under an "as last heard at the station" banner | Confirmed |
| D13 | Three reconnect arms (no help / climb only / climb + relay tasks), gating the full arm, with each reconnection attributed (refines the brief's relays-on / relays-off). Amended 2026-11-20: M2c runs the first two and gates the climb arm; the third, with relay tasks, is M2e's | Confirmed |
| D14 | The report age gate kept as defence in depth, since it never fires in M2 | Confirmed |
| D15 | Silent drones age by luminance and opacity with `last 0:42` and a no-contact modifier; handover is the north-west role modifier, and dashed marks no symbol (M1.5 design §4.5, TR1; replaces the brief's "dashed after 5 s") | Confirmed; refined; the hue stays friendly blue (OD22, §9); built as two tones and the badge (U3) |
| D16 | `bench-links` levers: a 2 s refresh, then a 20 m profile step, then a tighter cull; binary line of sight only if preferred | Confirmed |
| D17 | Re-send backoff counted on **bursts heard** (the copies sent in one tick, at most the ~5 holders sharing a phase), per (stale advertiser, version), a burst counting against every advertiser it answers: two bursts, then one per cycle 30 s and 60 s after the cycle's last burst, doubling; reset by a fresher `heard_station`; the station never re-sends on stale heartbeats, and its 10 s re-broadcast is exempt as the floor; a component-level test (refines the approved re-send) | Confirmed; refined |
| D18 | Intent delivery gated on eventual delivery plus a p90 gate on one sample per seed (the seed's slowest cut-off drone) over Cut Off seeds 1–34, at the baseline's 34th of 34; the 12 s design bound reported (replaces the brief's "100 % within T of the heal" as a hard gate) | Confirmed; refined |
| D19 | The heartbeat's `noise_dbm` is the robust level (minimum of three measurements), so noise alone raises a cell only about 0.005 times an hour; a zero-cell test | Confirmed |
| D20 | Claims resolved at the claim's tick, each independently to its lowest-cost gated track (many-to-one); cost d² plus 4.0 (in d² units) on an identity mismatch; one-to-one only for high-priority entries; misresolutions reported | Confirmed; refined |
| D21 | The intent version counts operator orders (and high priority ending with a dropped track) only; renames and estimate refreshes ride under it | Confirmed |
| D22 | Capacity details: airtime summed over a message's transmitters, the whole tick as budget, admission filling in priority order | Confirmed |
| D23 | Fleet groups: a scenario's fleet may be a list of groups (count, launch area, policy); the single-object `fleet` stays valid as one group, so existing scenarios and digests are unchanged; ids run in group order, launch draws stay keyed by drone id, groups are named by 0-based index, and a drone runs its own group's policy | Confirmed |
| D24 | The measured-region gate: a raise is any report whose rounded `noise_dbm` is ≥ N + 6 dB; each raise is explained (the largest of its three true rises ≥ 1 dB), else noise-explained (explained takes precedence), else unexplained; no unexplained raise and at most one noise-explained raise per arm; no raised cell other than a noise-explained one while no jammer is on and none was in the last 60 s; a raised cell with a full post-activation measurement window within 60 s of switch-on, and at least one met activation in every contested seed; the 250 m footprint comparison reported; cell retention starts at the oldest contributing observation (§6.5, integration clarification 2026-10-02; owner reaffirmation 2026-10-16) | Confirmed; refined; reaffirmed (owner, 2026-10-16) |
| D25 | The Comms layer draws only weak, one-way and bridge links plus the selected drone's neighbors, not every healthy link; a link is weak when its station-known SINR (the listing end's reported power minus its `noise_dbm`, the weaker direction for a two-way link) is below 19 dB. Three independent cues (M1.5 design §6, F41): the pattern shows weakness (dotted, else solid), a chevron shows a one-way link, and the width shows a bridge (3 px, else 1.5 px); a weak one-way link is dotted with its chevron. Picture draws station-known links in `--link` (6.3:1 on lit terrain), Truth draws true links in `--truth` (3.3:1), never both at once. **Amended 2026-10-12 (the owner's choice (B)), as built in M2a's Truth lens:** a weak two-way link is drawn whole only where one of its ends (the station among them) has no healthy two-way link (two-way, neither weak nor cut), otherwise only at the selection; one-way links are drawn as above; the lens bar counts the rest (`COMMS · 316 weak · 533 cut by script` on Cut Off seed 1 at T+06:00); bridges wait for M2b's bridge flag. **Amended 2026-10-16:** M2b View as has no map Comms; defer that rendering to M2c Heal while retaining the existing own RADIO card and neighbor table | Confirmed; refined; amended (owner, 2026-10-12 and 2026-10-16) |
| D26 | At most 4 jammers at once (scripted, in or out of their windows, plus placed); lifting a scripted jammer removes it for the rest of the run and frees its place; exercise-control presets 1 W and 10 W | Confirmed |
| D27 | A drone is deaf when its `heard_station` is more than 10 s old | Confirmed |
| D28 | `report_max_age_s` = 2 s (the memo's "~2 s") | Confirmed |
| D29 | The neighbor table lists every neighbor whose directed link was up while it transmitted, without packet error; this refines the owner's "for packets actually received" to what a link layer sees | Confirmed |
| U1 | Truth draws a drone ghost at the true position of each drone the station does not hear, with an error line to its held symbol; true links run between true positions, so a silent drone's links end at its ghost | Owner decision (OD27) |
| U2 | A drone never heard is counted in N, with no symbol: a `NO REPORT` row in the Drones list's Out of contact group, with a roster card (its id, class, fleet group and policy), nothing to fly to, listed once MESH counts it silent | Owner decision (OD28; it overrode the draft's note) |
| U3 | Two tones, not a ramp: heard `--friendly`, silent `--friendly-silent` (a 1.23:1 tone step, not a code); the code is the NE no-contact badge and `LAST 0:42` in the attention ink | Built (OD22 and the M1.5c age ruling) |
| U4 | The out-of-contact outline in `--link`, 1.5 px, with `n OUT` over `LAST 0:42`; one-drone groups draw no group label | Built as amended: the union of 16 px discs round each member and its badge, never a hull (X1, the owner's choice, 2026-10-12) |
| U5 | RADIO_LINK posted with every frame and copied into the display frame only in Truth with the Comms layer on; its cost measured, with a stop rule; Truth's links keep no far-tier filter | Built; the stop rule not triggered, the frame's p95 met with the Comms layer on (the M2a UI release note's budgets); the filter carried to M2b |
| U6 | The custody links and the custody alerts are the station's: `Sim::custody_holders` reads the heard fleet whose last heartbeat matched an operator track. A link promises "the station heard this drone report holding this track in its last heartbeat" | Built (the controller's H-2 ruling) |
| U7 | Scripted cut links drawn only at the selected drone, broken; the lens bar counts the rest | Owner decision (OD29) |
| U8 | A silent drone's card is the station's, frozen at its last heartbeat; its live record only in View as (D12). A heard drone's card gains a RADIO section | Built; WHY's "not yet received" note carried to M2c |
| U9 | `Mesh 35/50 · 1 group out`, amber with the attention triangle after 30 s of silence; a click opens the Drones list; compact, then icon-only, by the strip's crowding rule | Built; its measured widths in M1.5 design §3.2 |
| U10 | `ContactLost` and `ContactRegained` display events, no timeline mark. **As restated by Task 15** (the Step 6 autonomy review's I-1): the operator's log names a custody take only from the station's own data. A drone is logged taking a track on the tick the station's custody picture (`custody_holders`) first shows it holding that track's number, unless the change is a link move; the usual causes are its own win once a heartbeat reports it, its custody carried onto a renumbered track, and a drone heard again. The station's own link move is no take: a report of the same slot re-matched onto another track still in the picture, whether or not a new heartbeat brought it (so a loss and a win again of the same slot between two heartbeats is never a take; a re-win onto another track's slot shows as a normal take; D23's re-win at 11,107 on Valley Watch seed 1 moved the match onto another live track and was dropped). The previous holder is the lowest drone the picture showed on the taker's very slot on the tick before, still holding it or let go; none for a drone heard again or reporting for the first time, and none for a renumber, which is continuity, not a handover. A guard is logged only for a drone the station hears as the tick begins, and it is world truth no heartbeat carries, which the station never learns before M2c's guard flag. The churn count still reads the drones' own wins (H-1) | Built (Task 15's measured counts in the M2a UI release note); guards from heartbeats carried to M2c |
| U11 | The fleet bar counts the drones' last-heard activity; a never-heard drone is in no segment | Built |
| U12 | The mast badge in the ground station's NE slot and `MAST 90 M` under `GS`, once the antenna reaches the scenario's mast height | Built |
| U13 | Far Valleys keeps the Valley of Fire tile and Valley Watch's station site; one 6-drone team alone in the far valley; the mast rises at 481 s, parity resuming at 480 s | Built (OD38) |
| U14 | URL flags `?lens=truth`, `?comms=1` and `?at=<s>`, applied once at session start; `?at=<s>` seeks to that simulated second and stays paused there, until Space or Play plays on; the §8.2 probe plays from it | Built; the probe reads `?at=` for its playback (M2a Task 14); paused at `?at=`, the probe excepted, by the owner's change (M2a Task 17) |
| U15 | "n inside" from heartbeats: in Picture and Truth the area figures count FLEET, the heartbeats' positions; under View as the viewed drone alone (OD43), since a drone keeps no record of the heartbeats it hears | The controller's ruling: kept as OD43 left it, an honest limit |

## 17. Open items for plan time

Each item has a default in this spec; the plan confirms or measures it.
1. **Far Valleys' geometry,** designed from `bench-links` so the mast changes contact (§3.3). If no
   honest geometry does, the owner is asked before M2a's exit criterion is fixed; the M2a plan waits
   for it.
2. **Jammer sites and powers** for Valley Watch (contested) and Stranded: a pocket, not the tile;
   Stranded checked at 400 m AGL. (Amended 2026-11-20: Stranded as built has no jammer;
   `docs/perf/m2c/stranded-design.md` records the three jammed layouts that were read and why none held.)
3. **Tuning,** confirmed on first runs and reported: the D5 values, including the planner's per-tick
   and per-group budgets from `bench-links`.
4. **Heartbeat, neighbor-list and slice sizes,** measured; if slices bind the jammed budget too early,
   they drop to 1/120 of the grid per second.
5. **The CLI surface,** built in M2c: arms (`--channel`, `--mast off`, `--jammers off`,
   `--helpers none | climb | full`) and checks (`check-reconnect`, `check-intent`, `check-identity`),
   and whether long evidence runs join CI.
6. **The mast as an operator input:** an M3 command-layer question; M2 scripts it.
7. **Keys, frame strides, `SNAPSHOT_FORMAT` steps:** `C` and `X` are reserved for M2 (M1.5 design
   §5; `web/src/ui/keys.ts`'s `KEY_PLAN`, held by its test); each plan fixes the rest.

## 18. Sources

(v) = fetched and read during the research. (s) = confirmed only through a search result. † =
bibliographic details confirmed by search or from memory; the link was not opened.

- **Radios:** [Silvus SC4200EP (v)](https://silvustechnologies.com/wp-content/uploads/2026/01/StreamCaster-4200-SC4200EP-Enhanced-Plus-Datasheet.pdf) · [Doodle Labs 915 MHz (v)](https://xonstorage.z8.web.core.windows.net/pdf/doodlelabs_rm9152jxm_apr22_xonlink.pdf) ·
  [Doodle Labs Mini (v)](https://doodlelabs.com/products/radios/mini) · [Doodle Labs knowledge base (v)](https://kb.doodlelabs.com/recommended-antenna-matrix) · [MPU5 specs (v)](https://persistentsystems.com/mpu5-specs/) ·
  [MPU5 spec sheet (s)](https://www.persistentsystems.com/wp-content/themes/persistensystems/pdf/mpu5/03EN070-MPU5-Spec-Sheet-Rev.-R.pdf)
- **Masts:** [Elistair Orion HL (s)](https://www.shephardmedia.com/news/landwarfareintl/elistair-rolls-out-tethered-drone-for-comms-relay-missions/) ·
  [Hoverfly with Persistent Systems (s)](https://www.militaryaerospace.com/uncrewed/article/16721951/hoverfly-technologies-chooses-unmanned-ad-hoc-networking-from-persistent-systems-for-tethered-uav)
- **Propagation:** [ITU-R P.525](https://www.itu.int/rec/R-REC-P.525/en)† · [ITU-R P.526-15 (s)](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.526-15-201910-I!!PDF-E.pdf) · [NTIA ITM](https://github.com/NTIA/itm)† ·
  [Sun & Matolak 2017 (s)](https://scholarcommons.sc.edu/elct_facpub/320) · [Gudmundson 1991](https://doi.org/10.1049/el:19911328)†
- **Jamming:** [NAWCWD TP 8347 (v)](https://ed-thelen.org/pics/Radar-NAWCWD-TP-8347-JamSections.pdf) · [Xu, Trappe, Zhang & Wood 2005 (v)](http://eceweb1.rutgers.edu/~yyzhang/research/papers/mobihoc05-xu.pdf)
- **Networking:** [Ni et al. 1999 (s)](https://dl.acm.org/doi/10.1145/313451.313525) · [Haas, Halpern & Li 2006 (s)](https://ieeexplore.ieee.org/document/1642729/) · [Demers et al. 1987 (s)](https://dl.acm.org/doi/10.1145/43921.43922) ·
  [Shapiro et al. 2011 (s)](https://pages.lip6.fr/Marc.Shapiro/papers/RR-7687.pdf) · [RFC 3626](https://www.rfc-editor.org/rfc/rfc3626)† · [RFC 7181](https://www.rfc-editor.org/rfc/rfc7181)† · [RFC 4838](https://www.rfc-editor.org/rfc/rfc4838)† · [RFC 9171](https://www.rfc-editor.org/rfc/rfc9171)† ·
  [Li et al. 2001 (s)](https://www.semanticscholar.org/paper/Capacity-of-Ad-Hoc-wireless-networks-Li-Blake/0106d72751767d78bafdda8ae4ddcefcf87d4977) · [Gupta & Kumar 2000](https://doi.org/10.1109/18.825799)† · [Kaul, Yates & Gruteser 2012](https://doi.org/10.1109/INFCOM.2012.6195689)†
- **Allocation, relays and fusion:** [Choi, Brunet & How 2009 (s)](https://doi.org/10.1109/TRO.2009.2022423) · [Ponda et al. 2012 (s)](https://doi.org/10.1109/JSAC.2012.120603) ·
  [Burdakov et al. 2010 (s)](https://dl.acm.org/doi/10.1177/0278364910369463) · [Zavlanos & Pappas 2007](https://www.michaelmzavlanos.org/publications)† · [Tarjan 1972](https://doi.org/10.1137/0201010)† · [Kuhn 1955](https://doi.org/10.1002/nav.3800020109)† ·
  [Julier & Uhlmann 1997 (s)](https://doi.org/10.1109/ACC.1997.609105) · [Bar-Shalom 2002 (s)](https://ieeexplore.ieee.org/document/1039398) · Link 16 reporting responsibility: no public primary source opened†
- **C2 practice:** a C2 vendor's published developer documentation on task updates (v) and entity models (s) ·
  [MITRE CoT guide (s)](https://www.mitre.org/sites/default/files/pdf/09_4937.pdf) · [ATAK-CIV issue 154 (v)](https://github.com/deptofdefense/AndroidTacticalAssaultKit-CIV/issues/154)
- **Repository measurements:** M0 release note (`bench-los`, 4.04 µs per pair); M1b study note §6
  (offered load, duplicate custody); M1c release note (tick times); M1d plan (snapshot size target).

## 19. Amendments to the main spec

**Applied on 2026-09-28**, in each main-spec section named: §2 (content boundary), §3 (the M2 row
and the note below the table), §4.1, §4.2, §4.3 (frame layers, `SimTransport`, seek and replay,
channels), §5.1, §5.3 (the mast row), §5.4, §5.5, §6.3, §6.4, §6.5, §6.7, §6.8, §6.9, §6.10, §7.2,
§7.3, §7.4, §7.5, §7.6, §8.1, §8.2, §9 (validation), §12 (the reuse table and its note), §14 and §15.
§10 is unchanged. Each edit points back to this spec for detail. The list as agreed:
1. **§2, content boundary,** gains: "Jammers are environmental and adversary comms effects. Skein
   measures where comms are degraded, never estimates an emitter's position, and does no
   counter-jamming."
2. **§3.** The M2 row gains "Spec: `docs/specs/2026-09-28-m2-contested-design.md`" (and, optionally,
   a headline aligned with "autonomy resilience"); "The rest are intent; each gets its own spec" gains
   "M2's is linked in its row".
3. **§4.1** (optional): `skein-model`'s line in the layout gains `radio`, the shared link-budget
   functions. **§4.2.** `LocalView` gains "from M2c, its own radio observations (its measured
   noise-plus-interference level once a second, with measurement noise, and its radio's neighbor
   table: every neighbor whose directed link to it was up while that neighbor transmitted, with
   received power and last-heard tick) and its radio parameters"; messages carry `(from, seq)`, with
   `seq` a transport header visible to receivers. The station's sentence gains "its own radio
   observations (M2c), radio parameters and own antenna height (M2a)".
4. **§4.3, Channels.** Replace "M2 replaces it with an RF channel (terrain blocking, range, jamming,
   capacity) without changing autonomy code" with: "M2 adds `RadioChannel` beside it (M2 spec §3–§4):
   free-space loss plus one dominant knife-edge on the public terrain; SINR per receiver with barrage
   jammers; delivery within one tick to the sender's two-way component, plus direct one-way
   receptions; per-packet error on a Channel stream; one airtime budget per component. Swapping the
   channel needs no autonomy change; M2's autonomy changes (anti-entropy, identity, relays) exist
   because partitions happen."
5. **§4.3, the rest.** `SimTransport` gains `inject(e: ExerciseInput): Promise<number>`; "Seek and
   replay" reads "…engine version and the input log (operator and exercise inputs)"; the frame-layer
   table gains M2's Picture and Truth layers (M2 spec §9).
6. **§5.1.** Step 1 adds "exercise inputs and scripted contested events"; step 4 reads "Channel:
   refresh links, form components, admit and deliver the previous tick's messages; produce radio
   observations"; the slower subsystems gain M2's cadences (M2 spec §3.6).
7. **§5.3, tethered-mast row.** "Fixed above the ground station at about 100 m" becomes "at 90 m
   (Elistair Orion HL), modeled as the station's antenna height, not a node".
8. **§5.4** gains `Stream::Channel` and `Stream::RadioMeasure`, `(from, seq)` on every message, inbox
   order by `(sent_tick, from, seq)`, and BFS and DFS in ascending id.
9. **§5.5.** Scenarios may declare the channel and a `radio` section, a mast, jammers with on/off
   windows, link cuts, and fleet groups (a count with its own launch area and policy; ids in group
   order; the evaluator names groups by index). Input logs may carry `exercise` entries beside
   `input` entries, and a scenario may commit such a log.
10. **§6.** §6.3 gains the report age gate (defence in depth) and originator authority; §6.4 coverage
    slices; §6.5 position-carrying claims, relay tasks with a `Relay` activity, the station's chain
    planner with standing plans and triggered one-at-a-time release, the stranded-side climb and the
    bridge continuity bonus; §6.7's decision records gain the relay option and the
    reasons `RelayWon`, `Climbed` and `Bridge`; §6.8 gains the duplicate-custody measure moved into the
    evaluator (an identity metric), intent delivery, time to reconnect, picture age and the other
    communication metrics (M2 spec §13); §6.9 replaces "ideal channel" with M2 spec §3.6's
    simplifications; §6.10 gains the propagation and relay-placement rows.
11. **§7.**
    - **§7.2:** silent drones are drawn in two tones at constant hue, heard `--friendly` and silent
      `--friendly-silent` (OD22 and the M1.5c age ruling), and are never removed (tracks still are).
      The drone symbol states gain the silent styling (the silent tone, the NE no-contact badge and
      `LAST 0:42` in the attention ink; amended at the M2a UI part's close-out, U3), the degraded
      modifier and the relay and climbed modifiers. Custody links are drawn only while the
      drone is heard. Group outlines, the interference outline and the Comms layer on `C` join the map.
    - **§7.3:** the Truth lens gains true links, the jammer ghost and its true footprint at 250 m AGL.
      View as Dnn shows the drone's own neighbor table. Picture's named exceptions become the selected
      drone's footprint and panel, while it is heard.
    - **§7.4:** a selected out-of-contact drone shows its footprint at the station's position and a
      panel frozen at its last heartbeat.
    - **§7.5:** intent reaches the drones by anti-entropy (the version in heartbeats, holders' re-sends
      with backoff, the 10 s station re-broadcast; M2 spec §4.2). An operator input's pending readout
      becomes `Applied at station → Received by N of M → done`, with a hover listing the drones not yet
      confirmed. Exercise inputs mark the timeline, and
      the exercise-control panel opens on `X`, recorded as a non-operator control.
    - **§7.6:** the HUD gains `Mesh N/M · k groups out`.
12. **§8.** §8.1 gains the Far Valleys, Cut Off, Stranded and five-beat behavior tests, the
    measured-region test, and the heal-convergence and relay non-oscillation property tests; §8.2's
    engine-tick row applies to Valley Watch (contested) from M2.
13. **§9, validation.** The five-second test gains "which drones are out of contact", and the automated
    checks gain one: no two drone states share a stroke or modifier.
14. **§12, reuse table.** The earlier private prototype's `v2/engine/src/channel.rs` row becomes "counter-based
    per-message draws and drop-reason codes; its attenuation model of jamming is not reused (jamming
    adds interference at the receiver)". The "Legacy V1 `autonomy/src/coordination/gossip.rs`" row is
    removed, noting "not on disk (searched in the earlier private prototypes,
    `certus-civilian`, `swarm-observatory` and their histories); M2 does not need it".
15. **§14.** The "M2 pairwise links" mitigation becomes "a link cache in state with a staggered 1 Hz
    refresh; `bench-links` before the model is locked".
16. **§15.** "M2 RF parameters, jammer model and partition visualization" is marked decided (M2 spec).
17. **§10.** No change: M2 adds no dependency.
