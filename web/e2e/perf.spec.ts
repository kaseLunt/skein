import { type Page, chromium, expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/*
 * The §8.2 probe on this machine (opt-in, headed: headless Chromium renders in software):
 *   PERF=1 npx playwright test --grep @perf --headed
 * It opens the app with `?probe=1`, which measures itself in the page (`src/probe/probe.ts`), the
 * same code the laptop and the phone run from a LAN preview, and writes the result the page shows
 * to web/captures/perf/, which git ignores. A throttled run (the window hidden, or the page slower at
 * rest after the run than before it) fails after writing its figures: rerun it with the window in
 * front. A slow run is not throttled: its figures are the result.
 */

/** web/captures/perf/, resolved from this file whatever the working directory. */
const OUT = fileURLToPath(new URL('../captures/perf/', import.meta.url));

async function probe(page: Page, mode: string, scenario?: string): Promise<{ throttle: { reasons: string[] } } & Record<string, unknown>> {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`/?seed=1&probe=${mode}${scenario ? `&scenario=${encodeURIComponent(scenario)}` : ''}`);
  await page.bringToFront();
  const result = page.getByTestId('probe-result');
  // The full probe takes about 2 min here; its waits for the look-ahead are 3 min at most each.
  await expect(result).toBeVisible({ timeout: 420_000 });
  return JSON.parse(await result.inputValue());
}

function write(name: string, out: object): void {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, name), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out));
}

test('@perf the §8.2 probe on Valley Watch', async ({ page, headless }) => {
  test.skip(headless, 'the perf probe runs headed: headless Chromium renders in software');
  test.setTimeout(480_000);
  const out = await probe(page, '1');
  write('probe-desktop.json', { ...out, heldToDisplay: true });
  expect(out).not.toHaveProperty('error');
  expect(out.throttle.reasons, 'a throttled run: rerun with the window in front').toEqual([]);
});

test('@perf contested Valley Watch with the source on during 16× playback', async ({ page, headless }) => {
  test.skip(headless, 'the perf probe runs headed: headless Chromium renders in software');
  test.setTimeout(480_000);
  // The existing probe plays from tick 3000 for 10 wall seconds at 16×. The source window is
  // [3000, 9000), so the whole measured playback interval must stay inside that window.
  const out = await probe(page, '1', '/valley-watch-contested.json');
  write('probe-desktop-contested.json', { ...out, heldToDisplay: true });
  expect(out).not.toHaveProperty('error');
  expect(out.throttle.reasons, 'a throttled run: rerun with the window in front').toEqual([]);
  const playback = out.playback as { fromTick: number; reachedTick: number };
  expect(playback.fromTick).toBe(3000);
  expect(playback.reachedTick).toBeGreaterThan(playback.fromTick);
  expect(playback.reachedTick).toBeLessThan(9000);
});

test('@perf frame cost on Valley Watch, frames not held to the display', async ({ headless, baseURL }) => {
  test.skip(headless, 'the perf probe runs headed: headless Chromium renders in software');
  test.setTimeout(480_000);
  // Without vsync and the frame-rate limit, the interval between animation frames is the frame's
  // own cost rather than the monitor's refresh interval.
  const browser = await chromium.launch({ headless, args: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  try {
    const page = await browser.newPage({ baseURL });
    const out = await probe(page, 'light');
    // Its dropped-frame share means nothing: tagged, the table prints none.
    write('probe-desktop-uncapped.json', { ...out, heldToDisplay: false });
    expect(out).not.toHaveProperty('error');
    expect(out.throttle.reasons, 'a throttled run: rerun with the window in front').toEqual([]);
  } finally {
    await browser.close();
  }
});
