# M2b: interference through a receiver-level seam

M2b connects the approved interference module to radio delivery, drone observations, replay and
the operator display. The physical model and its equations remain in the approved
[M2 spec §6](../specs/2026-09-28-m2-contested-design.md); this note studies the integration.

## The idea

Every directed link has a receiver. Compute one noise-plus-interference level per receiver before
the channel refresh, and that same level controls its link hysteresis, route preferences and
packet errors. Routing still requires a two-way path. A receiver outside the sender's component
can hear an original transmission over a one-way link, but cannot turn it into a flood.

The source registry and interference truth belong to the engine. Drone decisions see only an own
level measurement and recently heard neighbors. Neighbor records contain IDs, received powers
and times, not source coordinates or other drones' true positions. Source descriptions never
enter operator intent. Exercise inputs use their own replayable log variant.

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

D24 checks each received raised report against its three underlying true samples. A true rise
of at least 1 dB in any sample explains it; otherwise all three errors must meet the specified
noise explanation. Missing history fails closed. A quiet cell cannot persist indefinitely because
the station retains reports only for its finite window. The gate also checks activation latency
and reports raised cells against source footprints at 250 m AGL. Region age starts at the oldest
measurement behind the report: a three-sample filter must not give old evidence a new 60-second
lifetime when a heartbeat is sent. This is about 58 seconds of retention after a usual report.

The [release note](../releases/m2b-jamming.md) links the recorded gate outputs and timing. Focused
tests live in engine `tests/jamming.rs`, engine `radio_view`/`channel`/`links`, autonomy `tests/radio.rs`,
and the web exercise timeline and radio boundary tests.
D24 gates explainability, detection timing and expiry; overlap with the true footprint is measured
and reported, not a pass/fail threshold. The release remains open for reconciliation: the required
zero source-marker/footprint geometry assertions in Picture and View as, the region's legend row,
hosted CI, a fresh formal boundary review and accepted performance measurements are still pending.

## Limits

The measured region is reported evidence, not a source locator. Silence alone cannot reveal a
jammer. A disconnected drone may measure a high level while the station receives no new report.
The true footprint is drawn at a fixed reference altitude; moving drones can sample different
conditions. A footprint mismatch is reported, not treated as false evidence automatically.

M2b does not add intent repair, a climbing response, relay planning, channel capacity or a jammer
effector. Sources are environmental exercise state; drones continue sensing and tracking.

## Interview questions

**Why one level per receiver instead of one per link?** All incoming links share that receiver's
noise at a tick. Computing it once avoids repeating the source calculation for every pair and
makes hysteresis, routing and packet loss use the same value.

**Why retain one-way receptions?** A transmitter may reach a receiver that cannot answer. Requiring
two-way routing prevents a false return route while preserving what the receiver could hear.

**Why preserve the floor's exact bits?** The simulation compares native and WASM digests. An empty
source set should not introduce rounding merely from converting units. State layout changes are
tracked separately through snapshot format 8 and deliberately regenerated summaries.

**How does a seek preserve the radio future?** Persistent source IDs, pending inputs, path losses,
link hysteresis, observations and reports restore together. Scratch is reconstructed from that
state without advancing randomness or refreshing cached physics.

**How is the information boundary tested?** Autonomy can depend only on the model crate. Dedicated
engine view tests poison source truth and check that Picture and own-view query data are unchanged.
The required rendered test of zero source markers and footprint geometry in both Picture and
View as remains open. Observations contain effects only; the Truth query is separate and its
presentation cache does not alter the digest.

**What would complete resilience?** Later slices add intent repair, recovery behavior and relay
planning. M2b supplies reproducible interference, observations and measurements against which
those responses can be evaluated.
