import { type Page, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/*
 * Screenshots of the operator view for the controller and reviewers, one set per task (opt-in):
 *   CAPTURE=1 npx playwright test --grep @capture
 * Written to web/captures/m1c/<name>.png, which git ignores; Playwright clears test-results on
 * every run. Valley Watch, seed 1, paused on a fixed tick.
 */

const OUT = 'captures/m1c';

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
  await page.screenshot({ path: `${OUT}/valley-watch-3100.png` });
});
