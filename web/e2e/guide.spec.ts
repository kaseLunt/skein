import AxeBuilder from '@axe-core/playwright';
import { type Page, expect, test } from '@playwright/test';
import { DISMISSED_KEY } from '../src/guide/dismissal';
import { SOURCE_URL } from '../src/guide/links';
import { STEPS, rateOf, viewAt } from '../src/guide/steps';
import { stepUrl } from '../src/guide/url';
import type { useStore } from '../src/state/store';
import { bannerCovered, ciTimeout, mutedText, symbolsUnder } from './frame';

/*
 * The guide on the running app (docs/specs/2026-11-20-guide-and-tour.md): the welcome on a bare first visit, the tour's five
 * steps, Back, Next and Exit, `G`, About, and axe on the card and on About. Every other suite starts with the welcome
 * answered (`playwright.config.ts`); the tests of the welcome itself start as a first visit does, with nothing stored.
 */

type Win = { __skeinStore: typeof useStore; __skeinStage: { left: number; top: number; right: number; bottom: number } };

/** A first visit's storage: nothing remembered. */
const FIRST_VISIT = { cookies: [], origins: [] };

const card = (page: Page) => page.getByTestId('guide');
const started = (page: Page) => page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().session !== null, undefined, { timeout: 60_000 });
/** The page's path and query, as the address bar has them. */
const address = (page: Page) => page.evaluate(() => `${window.location.pathname}${window.location.search}`);
/** What the store holds that a step sets. */
const view = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as Win).__skeinStore.getState();
    return { lens: s.lens, comms: s.layers.comms, select: s.selection === null ? null : s.selection.kind === 'drone' ? `D${s.selection.id}` : 'track', rate: s.rate, playing: s.playing };
  });
/** Pause and stand on `tick` exactly, so a figure is read at a tick the engine fixes on any machine. */
async function standAt(page: Page, tick: number): Promise<void> {
  await page.evaluate(async (t) => {
    const s = (window as unknown as Win).__skeinStore.getState();
    s.pause();
    await s.seek(t);
  }, tick);
  await page.waitForFunction((t) => {
    const s = (window as unknown as Win).__skeinStore.getState();
    return s.landed === t && s.seekTo === null;
  }, tick, { timeout: 60_000 });
}

/** Axe's contrast rule and the structure rules named, within `within`: the violations, and how many text nodes it read. */
async function axe(page: Page, within: string, rules: string[]): Promise<{ violations: string[]; checked: number; read: string[] }> {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve))));
  const r = await new AxeBuilder({ page }).include(within).withRules(['color-contrast', ...rules]).analyze();
  return {
    violations: r.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}: ${n.failureSummary ?? ''}`)),
    checked: r.passes.filter((p) => p.id === 'color-contrast').reduce((n, p) => n + p.nodes.length, 0),
    read: rules.filter((rule) => r.passes.some((p) => p.id === rule && p.nodes.length > 0) || r.violations.some((v) => v.id === rule)),
  };
}

/**
 * Where the card stands: inside the stage, off the status strip and the timeline, off the classification banner, off the
 * stage's own controls, and clear of the middle of the visible stage and of the canvas, where the map's fit centres the
 * exercise area (the canvas's middle on a short, wide window). Each problem in words.
 */
async function placement(page: Page): Promise<string[]> {
  const out = await page.evaluate(() => {
    const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
    const [c, stage, strip, timeline] = [box('[data-testid="guide"]'), box('[data-testid="stage"]'), box('.status-strip'), box('.timeline')];
    const v = (window as unknown as Win).__skeinStage;
    const centre = { x: stage.left + (v.left + v.right) / 2, y: stage.top + (v.top + v.bottom) / 2 };
    const out: string[] = [];
    if (c.top < stage.top || c.bottom > stage.bottom || c.left < stage.left + v.left || c.right > stage.left + v.right) out.push('outside the visible stage');
    if (c.top < strip.bottom) out.push('over the status strip');
    if (c.bottom > timeline.top) out.push('over the timeline');
    // The middle of the map and a margin round it: the card's nearest edge stands at least 64 px from the centre, the
    // visible stage's and the canvas's.
    for (const [name, x] of [['the visible stage', centre.x], ['the canvas', stage.left + stage.width / 2]] as const) {
      const [dx, dy] = [Math.max(c.left - x, x - c.right, 0), Math.max(c.top - centre.y, centre.y - c.bottom, 0)];
      if (Math.hypot(dx, dy) < 64) out.push(`within ${Math.round(Math.hypot(dx, dy))} px of the centre of ${name}`);
    }
    // The lens bar, the Map · 3D switch and the instruments stay whole and pressable.
    for (const sel of ['.lens-bar', '.mode-switch', '.instruments']) {
      const b = box(sel);
      if (c.left < b.right && c.right > b.left && c.top < b.bottom && c.bottom > b.top) out.push(`over ${sel}`);
    }
    return out;
  });
  return [...out, ...(await bannerCovered(page))];
}

test.describe('a first visit', () => {
  test.use({ storageState: FIRST_VISIT });

  test('the welcome shows on a bare first visit, over a simulation that plays behind it, names the three things on screen and offers the tour or exploring; loaded at 1366 × 630, 1920 × 1080 and 1600 × 900 it covers no strip, timeline, banner, stage control, map centre or symbol, at the right of the short window and the left of the others; Explore on my own closes it and is remembered', async ({ page }) => {
    // 25.0, 25.2 and 25.3 s over three runs on one worker: four loads of the fifty-drone scene (three window sizes and a
    // reload) and axe.
    test.setTimeout(ciTimeout(25_300));
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // Where it stands, loaded at each of the three sizes, as a visitor's window is: beside the exercise area, at the right
    // on the short window, whose map stands at the canvas's middle, and at the left on the others (`guide/place.ts`). No
    // symbol is under it, and stays none: the drones keep to the exercise area, which it stands beside.
    for (const [width, height, side] of [[1366, 630, 'right'], [1920, 1080, 'left'], [1600, 900, 'left']] as const) {
      await page.setViewportSize({ width, height });
      // A device flag alone leaves the visit bare: no look-ahead, which these scenes do not need.
      await page.goto('/?lookahead=0');
      await started(page);
      await expect(card(page)).toHaveAttribute('data-mode', 'welcome');
      await expect(card(page), `${width} × ${height}`).toHaveAttribute('data-side', side, { timeout: 20_000 });
      await expect.poll(() => placement(page), { timeout: 20_000 }).toEqual([]);
      expect(await symbolsUnder(page, card(page)), `${width} × ${height}`).toBe(0);
    }
    await expect(card(page)).toBeVisible();
    // A named region, not a dialog: the page behind it stays in use.
    await expect(page.getByRole('region', { name: 'What you are looking at' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(card(page)).toContainText('Skein is a simulated team of drones that finds and follows vehicles on its own');
    await expect(card(page).locator('.guide-legend li')).toHaveText(['Blue frames are drones.', 'Yellow frames are tracked vehicles.', 'The count at the top is vehicles held: watched by a drone right now.']);
    await expect(card(page).getByRole('button', { name: 'Take the tour (2 min)' })).toBeFocused();
    await expect(card(page).getByRole('button', { name: 'Explore on my own' })).toBeVisible();
    await expect(card(page).locator('.guide-foot')).toHaveText('Simulated data. Sensing, tracking and communications only.');
    // The rail's Guide button shows the card is open.
    await expect(page.getByRole('navigation', { name: 'Tools' }).getByRole('button', { name: 'Guide', exact: true })).toHaveAttribute('aria-pressed', 'true');
    // The simulation plays behind it, and the page's keys still act: 2 shows Truth, 1 the picture again.
    const tick = () => page.evaluate(() => (window as unknown as Win).__skeinStore.getState().curr?.tick ?? 0);
    const before = await tick();
    await expect.poll(tick, { timeout: 20_000 }).toBeGreaterThan(before + 20);
    expect((await view(page)).playing).toBe(true);
    await page.keyboard.press('2');
    await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'truth');
    await page.keyboard.press('1');
    await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'picture');
    await expect(card(page)).toBeVisible();
    // Axe on the card: its words' contrast, its muted line at 6:1, its buttons named and its list a list.
    const a = await axe(page, '[data-testid="guide"]', ['button-name', 'list', 'listitem', 'aria-allowed-attr', 'aria-valid-attr-value', 'empty-heading']);
    const muted = await mutedText(page, '[data-testid="guide"]');
    console.log(JSON.stringify({ scene: 'welcome', checked: a.checked, muted: muted.checked }));
    expect([a.violations, muted.below]).toEqual([[], []]);
    // It read 10 nodes when added: the eyebrow, About, the title, the sentence, three rows, two buttons and the foot.
    expect(a.checked).toBeGreaterThanOrEqual(8);
    expect(muted.checked).toBeGreaterThanOrEqual(2);
    expect(a.read).toEqual(['button-name', 'list', 'listitem', 'aria-allowed-attr', 'aria-valid-attr-value', 'empty-heading']);
    // Explore on my own: the card goes, the run plays on, and the answer is remembered.
    await card(page).getByRole('button', { name: 'Explore on my own' }).click();
    await expect(card(page)).toHaveCount(0);
    expect(await page.evaluate((k) => window.localStorage.getItem(k), DISMISSED_KEY)).toBe('1');
    await page.reload();
    await started(page);
    await expect(page.getByTestId('stage')).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('no welcome on a visit to a scene: a seed, a scenario with a second; and where storage is refused the app works, the welcome shows and closes', async ({ page }) => {
    // 5.2, 5.0 and 5.8 s over three runs on one worker: three loads.
    test.setTimeout(ciTimeout(5_800));
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    for (const url of ['/?seed=1&lookahead=0', '/?scenario=/crossing.json&seed=3&at=10&lookahead=0']) {
      await page.goto(url);
      await started(page);
      await expect(page.getByTestId('stage')).toBeVisible();
      await expect(card(page), url).toHaveCount(0);
    }
    // Nothing was remembered by those visits: the welcome is still unanswered.
    expect(await page.evaluate((k) => window.localStorage.getItem(k), DISMISSED_KEY)).toBeNull();
    // Storage refused, as a blocked origin's is: reading `localStorage` itself throws.
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        },
      });
    });
    await page.goto('/?lookahead=0');
    await started(page);
    await expect(card(page)).toHaveAttribute('data-mode', 'welcome');
    await card(page).getByRole('button', { name: 'Explore on my own' }).click();
    await expect(card(page)).toHaveCount(0);
    await expect(page.getByTestId('stage')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('the tour: Take the tour opens step 1, and each of the five steps loads its scene, shows its first caption and its headline figure, sets its speed, lens, Comms layer and selection, and plays; its captions set the view as simulated time reaches them; Next and Back go step by step, and Finish shows the closing card', { tag: '@heavy' }, async ({ page }) => {
    // Eight page loads, three of them seeks past T+04:45 of a fifty-drone run that the test then waits out: 57.1 s, 58.5 s
    // and one the list reporter gave as 1.1 min (63 to 69 s) over three runs on one worker, so by its upper bound.
    test.setTimeout(ciTimeout(69_000));
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/?lookahead=0');
    await started(page);
    await card(page).getByRole('button', { name: 'Take the tour (2 min)' }).click();
    /** Each step's figures at its start tick, read paused there: what its first caption stands on. */
    const headline = [
      { custody: '11/12 held', breakdown: '1 untracked', mesh: 'Mesh 50/50' },
      { custody: '4/4 held', breakdown: null, mesh: 'Mesh 6/6' },
      { custody: '11/12 held', breakdown: '1 untracked', mesh: 'Mesh 50/50' },
      { custody: '11/12 held', breakdown: '1 untracked', mesh: 'Mesh 50/50' },
      { custody: '0/6 held', breakdown: '6 untracked', mesh: 'Mesh 0/6 · 1 group out' },
    ];
    const page0 = { pathname: '/', search: '?lookahead=0' };
    /** Step `n`'s page as it loads: its URL, its card, its scene started as the step says. */
    const loaded = async (n: number) => {
      const step = STEPS[n - 1];
      await page.waitForURL((u) => u.searchParams.get('tour') === String(n), { timeout: 60_000 });
      expect(await address(page), `step ${n}`).toBe(stepUrl(n, page0));
      await started(page);
      await expect(card(page)).toHaveAttribute('data-mode', 'step');
      await expect(card(page).locator('.guide-eyebrow')).toHaveText(`Tour · ${n} of ${STEPS.length}`);
      await expect(page.getByRole('region', { name: step.title })).toBeVisible();
      // Its first caption, from the load on, while the scene's seek settles.
      await expect(page.getByTestId('guide-caption')).toHaveText(step.captions[0].text);
      // Landed on its second, it plays at its speed in its view; Next holds the focus, so Enter goes on.
      await page.waitForFunction((t) => {
        const s = (window as unknown as Win).__skeinStore.getState();
        return s.playing && (s.curr?.tick ?? 0) >= t && s.seekTo === null;
      }, step.start * 10, { timeout: 120_000 });
      expect(await view(page), `step ${n}`).toEqual({ lens: step.lens, comms: step.comms, select: step.select?.kind === 'drone' ? `D${step.select.id}` : null, rate: rateOf(step.speed), playing: true });
      await expect(page.getByTestId('guide-next')).toBeFocused();
      await expect(page.getByTestId('guide-back')).toBeVisible();
      await expect(page.getByTestId('guide-exit')).toBeVisible();
    };
    /** The scene's headline figure, read paused at the step's own tick. */
    const figures = async (n: number) => {
      await standAt(page, STEPS[n - 1].start * 10);
      const want = headline[n - 1];
      await expect(page.getByTestId('custody'), `step ${n}`).toHaveText(want.custody, { timeout: 20_000 });
      await expect(page.getByTestId('mesh'), `step ${n}`).toHaveText(want.mesh);
      if (want.breakdown === null) await expect(page.getByTestId('custody-breakdown')).toHaveCount(0);
      else await expect(page.getByTestId('custody-breakdown'), `step ${n}`).toHaveText(want.breakdown);
      // Paused, the card offers Play, and the first caption still stands.
      await expect(page.getByTestId('guide-play')).toBeVisible();
      await expect(page.getByTestId('guide-caption')).toHaveAttribute('data-caption', '0');
    };
    /** Caption `i` of step `n`, reached by a seek to its tick: its words, and the view it sets. */
    const caption = async (n: number, i: number) => {
      const step = STEPS[n - 1];
      await standAt(page, Math.round(step.captions[i].at * 10));
      await expect(page.getByTestId('guide-caption'), `step ${n} caption ${i}`).toHaveText(step.captions[i].text);
      const want = viewAt(step, i);
      await expect.poll(async () => { const v = await view(page); return [v.lens, v.comms, v.select]; }, { timeout: 20_000 }).toEqual([want.lens, want.comms, want.select?.kind === 'drone' ? `D${want.select.id}` : null]);
    };

    // Step 1: Held at a glance.
    await loaded(1);
    await expect(page.getByTestId('guide-back')).toHaveAttribute('aria-disabled', 'true');
    await figures(1);
    // The twelfth vehicle is found where the caption says it is.
    await caption(1, 2);
    await expect(page.getByTestId('custody')).toHaveText('12/12 held', { timeout: 20_000 });
    await expect(card(page)).toHaveAttribute('data-mode', 'step');
    await expect.poll(() => placement(page), { timeout: 20_000 }).toEqual([]);
    // Axe on a step's card: the caption's and the buttons' contrast, its buttons named, the off Back valid ARIA.
    const a = await axe(page, '[data-testid="guide"]', ['button-name', 'aria-allowed-attr', 'aria-valid-attr-value', 'empty-heading']);
    const muted = await mutedText(page, '[data-testid="guide"]');
    console.log(JSON.stringify({ scene: 'tour step', checked: a.checked, muted: muted.checked }));
    expect([a.violations, muted.below]).toEqual([[], []]);
    // It read 7 nodes when added: the eyebrow, About, the title, the caption, Back, Next and Exit; Play shows only paused.
    expect(a.checked).toBeGreaterThanOrEqual(6);
    expect(a.read).toEqual(['button-name', 'aria-allowed-attr', 'aria-valid-attr-value', 'empty-heading']);
    await page.getByTestId('guide-next').click();

    // Step 2: Hand off before losing sight. D1 is selected and its card open.
    await loaded(2);
    await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'drone:1');
    await figures(2);
    // Back goes to step 1, and Next from there to step 2 again.
    await page.getByTestId('guide-back').click();
    await page.waitForURL((u) => u.searchParams.get('tour') === '1', { timeout: 60_000 });
    expect(await address(page)).toBe(stepUrl(1, page0));
    await started(page);
    await expect(page.getByRole('region', { name: STEPS[0].title })).toBeVisible();
    await page.getByTestId('guide-next').click();
    await page.waitForURL((u) => u.searchParams.get('tour') === '2', { timeout: 60_000 });
    await started(page);
    await expect(page.getByRole('region', { name: STEPS[1].title })).toBeVisible();
    await page.getByTestId('guide-next').click();

    // Step 3: Jammed. The Comms layer on from the URL; its captions hide it, then show Truth.
    await loaded(3);
    await expect(page.getByTestId('comms-count')).toBeVisible();
    await figures(3);
    await caption(3, 2);
    await expect(page.getByTestId('comms-count')).toHaveCount(0);
    await caption(3, 3);
    await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'truth');
    await page.getByTestId('guide-next').click();

    // Step 4: Cut off, still working. Fifteen out by its second caption; Truth, then the picture again; heard at the heal.
    await loaded(4);
    await figures(4);
    await caption(4, 1);
    await expect(page.getByTestId('mesh')).toHaveText('Mesh 35/50 · 1 group out', { timeout: 20_000 });
    await caption(4, 2);
    await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'truth');
    await caption(4, 3);
    await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'picture');
    await caption(4, 4);
    await expect(page.getByTestId('mesh')).toHaveText('Mesh 50/50', { timeout: 20_000 });
    await expect(page.getByTestId('custody')).toHaveText('12/12 held', { timeout: 20_000 });
    await page.getByTestId('guide-next').click();

    // Step 5: Reach restored, and why. Six out before the raise, six held after it, then D3 and its card.
    await loaded(5);
    await expect(page.getByTestId('guide-next')).toHaveText('Finish');
    await figures(5);
    await caption(5, 1);
    await expect(page.getByTestId('custody')).toHaveText('6/6 held', { timeout: 20_000 });
    await expect(page.getByTestId('mesh')).toHaveText('Mesh 6/6');
    await caption(5, 2);
    await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'drone:3');
    await expect(page.getByTestId('panel').locator('.card-summary')).toContainText('Holding T003 since T+04:26', { timeout: 20_000 });
    // The focus stays in the guide's card through the guide's own selection.
    await expect(page.getByTestId('guide-next')).toBeFocused();

    // Finish: the closing card, in place. Its Back shows the step again.
    const here = await address(page);
    await page.getByTestId('guide-next').click();
    await expect(card(page)).toHaveAttribute('data-mode', 'closing');
    await expect(page.getByRole('region', { name: 'That was the tour' })).toBeVisible();
    expect(await address(page)).toBe(here);
    // Other scenes, each a link on the page's own path; About; the source.
    const scenes = await card(page).locator('.guide-scenes a').evaluateAll((links) => links.map((l) => [l.textContent, l.getAttribute('href')]));
    expect(scenes).toEqual([
      ['Valley Watch', '/?scenario=/valley-watch.json&seed=1&lookahead=0'],
      ['Valley Watch, with interference', '/?scenario=/valley-watch-contested.json&seed=1&lookahead=0'],
      ['Cut Off', '/?scenario=/cut-off.json&seed=1&lookahead=0'],
      ['Far Valleys', '/?scenario=/far-valleys.json&seed=1&lookahead=0'],
      ['Crossing', '/?scenario=/crossing.json&seed=1&lookahead=0'],
      ['Ridge Handoff', '/?scenario=/ridge-handoff.json&seed=1&lookahead=0'],
    ]);
    await expect(card(page).getByRole('link', { name: 'Source' })).toHaveAttribute('href', SOURCE_URL);
    await expect(page.getByTestId('guide-about')).toBeVisible();
    const closing = await axe(page, '[data-testid="guide"]', ['button-name', 'link-name', 'list', 'listitem']);
    expect(closing.violations).toEqual([]);
    expect(closing.read).toEqual(['button-name', 'link-name', 'list', 'listitem']);
    await page.getByTestId('guide-back').click();
    await expect(card(page)).toHaveAttribute('data-mode', 'step');
    await expect(page.getByRole('region', { name: STEPS[4].title })).toBeVisible();
    await page.getByTestId('guide-next').click();
    // Explore: the card goes, the scene stays, and the URL is the scene's share link.
    await card(page).getByRole('button', { name: 'Explore' }).click();
    await expect(card(page)).toHaveCount(0);
    expect(await address(page)).toBe(stepUrl(5, page0, false));
    await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'drone:3');
    expect(errors).toEqual([]);
  });
});

test('step 2 holds at the handover: the run pauses once as D1 is outbid, D1’s card says what the caption says, and Play goes on to the handed-over caption; Exit leaves the tour in the scene, with no reload', async ({ page }) => {
  // The handover is 10.9 s of playback at 1× from the step's start: 13.2, 13.3 and 14.2 s over three runs on one worker.
  test.setTimeout(ciTimeout(14_200));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 900 });
  // The step alone names its scene: the URL is set to it before the session starts.
  await page.goto('/?tour=2&lookahead=0');
  await started(page);
  const page0 = { pathname: '/', search: '?lookahead=0' };
  expect(await address(page)).toBe(stepUrl(2, page0));
  const step = STEPS[1];
  const caption = page.getByTestId('guide-caption');
  await expect(caption).toHaveText(step.captions[0].text);
  // A reload would lose this: Exit must not.
  await page.evaluate(() => ((window as unknown as { __kept: boolean }).__kept = true));
  // The hold: paused on the very tick D1 is outbid, however late the pause reached the worker.
  await expect(caption).toHaveAttribute('data-caption', '1', { timeout: 60_000 });
  await expect(caption).toHaveText(step.captions[1].text);
  await page.waitForFunction(() => {
    const s = (window as unknown as Win).__skeinStore.getState();
    return !s.playing && s.seekTo === null && s.landed === 1229 && s.curr?.tick === 1229;
  }, undefined, { timeout: 60_000 });
  // What the caption says is on screen: D1 handing T003 over to D2, the loss predicted 14 s ahead, both holding it.
  const panel = page.getByTestId('panel');
  await expect(panel.locator('.card-summary')).toContainText('Handing T003 over to D2', { timeout: 20_000 });
  await expect(page.getByTestId('reason')).toContainText('Outbid by D2: line of sight predicted lost in 14 s');
  await expect(page.getByTestId('list-slot').locator('.list-row', { hasText: 'T003' })).toContainText('held · D1 D2');
  await expect(page.getByTestId('custody')).toHaveText('4/4 held');
  // Play goes on: handed over, D1 searching, D2 alone on T003; the run is not held again.
  await expect(page.getByTestId('guide-play')).toBeVisible();
  await page.getByTestId('guide-play').click();
  await expect(caption).toHaveAttribute('data-caption', '2', { timeout: 20_000 });
  await expect(caption).toHaveText(step.captions[2].text);
  await expect(panel.locator('.card-summary')).toContainText('Handed over to D2; back to search', { timeout: 20_000 });
  await expect(page.getByTestId('list-slot').locator('.list-row', { hasText: 'T003' })).toContainText('held · D2');
  expect((await view(page)).playing).toBe(true);
  await expect(page.getByTestId('guide-play')).toHaveCount(0);
  // Exit: the card goes, the URL drops `tour`, the scene and the session stay.
  await page.getByTestId('guide-exit').click();
  await expect(card(page)).toHaveCount(0);
  expect(await address(page)).toBe(stepUrl(2, page0, false));
  expect(await page.evaluate(() => (window as unknown as { __kept?: boolean }).__kept)).toBe(true);
  expect((await view(page)).select).toBe('D1');
  // Off the tour, G brings the welcome, not the step.
  await page.keyboard.press('g');
  await expect(card(page)).toHaveAttribute('data-mode', 'welcome');
  expect(errors).toEqual([]);
});

test('G and the rail’s Guide button show the card and collapse it, the focus into it and back to the button; Esc collapses it before it closes a card; About opens from the card as a modal dialog, holds the keys and the Tab, and gives the focus back; axe on About', async ({ page }) => {
  // 6.1, 6.9 and 6.7 s over three runs on one worker: one load of the six-drone scene, and axe on About twice.
  test.setTimeout(ciTimeout(6_900));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 900 });
  // A returning visitor on a scene: no card.
  await page.goto('/?scenario=/crossing.json&seed=3&lookahead=0');
  await started(page);
  await expect(page.getByTestId('stage')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  const rail = page.getByRole('navigation', { name: 'Tools' });
  const guide = rail.getByRole('button', { name: 'Guide', exact: true });
  await expect(guide).toHaveAttribute('aria-pressed', 'false');
  await expect(guide).toHaveAttribute('title', 'Guide: the tour and About (G)');
  // The rail's foot: Guide, then Keys, the rail's last.
  expect(await rail.getByRole('button').evaluateAll((b) => b.slice(-2).map((x) => x.getAttribute('aria-label')))).toEqual(['Guide', 'Keys']);
  // G shows the card, the focus on its first action; G again collapses it, the focus on the rail's button.
  await page.keyboard.press('g');
  await expect(card(page)).toHaveAttribute('data-mode', 'welcome');
  await expect(guide).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('guide-tour')).toBeFocused();
  await page.keyboard.press('g');
  await expect(card(page)).toHaveCount(0);
  await expect(guide).toBeFocused();
  // The button does the same; Esc collapses the card, and only then closes a drone's card.
  await guide.click();
  await expect(card(page)).toBeVisible();
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().select({ kind: 'drone', id: 2 }));
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'drone:2');
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'drone:2');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'none');
  // The card's own collapse control, and the keys list holding G back.
  await guide.click();
  await page.getByTestId('guide-collapse').click();
  await expect(card(page)).toHaveCount(0);
  await expect(guide).toBeFocused();
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await expect(page.getByTestId('keys').locator('dl > div').filter({ has: page.locator('dt', { hasText: /^G$/ }) })).toHaveText('GThe guide: the welcome or the tour');
  await page.keyboard.press('g');
  await expect(card(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // About, from the card.
  await page.keyboard.press('g');
  const aboutButton = page.getByTestId('guide-about');
  await aboutButton.click();
  const about = page.getByRole('dialog', { name: 'About Skein' });
  await expect(about).toBeVisible();
  await expect(about).toBeFocused();
  for (const heading of ['What is simulated', 'What it is not, and its limits', 'What it covers', 'Data and credits', 'Links']) await expect(about.getByRole('heading', { name: heading })).toBeVisible();
  await expect(about).toContainText('Skein covers sensing, tracking, communications, coordination and human supervision, and nothing else.');
  await expect(about.getByRole('link', { name: 'Source code' })).toHaveAttribute('href', SOURCE_URL);
  await expect(about.getByRole('link', { name: 'Take the tour' })).toHaveAttribute('href', stepUrl(1, { pathname: '/', search: '?lookahead=0' }));
  // It stands whole inside the page, under the banner at both edges.
  expect(await about.evaluate((d) => { const r = d.getBoundingClientRect(); return r.top >= 20 && r.bottom <= window.innerHeight - 20 && r.left >= 0 && r.right <= window.innerWidth; })).toBe(true);
  expect(await bannerCovered(page)).toEqual([]);
  // A modal: no other key acts (2 would show Truth, G would collapse the card under it), and Tab stays inside it.
  await page.keyboard.press('2');
  await page.keyboard.press('g');
  await page.keyboard.press('?');
  expect((await view(page)).lens).toBe('picture');
  await expect(card(page)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
  const stops: string[] = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    stops.push(await focused());
  }
  expect(stops).toEqual(['Close', 'Source code', 'Take the tour', 'Close']);
  await page.keyboard.press('Shift+Tab');
  expect(await focused()).toBe('Take the tour');
  // Axe on About: its words' contrast, its muted words at 6:1, the dialog named, its lists lists, its links named. The
  // dialog is taller than the page and scrolls, and axe reads the words in view: read at its top, then at its foot.
  const rules = ['aria-dialog-name', 'button-name', 'link-name', 'list', 'listitem', 'definition-list', 'dlitem', 'empty-heading', 'aria-allowed-attr', 'aria-valid-attr-value'];
  const top = await axe(page, '[data-testid="about"]', rules);
  await about.evaluate((d) => d.scrollTo(0, d.scrollHeight));
  const foot = await axe(page, '[data-testid="about"]', rules);
  const muted = await mutedText(page, '[data-testid="about"]');
  console.log(JSON.stringify({ scene: 'about', checked: [top.checked, foot.checked], muted: muted.checked }));
  expect([top.violations, foot.violations, muted.below]).toEqual([[], [], []]);
  // It read 27 nodes at its top and 27 at its foot when added (1600 × 900): each floor is five under. The muted words are
  // the five headings, the five terms and the foot.
  expect(top.checked).toBeGreaterThanOrEqual(22);
  expect(foot.checked).toBeGreaterThanOrEqual(22);
  expect(muted.checked).toBeGreaterThanOrEqual(11);
  expect([top.read, foot.read]).toEqual([rules, rules]);
  await about.evaluate((d) => d.scrollTo(0, 0));
  // Esc closes it alone, the focus back on the control that opened it, the card still open.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(aboutButton).toBeFocused();
  await expect(card(page)).toBeVisible();
  // Its Close button and a press outside it close it too, the focus back each time.
  await aboutButton.click();
  await page.getByTestId('about-close').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(aboutButton).toBeFocused();
  await aboutButton.click();
  await expect(about).toBeVisible();
  await page.mouse.click(1500, 500);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(aboutButton).toBeFocused();
  // That press reached nothing behind the dialog: no selection was made on the map.
  expect((await view(page)).select).toBeNull();
  expect(errors).toEqual([]);
});

test('at the laptop’s 1366 × 630 the rail holds the Guide button whole and pressable above Keys, and step 2’s card stands at the right, clear of the strip, the timeline, the stage’s controls, the map’s centre and every symbol, with D1’s card in the list slot', async ({ page }) => {
  // 1.2 s in each of three runs on one worker: one load of the six-drone scene.
  test.setTimeout(ciTimeout(1_200));
  await page.setViewportSize({ width: 1366, height: 630 });
  await page.goto('/?tour=2&lookahead=0');
  await started(page);
  await expect(card(page)).toHaveAttribute('data-mode', 'step');
  // D1's card takes the list slot here, and the map stands at the canvas's middle: the guide's card stands at the right,
  // beside the exercise area, so the crossing where the handover happens shows whole.
  await expect(page.getByTestId('panel')).toHaveAttribute('data-slot', 'slot');
  await expect(card(page)).toHaveAttribute('data-side', 'right', { timeout: 20_000 });
  await expect.poll(() => placement(page), { timeout: 20_000 }).toEqual([]);
  expect(await symbolsUnder(page, card(page))).toBe(0);
  // The guide made that selection, so the focus stays on its Next: Enter goes on.
  await expect(page.getByTestId('guide-next')).toBeFocused();
  const railRead = await page.locator('.tool-rail').evaluate((nav) => {
    const box = nav.getBoundingClientRect();
    return [...nav.querySelectorAll<HTMLElement>('button')].map((b) => {
      const r = b.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return [b.getAttribute('aria-label'), r.top >= box.top && r.bottom <= box.bottom && hit !== null && b.contains(hit)];
    });
  });
  expect(railRead.slice(-2)).toEqual([['Guide', true], ['Keys', true]]);
  expect(railRead.filter(([, whole]) => !whole)).toEqual([]);
});
