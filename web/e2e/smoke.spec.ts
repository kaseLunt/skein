import { expect, test } from '@playwright/test';

interface TestStore {
  getState(): {
    curr: { tick: number } | null;
    session: { durationTicks: number } | null;
    playing: boolean;
    seek(tick: number): Promise<void>;
    setRate(ticksPerSecond: number): void;
    play(): void;
    pause(): void;
  };
}

declare global {
  interface Window {
    __skeinStore: TestStore;
  }
}

test('loads the test world, renders and simulates without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?scenario=/test-ridges.json&seed=1');
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) > 20);
  await expect(page.getByTestId('clock')).not.toHaveText('00:00');
  expect(errors).toEqual([]);
});

test('seeking lands exactly on the requested tick and past the end clamps', async ({ page }) => {
  await page.goto('/?scenario=/test-ridges.json&seed=1');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const ticks = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(1234);
    const a = window.__skeinStore.getState().curr?.tick;
    await s.seek(10);
    const b = window.__skeinStore.getState().curr?.tick;
    await s.seek(10_000_000);
    const c = window.__skeinStore.getState().curr?.tick;
    return [a, b, c, s.session?.durationTicks];
  });
  expect(ticks).toEqual([1234, 10, 6000, 6000]);
});

test('rapid seeks settle on the last target', async ({ page }) => {
  await page.goto('/?scenario=/test-ridges.json&seed=1');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const tick = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await Promise.all([s.seek(500), s.seek(3000), s.seek(1500), s.seek(4200)]);
    return window.__skeinStore.getState().curr?.tick;
  });
  expect(tick).toBe(4200);
});

test('playback continues after reaching the end and seeking back', async ({ page }) => {
  await page.goto('/?scenario=/test-ridges.json&seed=1');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.setRate(160);
    s.play();
    await s.seek(s.session!.durationTicks);
    // Stay at the end long enough for the worker's loop to run there.
    await new Promise((resolve) => setTimeout(resolve, 500));
    await s.seek(100);
  });
  // No Play press in between: the simulation must move on by itself.
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) > 100, undefined, {
    timeout: 5_000,
  });
  expect(await page.evaluate(() => window.__skeinStore.getState().playing)).toBe(true);
});

test('shows a readable error for a missing scenario', async ({ page }) => {
  await page.goto('/?scenario=/does-not-exist.json');
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Could not start the simulation');
  await expect(alert).toContainText('does-not-exist.json');
  await expect(alert).toContainText('not found');
});
