import { expect, test } from '@playwright/test';

/*
 * The §8.2 probe runs in the page on any machine (`?probe=1`, `src/probe/probe.ts`); the laptop and
 * the phone run it from a LAN preview, where nobody can debug it. This checks, headless and so with
 * figures that mean nothing, that its light run finishes and shows a result with every section
 * filled, on the small test world so it adds little load beside the other suites.
 */
test('the §8.2 probe runs in the page and shows its result, ready to copy', async ({ page }) => {
  // About 21 s here, beside the a11y suite too. The probe's waits are bounded: the load watch 20 s at
  // most after the first frame, and with `coverWait=30` its waits for the look-ahead end by 30 s after
  // it; then 10 s of playback and 4 s at rest. So about 45 s after the first frame, besides the
  // CPU-bound steps (about 3.6 times slower on CI): well inside the 150 s wait for the result below.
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
  expect(r.probe).toBe('m1-5a-1');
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
  expect(r.playback.frames.count).toBeGreaterThan(0);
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
