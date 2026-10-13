import { expect, test } from '@playwright/test';

/*
 * The §8.2 probe runs in the page on any machine (`?probe=1`, `src/probe/probe.ts`); the laptop and
 * the phone run it from a LAN preview, where nobody can debug it. This checks, headless and so with
 * figures that mean nothing, that its light run finishes and shows a result with every section
 * filled, on the small test world so it adds little load beside the other suites.
 */
test('the §8.2 probe runs in the page and shows its result, ready to copy', async ({ page }) => {
  // About 28 s here (27.7, 27.8 and 29.1 s, M1.5d Task 10; 21 s before it added the cold load's rest, the card and the
  // Imagery attempt). The probe's waits are bounded: the load watch 20 s at most after the first frame, the network's
  // rest 30 s at most (about 2 s: a rest of 2 s after the last fetch), and with `coverWait=30` its waits for the
  // look-ahead end by 30 s after the first frame; then the Tracks list's held row 5 s at most, 10 s of playback, the
  // Imagery attempt, which ends on the store's refusal (no drape is waited for), and 4 s at rest. So about 50 s after the
  // first frame, besides the CPU-bound steps (about 3.6 times slower on CI): inside the 150 s wait for the result below.
  // Exempt from the suite's CI rule (local × 5.5 × 1.6, which gives 185 s; Task 8 review M6): most of
  // its time is those waits, bounded by the wall clock, not frames drawn in software, and Test Ridges
  // has no context ring to draw.
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?scenario=/test-ridges.json&seed=1&probe=light&coverWait=30');
  await expect(page.getByTestId('probe-status')).toBeVisible({ timeout: 90_000 });
  // Its stages are announced from a live region always on the page, not the pill, which mounts with its words (N-1).
  await expect(page.getByTestId('probe-status')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.getByTestId('probe-announce')).toHaveText(/^Probe running: /);
  const result = page.getByTestId('probe-result');
  await expect(result).toBeVisible({ timeout: 150_000 });
  const r = JSON.parse(await result.inputValue());
  expect(r).not.toHaveProperty('error');
  expect(r.probe).toBe('m2a-2');
  // The build it measured (P21): the commit the app was built from.
  expect(r.buildCommit).toMatch(/^[0-9a-f]{7,}(-dirty)?$|^unknown$/);
  // What the URL set: the worker's options and each wait for the look-ahead (M-5).
  expect(r.options).toEqual({ lookAhead: true, snapshotBudgetBytes: null, coverWaitMs: 30_000 });
  // The browser by name and version, never the user-agent string (OD3).
  expect(r.environment).not.toHaveProperty('userAgent');
  expect(r.environment.browser.name).toMatch(/Chrom/);
  expect(r.load.firstFramePaintMs).toBeGreaterThan(0);
  // Software rendering makes every frame a long task, so headless there may be no quiet 5 s (null).
  expect(r.load).toHaveProperty('timeToInteractiveMs');
  // Test Ridges has no context ring: none arrives to set beside time to interactive.
  expect(r.load.contextRing).toBeNull();
  expect(r.definitions.contextRing).toBeTruthy();
  // The cold load (E15), once the network rests (with no ring to wait for): the worker's fetches included, which the page's
  // resource timing never sees (the WASM and the scenario load only there), and no imagery.
  const bytes = r.load.transferredBytes;
  expect(bytes.rested).toBe(true);
  expect([bytes.resources.page > 0, bytes.resources.worker >= 3]).toEqual([true, true]);
  expect([bytes.byKind.wasm > 0, bytes.byKind.scenario > 0, bytes.byKind.tile > 0, bytes.byKind.script > 0, bytes.imagery]).toEqual([true, true, true, true, 0]);
  expect(bytes.total).toBe(Object.values(bytes.byKind as Record<string, number>).reduce((a, b) => a + b, 0));
  // The page itself counted; a cold cache, nothing from it; the probe's own chunk left out, and named; Test Ridges's ring
  // load settled as none, so nothing waited for one (Task 10 review m-3 to m-5).
  expect([bytes.byKind.document > 0, bytes.fromCache, bytes.ring]).toEqual([true, 0, 'none']);
  expect(bytes.leftOut).toEqual([expect.stringMatching(/^ProbePanel-[\w-]+\.js$/)]);
  expect(r.definitions.transferredBytes).toBeTruthy();
  // Without ?at= the probe plays from tick 3000, as every probe before M2a did, and measures the page at rest at once,
  // with no wait for a start seek (M2a Task 14 review m-4: the call site and the rest wait, pinned end to end).
  expect([r.playback.target, r.restAfterStartSeek]).toEqual([3000, null]);
  // 16× playback with design §7's view: the Tracks list open and a track's card, in Relief, drawn without the drape.
  expect(r.playback.card).toMatch(/^track:/);
  expect([r.playback.basemap, r.playback.drapedFrames]).toEqual(['relief', 0]);
  expect(r.playback.frames.count).toBeGreaterThan(0);
  // Its long animation frames (Chromium reports them) and its panel updates, each timed.
  expect(r.playback.costs.longAnimationFrames.over).toBeGreaterThanOrEqual(0);
  expect(r.playback.costs.panelUpdateMs.n).toBeGreaterThan(0);
  expect(r.playback.costs.panelUpdates).toBeGreaterThanOrEqual(r.playback.costs.panelUpdateMs.n);
  for (const d of ['card', 'longAnimationFrames', 'panelUpdateMs', 'playbackImagery', 'imageryAbsent', 'basemapFirst', 'interaction']) expect(r.definitions[d], d).toBeTruthy();
  // Test Ridges has no imagery: the Imagery figures are null, with the store's own words, and nothing waited for a drape.
  expect([r.playbackImagery, r.interaction.basemapFirst, r.imageryAbsent]).toEqual([null, null, 'This terrain has no imagery: the map stays on Relief']);
  // The light run takes no interactions: the basemap's five switches are the full run's.
  expect(r.interaction).not.toHaveProperty('basemapSwitch');
  expect(r.playback.stepMs.n).toBeGreaterThan(0);
  expect(r.playback.costs.receiveFrameMs.n).toBe(r.playback.stepMs.n);
  // The frame verdict under vsync (P10): the dropped-frame share and the main thread's work per frame.
  expect(r.playback.droppedFrames).toBeGreaterThanOrEqual(0);
  expect(r.playback.frameWorkMs.n).toBeGreaterThan(0);
  expect(r.definitions.droppedFrames).toBeTruthy();
  expect(r.definitions.frameWorkMs).toBeTruthy();
  // Every frame the worker posted carries when it had the frame's state.
  expect(r.framesWithoutTime).toBe(0);
  // Every label update counted, and as many timed as the buffer holds.
  expect(r.playback.costs.labelUpdates).toBeGreaterThanOrEqual(r.playback.costs.labelUpdateMs.n);
  // The light run seeks within the look-ahead's reach, so its cover from load is measured, unassisted:
  // the small world's is about 1 s here. Its pace window is that short, so the pace may say why it is null.
  expect(r.lookahead.coverFromLoad.ended).toBe('covered');
  expect(r.lookahead.coverFromLoad.ms).toBeGreaterThan(0);
  expect(r.lookahead.pace.fromLoad.ticksPerSecond === null).toBe(r.lookahead.pace.fromLoad.reason !== null);
  expect(r.memory.snapshots).toBeGreaterThan(0);
  expect(r.memory.snapshotBytes).toBeLessThanOrEqual(r.memory.budgetBytes);
  expect(r.memory.wasmBytes).toBeGreaterThan(0);
  // The throttle check has both of its signals: the page at rest after the run, and its visibility.
  expect(r.throttle.idleFrameAfterMs).toBeGreaterThan(0);
  expect(r.throttle).toHaveProperty('hiddenMs');
  await expect(page.getByTestId('probe-status')).toHaveCount(0);
  await expect(page.getByTestId('probe-announce')).toHaveText('Probe finished: its result is selected, ready to copy.');
  // The result is selected, so a copy takes all of it even where the clipboard API is missing.
  const selected = await result.evaluate((el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart === el.value.length);
  expect(selected).toBe(true);
});

test('the probe with ?at= plays from that second and first waits, paused, for the start seek to land and the canvas to rest (U14; M2a Task 14 review m-4)', async ({ page }) => {
  // The same light run on the small test world, at=360: the app seeks to tick 3600 at load. About 30 s here, the waits
  // bounded as above (the start seek's landing and the canvas's rest add about a second): the same 180 s budget.
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?scenario=/test-ridges.json&seed=1&probe=light&coverWait=30&at=360');
  const result = page.getByTestId('probe-result');
  await expect(result).toBeVisible({ timeout: 150_000 });
  const r = JSON.parse(await result.inputValue());
  expect(r).not.toHaveProperty('error');
  expect(r.probe).toBe('m2a-2');
  // Asked to play from 3600, the URL's second; the light run starts there, or within the look-ahead's reach.
  expect(r.playback.target).toBe(3600);
  expect(r.playback.fromTick).toBeLessThanOrEqual(3600);
  // The rest wait ran: it waited for the start seek to land and the canvas to rest, and rested at or past 3600.
  expect(r.restAfterStartSeek).not.toBeNull();
  expect(r.restAfterStartSeek.waitedMs).toBeGreaterThanOrEqual(0);
  expect(r.restAfterStartSeek.tick).toBeGreaterThanOrEqual(3600);
  expect([r.definitions.target, r.definitions.restAfterStartSeek].every(Boolean)).toBe(true);
  expect(r.throttle.idleFrameMs).toBeGreaterThan(0);
});
