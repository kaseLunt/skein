import { type Page, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/*
 * Screenshots of the operator view for the controller and reviewers, one set per task (opt-in):
 *   CAPTURE=1 npx playwright test --grep @capture
 * Written to web/captures/m1c/<name>.png, which git ignores; Playwright clears test-results on
 * every run. Valley Watch, seed 1, paused on a fixed tick.
 */

/** web/captures/m1c/, resolved from this file so captures land there whatever the working directory. */
const OUT = fileURLToPath(new URL('../captures/m1c/', import.meta.url));

interface CaptureStore {
  getState(): {
    session: object | null;
    curr: { tick: number } | null;
    pause(): void;
    seek(tick: number): Promise<void>;
  };
}

/** Open Valley Watch (seed 1) at `width × height`, paused on `tick`, with the scene rendered. */
export async function openAt(page: Page, tick: number, width = 1600, height = 900): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/?seed=1');
  await page.waitForFunction(() => (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState().session !== null);
  await page.evaluate(async (t) => {
    const s = (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState();
    s.pause();
    await s.seek(t);
  }, tick);
  // Let a few display frames render after the seek.
  await page.waitForTimeout(800);
}

test('@capture the operator view', async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(OUT, { recursive: true });
  await openAt(page, 3100);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100.png') });
  // 3D perspective, one keypress away (spec §9 rule 3).
  await page.keyboard.press('p');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-3d.png') });
  // And back: the return lands on the map at the scale it left.
  await page.keyboard.press('m');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-map-again.png') });
});
