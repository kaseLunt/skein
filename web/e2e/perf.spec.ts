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

/** Opens the app at `/?{query}`, whose `probe=` names the probe's mode, and returns the result the probe shows. */
async function probe(page: Page, query: string): Promise<{ throttle: { reasons: string[] } } & Record<string, unknown>> {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`/?${query}`);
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

/**
 * The light probe in a browser of its own, launched without vsync and the frame-rate limit, so the interval between
 * animation frames is the frame's own cost rather than the monitor's refresh interval. Its dropped-frame share means
 * nothing there: tagged, the table prints none.
 */
async function uncapped(headless: boolean, baseURL: string | undefined, query: string, name: string): Promise<Record<string, unknown>> {
  const browser = await chromium.launch({ headless, args: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  try {
    const page = await browser.newPage({ baseURL });
    const out = await probe(page, query);
    write(name, { ...out, heldToDisplay: false });
    expect(out).not.toHaveProperty('error');
    expect(out.throttle.reasons, 'a throttled run: rerun with the window in front').toEqual([]);
    return out;
  } finally {
    await browser.close();
  }
}

test('@perf the §8.2 probe on Valley Watch', async ({ page, headless }) => {
  test.skip(headless, 'the perf probe runs headed: headless Chromium renders in software');
  test.setTimeout(480_000);
  const out = await probe(page, 'seed=1&probe=1');
  write('probe-desktop.json', { ...out, heldToDisplay: true });
  expect(out).not.toHaveProperty('error');
  expect(out.throttle.reasons, 'a throttled run: rerun with the window in front').toEqual([]);
});

test('@perf contested Valley Watch with the source on during 16× playback', async ({ page, headless }) => {
  test.skip(headless, 'the perf probe runs headed: headless Chromium renders in software');
  test.setTimeout(480_000);
  // The existing probe plays from tick 3000 for 10 wall seconds at 16×. The source window is
  // [3000, 9000), so the whole measured playback interval must stay inside that window.
  const out = await probe(page, 'seed=1&probe=1&scenario=/valley-watch-contested.json&at=300');
  write('probe-desktop-contested.json', { ...out, heldToDisplay: true });
  expect(out).not.toHaveProperty('error');
  expect(out.throttle.reasons, 'a throttled run: rerun with the window in front').toEqual([]);
  const playback = out.playback as { fromTick: number; reachedTick: number };
  expect(playback.fromTick).toBe(3000);
  expect(playback.reachedTick).toBeGreaterThan(playback.fromTick);
  expect(playback.reachedTick).toBeLessThan(9000);
});

// At a display refresh above 60 Hz, the uncapped variant judges actual frame cost rather than
// a count of missed display intervals. Keep the same source-active scene as the full probe.
test('@perf frame cost on contested Valley Watch with the source on, frames not held to the display', async ({ headless, baseURL }) => {
  test.skip(headless, 'the perf probe runs headed: headless Chromium renders in software');
  test.setTimeout(480_000);
  const out = await uncapped(headless, baseURL, 'seed=1&probe=light&scenario=/valley-watch-contested.json&at=300', 'probe-desktop-contested-uncapped.json');
  for (const key of ['playback', 'playbackImagery']) {
    const playback = out[key] as { fromTick: number; reachedTick: number };
    expect(playback.fromTick).toBe(3000);
    expect(playback.reachedTick).toBeGreaterThan(playback.fromTick);
    expect(playback.reachedTick).toBeLessThan(9000);
  }
});

test('@perf frame cost on Valley Watch, frames not held to the display', async ({ headless, baseURL }) => {
  test.skip(headless, 'the perf probe runs headed: headless Chromium renders in software');
  test.setTimeout(480_000);
  await uncapped(headless, baseURL, 'seed=1&probe=light', 'probe-desktop-uncapped.json');
});

/*
 * M2a's layers at their heaviest (M2 §12; design §7): Cut Off, seed 1, its 16× playback from T+06:00 (`at=360`, OD26's
 * scene, a minute into the cut) through the heal at T+07:00, the Tracks list and a held track's card open, as the probe's
 * frame row has them. In Truth with the Comms layer on, the true links (weak, one-way, cut at the selection), the drone
 * ghosts and their error lines, the silent group's badges and labels and the Mesh all draw; in Picture the outlines draw
 * in the links' place (Task 11's ruling (c)). The stop rule (U5): a p95 missed with Comms on and met in Picture gates
 * RADIO_LINK's posting on the layer.
 */
const CUT_OFF = 'scenario=/cut-off.json&seed=1&at=360';

test('@perf frame cost on Cut Off at the cut, Truth and Comms on', async ({ headless, baseURL }) => {
  test.skip(headless, 'the perf probe runs headed: headless Chromium renders in software');
  test.setTimeout(480_000);
  await uncapped(headless, baseURL, `${CUT_OFF}&lens=truth&comms=1&probe=light`, 'probe-cut-off-truth-comms-uncapped.json');
});

test('@perf frame cost on Cut Off at the cut, Picture', async ({ headless, baseURL }) => {
  test.skip(headless, 'the perf probe runs headed: headless Chromium renders in software');
  test.setTimeout(480_000);
  await uncapped(headless, baseURL, `${CUT_OFF}&comms=1&probe=light`, 'probe-cut-off-picture-uncapped.json');
});
