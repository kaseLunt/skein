import AxeBuilder from '@axe-core/playwright';
import { type Page, expect, test } from '@playwright/test';
import { LINK } from '../src/transport/frame';

/*
 * Axe's colour-contrast rule on the running app (spec §8.1 "Accessibility"; WCAG 2.1 AA, 1.4.3):
 * the text the browser renders, in the states a visitor meets. Text over the map canvas, whose
 * background axe cannot read, comes back "incomplete" and is counted, not judged; the label pills and
 * the stage chrome are checked against the lit terrain on the tokens (`readability.test.ts`).
 */

interface Store {
  getState(): {
    session: object | null;
    curr: { links: Float32Array } | null;
    pause(): void;
    seek(tick: number): Promise<void>;
    select(s: { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number } | null): void;
    setLens(lens: 'picture' | 'truth'): void;
  };
}
type Win = { __skeinStore: Store };

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1600, height: 900 });
  // No look-ahead: these scenes do not need it, and it would take a core from the suite (CI has two).
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = (window as unknown as Win).__skeinStore.getState();
    s.pause();
    await s.seek(4200);
  });
}

test('text contrast meets WCAG AA on the running app: the map, a selected drone and track, Truth, the keys list', async ({ page }) => {
  // About 22 s here alone and 39 s beside the probe (the 'after' project runs both at once); CI runs
  // the browser suites about 3.6 times slower, so about 140 s.
  test.setTimeout(240_000);
  await open(page);
  const scenes: [string, () => Promise<unknown>][] = [
    ['map', async () => {}],
    [
      'drone selected',
      () =>
        page.evaluate((drone) => {
          const s = (window as unknown as Win).__skeinStore.getState();
          s.select({ kind: 'drone', id: s.curr!.links[drone] });
        }, LINK.drone),
    ],
    [
      'track selected',
      () =>
        page.evaluate((link) => {
          const s = (window as unknown as Win).__skeinStore.getState();
          s.select({ kind: 'track', origin: s.curr!.links[link.origin], seq: s.curr!.links[link.seq] });
        }, LINK),
    ],
    ['truth', () => page.evaluate(() => (window as unknown as Win).__skeinStore.getState().setLens('truth'))],
    ['keys list', () => page.keyboard.press('?')],
  ];
  const failures: string[] = [];
  for (const [name, set] of scenes) {
    await set();
    await page.waitForTimeout(700);
    const r = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    const checked = r.passes.reduce((n, p) => n + p.nodes.length, 0);
    const unread = r.incomplete.reduce((n, p) => n + p.nodes.length, 0);
    console.log(JSON.stringify({ scene: name, checked, unread, violations: r.violations.reduce((n, v) => n + v.nodes.length, 0) }));
    // The check reads real text in every scene: the HUD, the timeline and, when open, the panel and the keys list.
    expect(checked, name).toBeGreaterThan(10);
    for (const v of r.violations) for (const n of v.nodes) failures.push(`${name}: ${n.target.join(' ')}: ${n.failureSummary ?? ''}`);
  }
  expect(failures).toEqual([]);
});
