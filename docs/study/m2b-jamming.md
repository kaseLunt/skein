# M2b: interference through a receiver-level seam

2026-11-25: this note's figures are as read when it was written. The files it links have been made
again since, on later code, and the table at its end, [Since this note](#since-this-note), lists
what moved.

M2b connects the approved interference module to radio delivery, drone observations, replay and
the operator display. This note explains that integration and the equations from the approved
[M2 spec §3.2 and §6](../specs/2026-09-28-m2-contested-design.md).

## The idea

Every directed link has a receiver. Compute one noise-plus-interference level per receiver before
the channel refresh, and that same level controls its link hysteresis, route preferences and
packet errors. Routing still requires a two-way path. A receiver outside the sender's component
can hear an original transmission over a one-way link, but cannot turn it into a flood.

The source registry and interference truth belong to the engine. Drone decisions see only an own
level measurement and recently heard neighbors. Neighbor records contain IDs, received powers
and times, not source coordinates or other drones' true positions. Source descriptions never
enter operator intent. Exercise inputs use their own replayable log variant.

## The receiver level and burn-through

The source's power is spread over its barrage bandwidth. A receiver takes only the fraction in
its own channel. In the approved model, for source k and receiver r:

$$
J_{k,r} = P_{j,k} + G_{j,k} - 10\log_{10}(B_{j,k}/B_{rx}) - L(k\rightarrow r) + G_r
$$

Here J is received interference in dBm, P is transmit power in dBm, gains and path loss L are in
dB, and bandwidths use the same units. Source paths use the same terrain loss calculation as
radio links. Powers must be added in linear units, so a receiver's noise-plus-interference level
NI and its rise above the nominal floor N are:

$$
NI_r = 10\log_{10}\left(10^{N/10} + \sum_k 10^{J_{k,r}/10}\right),
\qquad
\Delta N_r = NI_r-N = 10\log_{10}\left(1 + \sum_k 10^{(J_{k,r}-N)/10}\right)
$$

The link then uses `SINR = received_signal_dbm − NI_r`. With no active source, the implementation
returns N itself, preserving its exact bits instead of performing a logarithmic round trip.
These operations live in [interference.rs](../../crates/skein-engine/src/interference.rs);
transcendentals use `libm` for native/WASM parity.

For one source and free-space paths at the same frequency, the receiver gain cancels from the
interference-to-signal ratio. Writing `d_link` for sender-to-receiver distance, `d_jam` for
source-to-receiver distance, and ΔEIRP for in-channel source EIRP minus sender EIRP:

$$
(J/S)_{dB} = J_r-S_r
           = \Delta EIRP + 20\log_{10}(d_{link}/d_{jam})
$$

When interference dominates the noise floor, `SINR ≈ −(J/S)_dB`. Solving the link-up threshold
gives the spec's burn-through range:

$$
d_{link} \leq d_{jam}\;10^{-(SINR_{up}+\Delta EIRP)/20}
$$

The default source is 10 W (40 dBm), with 3 dBi gain over 80 MHz; the radio channel is 5 MHz.
Its in-channel EIRP is about `40 + 3 − 12 = 31 dBm`, against a drone's `27 + 2 = 29 dBm`.
Thus ΔEIRP is about 2 dB. A drone link comes up at about `0.18 × d_jam` for the 13 dB threshold;
once up, its 11 dB down threshold lets it remain up to about `0.22 × d_jam`. Shortening a hop
raises the desired signal relative to interference at the receiver. This explains why short
hops can help, without adding relay planning to M2b.

Those ratios are a free-space, interference-dominated explanation, not a terrain prediction.
The implemented link uses the full NI sum, terrain loss and hysteresis. Several sources, the
noise floor or different terrain paths can move the boundary.

## The order that matters

At step 1, apply source placement/lift. At step 4, fill antenna positions, refresh source losses,
compute receiver levels, refresh directed links, deliver messages and make noisy observations.
Drones decide at step 5, and the station processes reports at step 7. Step 8 compares received
reports with recorded measurement truth. Nothing reads evaluator results back into autonomy.

Path losses refresh on a stagger. A receiver's measurement phase also refreshes its source paths,
so the noisy sample and the evaluator's underlying mean describe the same antenna position.
Snapshot restore keeps the cached losses and reconstructs derived receiver levels; refreshing
losses during restore would silently change the next tick after a seek.

## Tuning and evidence

The confirmed spec values remain explicit: 1 Hz own-level measurements, 2 dB measurement noise,
three distinct samples for the robust minimum, 6 dB rise for classification, and a heartbeat
delivery ratio below one half. Neighbor records expire after 5 s. Reports form 500 m cells and
expire after 60 s. The robust level is rounded to whole dB in the heartbeat.

D24's raise rule uses that rounded report, not the drone's jam classification. If the three own
measurements are m₁, m₂ and m₃:

$$
\texttt{noise\_dbm} = \operatorname{round}_{1\,dB}\!\left(\min(m_1,m_2,m_3)\right),
\qquad
\text{raise} \iff \texttt{noise\_dbm} \geq N + 6\,dB
$$

For the −102 dBm floor, the raised-report threshold is −96 dBm. A cell uses the maximum eligible
report at the drones' reported positions. Low heartbeat delivery is needed to classify a drone
as jammed; it is not needed to report a raised cell.

D24 checks each received raised report against its three underlying true samples. A true rise
of at least 1 dB in any sample explains it; otherwise all three errors must meet the specified
noise explanation. For a correctly aligned three-sample minimum, a rounded raise whose true rises
are all below 1 dB is mathematically noise-explained. Thus an unexplained raise signals a provenance
or bookkeeping failure, not an independent physical mechanism. Missing or nonfinite history, a
mismatched newest sample, or a mismatched oldest `window_start_tick` fails closed. A quiet cell
cannot persist indefinitely because the station retains reports only for its finite window.
The gate also checks activation latency
and reports raised cells against source footprints at 250 m AGL. Region age starts at the oldest
measurement behind the report: a three-sample filter must not give old evidence a new 60-second
lifetime when a heartbeat is sent. This is normally about 58 seconds of retention after the newest
measurement.

The [release note](../releases/m2b-jamming.md) links the recorded gate outputs and timing. Focused
tests live in engine `tests/jamming.rs`, engine `radio_view`/`channel`/`links`, autonomy `tests/radio.rs`,
and the web exercise timeline and radio boundary tests.
The [burn-through regression](../../crates/skein-engine/tests/interference.rs) now feeds the
approved module's receiver levels through actual `LinkCache` construction and refresh. A fixed
receiver with a moving drone sender follows the distance ratios `0.19 down → 0.17 up → 0.21 up
→ 0.23 down → 0.19 down → 0.17 up`. This exercises up and down transitions, and retention of
the previous state inside the hysteresis band, for one directed drone-to-drone link.
D24 gates explainability, detection timing and expiry; overlap with the true footprint is measured
and reported, not a pass/fail threshold. Reconciliation uses the shared RADIO card, Comms renderer,
layer groups and a single map tool owner. Source geometry has a browser poison test across lenses,
and the [formal boundary review](../perf/m2b/boundary-review.md) verified source-blind observations
and the replay-branch fix. Integrated correctness checks passed at `27efb11`; the
[hosted run on `27efb11`](https://github.com/kaseLunt/skein/actions/runs/38939525395) passed all twelve
jobs, including all 85 browser cases and their dependent accessibility/probe checks. The
[verification and timing record](../perf/m2b/measurements.md) gives the performance results and
their acceptance status separately.

## Recorded results

The two D24 arms were regenerated from engine/CLI commit `c912b41` after the reconnect-alarm and
activation-gate fixes; each covers seeds 1–20. Every previous measured figure is unchanged.
The contested report now requires an activation in every seed (`require_activation: true`),
with a raised report whose full measurement window starts at or after switch-on. The quiet arm explicitly
permits no activation (`require_activation: false`). The committed contact and custody controls
are retained alongside those D24 results.

| Measurement | Recorded result | Evidence |
|---|---|---|
| Contested D24 seeds passing | 20/20 | [Contested gate](../perf/m2b/check-interference.json) |
| Contested activations met / started | 20/20; no timeout or censored activation | Same gate, per-seed `evidence` |
| Delay from activation to first raised report | 2.1–2.2 s across seeds, within 60 s | Same gate, `raised_after_s` |
| Contested explained / noise-explained / unexplained raises | 172,296 / 0 / 0 | Same gate, arm totals |
| Raised-cell samples inside / outside the 250 m AGL true footprint | 277,104 / 74,774; reported, not gated | Same gate, sums of per-seed footprint counts |
| Quiet-arm D24 seeds passing | 20/20; zero raises and zero jammed node-ticks | [Quiet gate](../perf/m2b/check-interference-quiet.json) |
| Quiet raised ticks after the required quiet interval | 0 in each arm | Both gates, `quiet_raised_ticks` |
| Cut Off contact loss / recovery | 4.9 s / 0.9 s in all 20 seeds; both within 5 s | [Contact gate](../perf/m2a/check-contact.json) |
| Valley Watch mean custody | 0.83296 across 20 seeds; gate ≥ 0.80 | [Custody gate](../perf/m2b/custody.json) |

The counts describe repeated reports and sampled raised cells, not distinct affected drones or
unique square metres. In particular, 8,312 explained raises is contested seed 1's count; 172,296
is the 20-seed total. The footprint comparison does not measure emitter localization or establish
physical accuracy. [Measurements](../perf/m2b/measurements.md) separately records alarm rates,
timing and the pending headed performance acceptance.

## Browser checkpoint storage

The contested state makes raw browser checkpoints larger. Under the fixed 64 MiB budget, thinning
can leave a backward seek more ticks to replay from its preceding checkpoint. The worker now
packs each checkpoint independently with a small lossless sequence codec, keeping raw bytes when
packing would be larger. Retaining more checkpoints limits those replay gaps; this mechanism
does not establish the cause of every earlier timing spike. Restoring produces the original
engine bytes before replaying the input log.
No checkpoint depends on a neighbor, so thinning and branching can discard entries safely.
The engine snapshot format and digest are unchanged by this cache representation; the worker
counts actual retained buffers against the same budget. Smaller budgets still use thinning.
[The timing record](../perf/m2b/measurements.md) separates byte-exact verification from browser
performance acceptance.

## Limits

The checks establish software consistency for a deterministic simulation prototype. Predictive
physical accuracy against measured radios or field data has not been established.

The measured region is reported evidence, not a source locator. Silence alone cannot reveal a
jammer. A disconnected drone may measure a high level while the station receives no new report.
The true footprint is drawn at a fixed reference altitude; moving drones can sample different
conditions. A footprint mismatch is reported, not treated as false evidence automatically.

M2b does not add intent repair, a climbing response, relay planning, channel capacity or a jammer
effector. Sources are environmental exercise state; drones continue sensing and tracking.

## Questions to be able to answer

**Why one level per receiver instead of one per link?** All incoming links share that receiver's
noise at a tick. Computing it once avoids repeating the source calculation for every pair and
makes hysteresis, routing and packet loss use the same value.

**What does burn-through mean here?** At a fixed receiver location, shortening the desired hop
raises the desired signal relative to the interference. With the default powers and free-space,
interference-dominated paths, the link-up distance is about 18% of the receiver's distance to the
source. That is an explanatory ratio; terrain and the full noise sum decide the simulated link.

**Why retain one-way receptions?** A transmitter may reach a receiver that cannot answer. Requiring
two-way routing prevents a false return route while preserving what the receiver could hear.

**Why preserve the floor's exact bits?** The simulation compares native and WASM digests. An empty
source set should not introduce rounding merely from converting units. State layout changes are
tracked separately through snapshot format 9 and deliberately regenerated summaries.

**How does a seek preserve the radio future?** Persistent source IDs, pending inputs, path losses,
link hysteresis, observations and reports restore together. Scratch is reconstructed from that
state without advancing randomness or refreshing cached physics.

**How is the information boundary tested?** Autonomy can depend only on the model crate. Dedicated
engine view tests poison source truth and check that Picture and own-view query data are unchanged.
The browser poison test verifies zero source markers and footprint geometry in both Picture
and View as, with a nonempty Truth control, lens transitions and no idle redraw. Observations contain effects only; the Truth query is separate and its
presentation cache does not alter the digest.

**What would complete resilience?** Later slices add intent repair, recovery behavior and relay
planning. M2b supplies reproducible interference, observations and measurements against which
those responses can be evaluated.

## Since this note

Since v0.3.2 a drone reads a teammate's claim by position, so every run is another run, and the
files this note cites were made again on that code
([design note](../specs/2026-11-24-identity-under-scarcity.md)).

| The note says | Where | The file says now | File | Last held at |
|---|---|---|---|---|
| Contested explained raises: 172,296 over the 20 seeds | Recorded results, the table and the paragraph under it | 176,886. Noise-explained and unexplained raises are 0, as they were | [Contested gate](../perf/m2b/check-interference.json), `explained_raises` | `0d4cae2` |
| 8,312 explained raises is contested seed 1's count | Recorded results, the paragraph under the table | 8,853 | The same file, seed 1's `evidence.explained_raises` | `0d4cae2` |
| Raised-cell samples inside and outside the 250 m AGL true footprint: 277,104 and 74,774 | Recorded results, the table | 277,287 and 73,718 | The same file, sums of the seeds' `raised_inside_footprint_samples` and `raised_outside_footprint_samples` | `0d4cae2` |
| Valley Watch mean custody 0.83296 across 20 seeds | Recorded results, the table | 0.83568, against the same gate of 0.80 | [Custody gate](../perf/m2b/custody.json), `mean` | `ba4ac32` |
