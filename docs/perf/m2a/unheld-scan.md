# `unheld-scan.json`: provenance

Where Valley Watch, seed 1, shows an unheld operator track or a drone handing over since custodians
keep station (OD17a). The figures come from the web app itself, through the same frame and label
layer the operator sees. It is the evidence for `web/e2e/smoke.spec.ts`'s reference scenes (ticks
310 and 2,600) and for the release note's "unheld at 5 of 1,200 sampled ticks". The M2a final review
reproduced the five ticks independently, in Node's WASM with `hudMath.unheldTracks`'s rule.

## Results

| Reading | Value |
|---|---|
| Frames read (every 10th tick, 10–12,000) | 1,200 |
| Frames with an unheld track | 5: 1,640 (T13.6), 2,600 (T1.22), 5,230 (T39.0), 7,190 (T23.11), 11,180 (T23.11) |
| Frames with a drone handing over | 38 |
| T+01:00 (600), T+05:10 (3,100), 4,200, 6,000 | no unheld track and no handover at any of them |
| Each unheld spell, tick by tick | 1,640; 2,596–2,604; 5,230–5,232 (T39.0, then T38.2); 7,184–7,190 (T21.64, T23.11, with gaps); 11,180–11,181 and 11,185 |
| D21's handover | 259–369 |
| Label layer at the 5 unheld frames | the `unheld` alert renders, and every check `smoke.spec.ts:620` makes passes in Picture and in Truth |

A spell that falls between two sampled ticks lasts at most 9 ticks, so no unheld spell on this seed
lasts longer than 2,596–2,604.

## How it was made

- **Code.** The web app as built in M2a's close-out (`npm run wasm && npm run build` in `web/`, at
  `3b55ea7`). The engine is unchanged through the branch's last commit, and `web/`'s application is
  unchanged since M1.
- **Server.** `npx vite preview --port 5293 --strictPort` in `web/`, started and stopped by
  Playwright's `webServer`. The page is `/?seed=1&lookahead=0` at 1600 × 900, as
  `smoke.spec.ts:620` opens it.
- **Pass 1** seeks each tick with the store (`pause()`, then `await seek(tick)`) and reads `curr`.
  An operator track (`TRACK_STRIDE` 13: origin, seq, …) is unheld when no link (`LINK_STRIDE` 4:
  drone, origin, seq, kind) names it, which is `hudMath.unheldTracks`'s rule. Handovers are links of
  kind 1.
- **Pass 2**, at each frame with an unheld track and at each frame with a handover but no unheld
  track, waits 1 s and reads the label layer exactly as `smoke.spec.ts:620` does: the tier, the
  labels shown, overlapping and closer-than-2 px pairs, `data-hidden-high`, track and badge labels,
  and the labels of priority 6 or more (the alerts). It then reads it again in the Truth lens (key
  `2`).
- **Fine** seeks every tick within ±60 of 1,640, 2,600, 5,230, 7,190, 11,180, 5,890 and 7,200, and
  within ±80 of 310. It records `[tick, unheld tracks, drones handing over]`, using pass 1's rule.
- **The file** is the three runs' raw outputs, joined unedited by a one-off `node` script:
  `{ about, scenario, seed, url, viewport, pass1, pass2, fine }`.

The pass 1 and pass 2 read, as run (a Playwright spec outside the repository, so it imported
`@playwright/test` from `web/node_modules` by absolute path):

```js
const frameAt = (t) => page.evaluate(async (tick) => {
  const s = window.__skeinStore.getState();
  s.pause();
  await s.seek(tick);
  const c = window.__skeinStore.getState().curr;
  const unheld = [];
  for (let o = 0; o + 13 <= c.tracks.length; o += 13) {
    const [origin, seq] = [c.tracks[o], c.tracks[o + 1]];
    let held = false;
    for (let i = 0; i + 4 <= c.links.length && !held; i += 4) held = c.links[i + 1] === origin && c.links[i + 2] === seq;
    if (!held) unheld.push(`T${origin}.${seq}`);
  }
  let handover = 0;
  for (let i = 0; i + 4 <= c.links.length; i += 4) handover += c.links[i + 3] === 1 ? 1 : 0;
  return { tick: c.tick, unheld, handover, tracks: c.tracks.length / 13 };
}, t);
for (let t = 10; t <= 12000; t += 10) pass1.push(await frameAt(t));
// pass 2: for each unheld frame and each handover-only frame: frameAt(tick), wait 1 s, read the
// label layer (the labels() function of smoke.spec.ts:620, with LABEL_GAP_PX = 2), press '2', wait
// 1 s, read it again, press '1'.
```
