# Independent worker snapshot-packing review

The independent reviewer inspected the private codec, both Timeline restore paths, retained-byte
accounting, and replay integration without editing files. The reviewed
[production source](../../../web/src/worker/snapshotCodec.ts) has SHA256
`cdcaf9f5a93aeab5d7d4eafa217cae751dc62e91e6b0c646c645f2b418633827`.
The [production-codec diagnostic](snapshot-packing.json) records the same source hash and
actual-WASM storage and byte-fidelity checks.

The final review reported **“No remaining findings.”** Both seek and look-ahead unpack checkpoints
before restoring them. The budget charges exact owned buffers, and the change preserves input
branching and event-promotion semantics. Snapshot format 9 and public engine bytes are unchanged.

One finding was fixed during review: raw `Buffer.slice()` returned a view into pooled storage,
so mutating the source could change the retained checkpoint and its backing allocation could
exceed the reported byte length. Both raw-copy paths now use `new Uint8Array(input)`.
The added Buffer-view regression proves independent ownership and exact backing size.

Independent verification passed:

- 57 focused codec, Timeline, session and exercise tests.
- 1,000 generated round-trips and 17,281 independently encoded blocks.
- All 121 captured contested seed-1 checkpoints: 108,849,085 raw bytes became 41,269,953 retained
  bytes, with exact restored bytes and matching actual-WASM digests.
- 396 continuation steps from ticks 1000, 3000, 6500 and 8900, with matching digests and events.

This review establishes correctness of storage and restoration. The updated 64/8 MiB browser
cases and a new guarded headed probe are separate acceptance checks; they were pending when
this review was recorded. No codec diagnostic timing substitutes for those measurements.
