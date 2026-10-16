# The unheld scan over the station's links: provenance

Where Valley Watch, seed 1, shows an unheld operator track or a drone handing over, now that the
custody links are the station's (M2a Task 5: `Sim::custody_holders` over the heard fleet, at
`2df4c2c`; the match at the report's tick, `f089135`). It re-runs `docs/perf/m2a/unheld-scan.md`'s
pass 1, its page and its rule unchanged, on the web app itself, through the same frame the operator
sees. It is the evidence for the re-pinned scenes: `web/e2e/smoke.spec.ts`'s reference scenes
(ticks 310 and 760) and its unheld track card (2,450), and `web/e2e/readability.spec.ts`'s
`ONE_UNHELD_TICK` (760, T1.13).

## Results

| Reading | Value |
|---|---|
| Frames read (every 10th tick, 10–12,000) | 1,200 |
| Frames with an unheld track | 6, each with exactly one: 760 (T1.13, T006), 2,450 (T1.22, T010), 3,150 (T1.22, T010), 4,800 (T39.0, T002), 5,690 (T21.64, T015), 7,200 (T23.11, T017) |
| First sampled tick with exactly one unheld track | 760, T1.13 (T006), of 6 tracks |
| Frames with a drone handing over | 73 |
| T+01:00 (600), T+05:10 (3,100), 4,200, 6,000 | no unheld track and no handover at any of them (5, 11, 12 and 12 tracks) |
| Each unheld spell near a sampled one, tick by tick | 247 (T39.0); 248 (T13.4); 313 (T13.6); 760; 2,450; 2,509 (T27.4); 3,148–3,152 (T1.22); 4,799–4,803 (T39.0); 5,690; 5,705 (T21.64); 7,200 |
| D21's handover | 260–379 |

Every tick of the run, read from the engine directly (Node's WASM build of the same commit, the same
rule, `tools/parity/parity.sh`'s package), names the same spells and adds those between the windows
above: 1,435; 1,479; 2,177; 2,603–2,605 (T1.22); 8,608; 8,725; 9,408; 10,063; 10,083; 11,096;
11,803; 11,905. Every one lasts five ticks or fewer.

What the spells are:

- **760 and 2,450.** A track the station confirms on a tick when its custodians' wins are not yet
  in a heartbeat it has heard. It is unheld for that tick alone, until the next heartbeat. 760 is
  T006's confirmation, 2,450 T010's.
- **3,148–3,152.** The station's match's known limit (`Sim::picture_held_track`). T010 is
  re-estimated at 3,147, between two of D48's heartbeats, and the constant-velocity back-prediction
  does not recover where it stood at the report. The link names T001 until D48's next heartbeat
  restores it at 3,153.

Before the station's links (`docs/perf/m2a/unheld-scan.md`, the drones' own duties), the sampled
unheld frames were 1,640, 2,600, 5,230, 7,190 and 11,180. T1.22 was unheld from 2,596 to 2,604;
under the station's links it is unheld at 2,450, 2,603–2,605 and 3,148–3,152.

## The scenes this scan re-pins

Each scene moves to the first sampled tick where its condition holds. Only the tick and its comment change.

| Scene | Was | Now | Why |
|---|---|---|---|
| `smoke.spec.ts`'s reference scenes (310, the unheld one, 3,100) | 2,600 | 760 | The first sampled tick with an unheld track, T1.13 at its confirmation. It moves with `ONE_UNHELD_TICK`. |
| `readability.spec.ts`'s `ONE_UNHELD_TICK`, and the track its check expects | 2,600, `T1.22` | 760, `T1.13` | The first sampled tick with exactly one unheld track. It also places the MIL-STD-1472H block's held-against-hollow reading: at 760, 5 held tracks and 1 unheld. |
| `smoke.spec.ts`'s unheld track card (T010, origin 1, seq 22) | 2,598 | 2,450 | The first sampled tick where T010 is unheld: its confirmation. |
| `smoke.spec.ts`'s laptop strip, R2's reference state at T+04:20 (Valley Watch and Valley Watch (radio)) | 2,600 | 2,600, its breakdown injected | Not re-pinned. See below. |

**The laptop strip** needs the custody breakdown `1 unheld · 1 untracked`: 11 tracks, one of them
unheld.

- Under the station's links, the only sampled tick of seed 1 that gives it, on both worlds, is 3,150.
  The others: 760 gives `1 unheld · 6 untracked`, 2,450 `1 unheld · 2 untracked`, and 4,800 and
  7,200 `1 unheld`.
- 3,150 is inside the match's known-limit spell, so pinning there would tie a layout test to that
  artifact.
- The strip's rule is layout, so the test keeps R2's state and checks. Once each seek to 2,600 has
  landed, paused, it takes T010's custody links out of the frame shown, as the lists test takes a
  track's out, and reads `1 unheld · 1 untracked` on screen before the layout checks (the controller's
  ruling).
- R2's figures are unchanged: the full layout's first cut below 1,490.1 px, and the name gone below
  1,215.3 px.

## How it was made

- **Code.** The web app as built at `f089135` with Task 5's web changes on top (`npm run wasm && npm
  run build` in `web/`).
- **Server.** `npx vite preview --port 5299 --strictPort` in `web/`, started and stopped by
  Playwright's `webServer`. The page is `/?seed=1&lookahead=0` at 1600 × 900, as the old scan opened
  it.
- **Pass 1.** For each tick, it seeks with the store (`pause()`, then `await seek(tick)`) and reads
  `curr`.
  - An operator track is unheld when no link names it, which is `hudMath.unheldTracks`'s rule.
  - The strides and field offsets are read from `web/src/transport/frame.ts`: `TRACK_STRIDE` 14 and
    `LINK_STRIDE` 4. The old scan read 13, the stride before M1.5b's station numbers.
  - Handovers are links of kind 1.
- **Fine.** It seeks every tick within ±60 of each sampled unheld tick, 230–390, and within ±10 of
  600 and 3,100, in ascending order, and records `[tick, unheld tracks, their numbers, drones
  handing over]` by pass 1's rule.
- **Every tick.** A Node script steps the WASM build tick by tick and applies the same rule to
  `operatorTracks()` and `custodyLinks()`.
- **The figures** are the raw output, read by a one-off `node` summary. The scan spec stayed outside
  the repository.

The pass 1 read, as run (`TRACK`, `LINK`, `TRACK_STRIDE` and `LINK_STRIDE` imported from
`../src/transport/frame`):

```ts
const frameAt = (t: number) =>
  page.evaluate(
    async ({ tick, k }) => {
      const s = window.__skeinStore.getState();
      s.pause();
      await s.seek(tick);
      const c = window.__skeinStore.getState().curr!;
      const unheld: string[] = [];
      for (let o = 0; o + k.track <= c.tracks.length; o += k.track) {
        const [origin, seq] = [c.tracks[o + k.origin], c.tracks[o + k.seq]];
        let held = false;
        for (let i = 0; i + k.link <= c.links.length && !held; i += k.link) held = c.links[i + k.lo] === origin && c.links[i + k.ls] === seq;
        if (!held) unheld.push(`T${origin}.${seq}`);
      }
      const handover: number[] = [];
      for (let i = 0; i + k.link <= c.links.length; i += k.link) if (c.links[i + k.kind] === 1) handover.push(c.links[i + k.drone]);
      return { tick: c.tick, unheld, handover, tracks: c.tracks.length / k.track };
    },
    { tick: t, k: { track: TRACK_STRIDE, link: LINK_STRIDE, origin: TRACK.origin, seq: TRACK.seq, lo: LINK.origin, ls: LINK.seq, kind: LINK.kind, drone: LINK.drone } },
  );
for (let t = 10; t <= 12000; t += 10) pass1.push(await frameAt(t));
```
