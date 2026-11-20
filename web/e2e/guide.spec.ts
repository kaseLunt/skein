import AxeBuilder from '@axe-core/playwright';
import { type Page, expect, test } from '@playwright/test';
import { DISMISSED_KEY } from '../src/guide/dismissal';
import { RUN_FIGURES, type RunFigure, figureTicks } from '../src/guide/figures';
import { SOURCE_URL } from '../src/guide/links';
import { STEPS, TOUR_MINUTES, captionIndex, rateOf, viewAt } from '../src/guide/steps';
import { stepUrl } from '../src/guide/url';
import type { useStore } from '../src/state/store';
import { bannerCovered, ciTimeout, mutedText, symbolsUnder } from './frame';

/*
 * The guide on the running app (docs/specs/2026-11-20-guide-and-tour.md): the welcome on a bare first visit, the tour's five
 * steps, Back, Next and Exit, `G`, About, and axe on the card and on About. Every other suite starts with the welcome
 * answered (`playwright.config.ts`); the tests of the welcome itself start as a first visit does, with nothing stored.
 */

type Win = {
  __skeinStore: typeof useStore;
  __skeinStage: { left: number; top: number; right: number; bottom: number };
  __skeinMarks: { count: number; kind: Uint8Array; a: Float64Array; num: Float64Array; x: Float32Array; y: Float32Array; visible: Uint8Array };
  __skeinSceneStats: { measuredRegionSegments: number };
};

/** The welcome's first action, by the name a visitor reads. */
const TAKE_THE_TOUR = `Take the tour (${TOUR_MINUTES} min)`;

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

/**
 * Step `n`'s page, started and playing from its own second. The step's start is a seek into its scene, of 4.5 minutes of
 * a fifty-drone run for step 2, which a loaded machine or CI's takes many seconds over: until it lands the page shows
 * the ticks on the way, so nothing of the scene is read before this, and a seek sent before it races the step's own.
 */
async function playing(page: Page, n: number): Promise<void> {
  await started(page);
  await expect(card(page)).toHaveAttribute('data-mode', 'step');
  await page.waitForFunction((t) => {
    const s = (window as unknown as Win).__skeinStore.getState();
    return s.playing && (s.curr?.tick ?? 0) >= t && s.seekTo === null;
  }, STEPS[n - 1].start * 10, { timeout: 120_000 });
}

/** What the page shows where a run figure is read (`figures.ts`). */
function shown(page: Page, f: RunFigure) {
  const r = f.read;
  if (r.at === 'custody') return expect(page.getByTestId('custody')).toHaveText(f.shows, { timeout: 20_000 });
  if (r.at === 'breakdown') return expect(page.getByTestId('custody-breakdown')).toHaveText(f.shows, { timeout: 20_000 });
  if (r.at === 'mesh') return expect(page.getByTestId('mesh')).toHaveText(f.shows, { timeout: 20_000 });
  if (r.at === 'summary') return expect(page.getByTestId('panel').locator('.card-summary')).toContainText(f.shows, { timeout: 20_000 });
  if (r.at === 'reason') return expect(page.getByTestId('reason')).toContainText(f.shows, { timeout: 20_000 });
  // The row's own state, whole: `held · D28` is not `held · D28 D47`.
  if (r.at === 'row') return expect(page.getByTestId('list-slot').locator('.list-row', { has: page.locator('.name', { hasText: new RegExp(`^${r.track}$`) }) }).locator('.status')).toHaveText(f.shows, { timeout: 20_000 });
  // The measured region's hatching, drawn: the cells themselves, whose label the solver may leave out.
  if (r.at === 'region') return expect.poll(() => page.evaluate(() => (window as unknown as Win).__skeinSceneStats.measuredRegionSegments), { message: f.shows, timeout: 20_000 }).toBeGreaterThan(0);
  return expect(page.locator('.label:not([hidden])').filter({ hasText: f.shows }).first()).toBeAttached({ timeout: 20_000 });
}

/**
 * Every figure the step's captions give that only the run can (`RUN_FIGURES`), read off the page at the caption's first
 * tick and at its last, the card showing that caption's own words there. So a caption's count, row, clock time or label
 * is the app's at every tick it is on screen, and a caption moved in time fails here.
 */
async function runFigures(page: Page, n: number): Promise<number> {
  const step = STEPS[n - 1];
  const at = new Map<number, RunFigure[]>();
  for (const f of RUN_FIGURES[n - 1]) for (const tick of figureTicks(step.captions, f, 10)) at.set(tick, [...(at.get(tick) ?? []), f]);
  for (const tick of [...at.keys()].sort((a, b) => a - b)) {
    await standAt(page, tick);
    const i = captionIndex(step, tick, 10);
    await expect(page.getByTestId('guide-caption'), `step ${n} at tick ${tick}`).toHaveText(step.captions[i].text);
    for (const f of at.get(tick)!) {
      expect([f.caption, step.captions[i].text.includes(f.says)], `${f.says} at tick ${tick}`).toEqual([i, true]);
      await shown(page, f);
    }
  }
  return at.size;
}

/**
 * Whether each drone and each track named (by its number), each label named and (with `all`) every drone, track and
 * station mark drawn stands inside the visible stage, clear of the guide's card and of the stage's own controls by a
 * symbol's half width. Each problem in words.
 */
async function framed(page: Page, want: { drones: number[]; tracks?: number[]; labels: string[]; all?: boolean }): Promise<{ problems: string[]; at: Record<string, [number, number]> }> {
  return page.evaluate((want) => {
    const w = window as unknown as Win;
    const stage = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
    const v = w.__skeinStage;
    const chrome = ['[data-testid="guide"]', '.lens-bar', '.mode-switch', '.instruments'].map((sel) => {
      const b = document.querySelector(sel)!.getBoundingClientRect();
      return { sel, l: b.left - stage.left, t: b.top - stage.top, r: b.right - stage.left, b: b.bottom - stage.top };
    });
    const problems: string[] = [];
    const at: Record<string, [number, number]> = {};
    const HALF = 14;
    const check = (name: string, l: number, t: number, r: number, b: number) => {
      at[name] = [Math.round((l + r) / 2), Math.round((t + b) / 2)];
      if (l < v.left || r > v.right || t < v.top || b > v.bottom) problems.push(`${name} outside the visible stage`);
      for (const c of chrome) if (l < c.r && r > c.l && t < c.b && b > c.t) problems.push(`${name} under ${c.sel}`);
    };
    const m = w.__skeinMarks;
    const seen = new Set<string>();
    for (let i = 0; i < m.count; i++) {
      const [drone, track] = [m.kind[i] === 1, m.kind[i] === 2];
      const name = drone ? `D${m.a[i]}` : track ? `T${String(m.num[i]).padStart(3, '0')}` : 'the station';
      const named = (drone && want.drones.includes(m.a[i])) || (track && (want.tracks ?? []).includes(m.num[i]));
      if (named) seen.add(name);
      if (!named && !(want.all && (drone || track || m.kind[i] === 3))) continue;
      if (!m.visible[i]) problems.push(`${name} off the canvas`);
      else check(name, m.x[i] - HALF, m.y[i] - HALF, m.x[i] + HALF, m.y[i] + HALF);
    }
    for (const name of [...want.drones.map((d) => `D${d}`), ...(want.tracks ?? []).map((t) => `T${String(t).padStart(3, '0')}`)]) if (!seen.has(name)) problems.push(`${name} not drawn`);
    for (const text of want.labels) {
      const el = [...document.querySelectorAll<HTMLElement>('.label:not([hidden])')].find((l) => l.textContent!.includes(text));
      if (!el) {
        problems.push(`no label ${text}`);
        continue;
      }
      const b = el.getBoundingClientRect();
      check(`label ${text}`, b.left - stage.left, b.top - stage.top, b.right - stage.left, b.bottom - stage.top);
    }
    return { problems, at };
  }, want);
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
    // 27.0, 30.2 and 35.2 s over three runs on one worker, another job loading the machine: four loads of the fifty-drone
    // scene (three window sizes and a reload), the Space and Esc presses and axe.
    test.setTimeout(ciTimeout(35_200));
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
    await expect(card(page).locator('.guide-legend li')).toHaveText(['Blue frames are drones.', 'Yellow frames are tracked vehicles.', 'The count at the top is vehicles held: those the ground station knows a drone is watching.']);
    await expect(card(page).getByRole('button', { name: TAKE_THE_TOUR })).toBeFocused();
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
    // Space pauses and plays, though the welcome gave its first action the focus: the guide's own focus is no key's, so
    // Space does not start the tour. The URL stays the bare visit's.
    const bare = await address(page);
    await page.keyboard.press(' ');
    await expect.poll(async () => (await view(page)).playing).toBe(false);
    await page.keyboard.press(' ');
    await expect.poll(async () => (await view(page)).playing).toBe(true);
    // Esc collapses the card, the focus on the rail's Guide button; Space still pauses, and does not bring the card back.
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    await page.keyboard.press(' ');
    await expect.poll(async () => (await view(page)).playing).toBe(false);
    await page.keyboard.press(' ');
    await expect.poll(async () => (await view(page)).playing).toBe(true);
    await expect(card(page)).toHaveCount(0);
    expect(await address(page)).toBe(bare);
    // G shows it again; a Tab is the keyboard's own move, and there Space presses the control it reached.
    await page.keyboard.press('g');
    await expect(card(page)).toHaveAttribute('data-mode', 'welcome');
    await expect(card(page).getByRole('button', { name: TAKE_THE_TOUR })).toBeFocused();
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
    // 5.2, 5.9 and 6.8 s over three runs on one worker: three loads.
    test.setTimeout(ciTimeout(6_800));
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

  test('the tour: Take the tour opens step 1, and each of the five steps loads its scene, shows its first caption, sets its speed, lens, Comms layer and selection, and plays; every figure its captions give is on the page at the caption’s first tick and its last; its captions set the view as simulated time reaches them; Next and Back go step by step, Finish shows the closing card, and the card shown again keeps the lens the visitor took', { tag: '@heavy' }, async ({ page }) => {
    // Eight page loads, seven of them a step and its seek into its scene, and 23 seeks to the ticks the run's figures
    // are read at: 75.8, 82.9 and 77.6 s over three runs on one worker, another job loading the machine.
    test.setTimeout(ciTimeout(82_900));
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/?lookahead=0');
    await started(page);
    await card(page).getByRole('button', { name: TAKE_THE_TOUR }).click();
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
    /** Caption `i` of step `n`, reached by a seek to its tick: its words, and the view it sets. */
    const caption = async (n: number, i: number) => {
      const step = STEPS[n - 1];
      await standAt(page, Math.round(step.captions[i].at * 10));
      await expect(page.getByTestId('guide-caption'), `step ${n} caption ${i}`).toHaveText(step.captions[i].text);
      const want = viewAt(step, i);
      await expect.poll(async () => { const v = await view(page); return [v.lens, v.comms, v.select]; }, { timeout: 20_000 }).toEqual([want.lens, want.comms, want.select?.kind === 'drone' ? `D${want.select.id}` : null]);
    };
    const read: number[] = [];

    // Step 1: Held at a glance. Eleven of twelve held, then the twelfth found where the caption says it is.
    await loaded(1);
    await expect(page.getByTestId('guide-back')).toHaveAttribute('aria-disabled', 'true');
    read.push(await runFigures(page, 1));
    // Paused by the seeks, the card offers Play.
    await expect(page.getByTestId('guide-play')).toBeVisible();
    await expect(card(page)).toHaveAttribute('data-mode', 'step');
    await expect.poll(() => placement(page), { timeout: 20_000 }).toEqual([]);
    // Axe on a step's card: the caption's and the buttons' contrast, its buttons named, the off Back valid ARIA.
    const a = await axe(page, '[data-testid="guide"]', ['button-name', 'aria-allowed-attr', 'aria-valid-attr-value', 'empty-heading']);
    const muted = await mutedText(page, '[data-testid="guide"]');
    console.log(JSON.stringify({ scene: 'tour step', checked: a.checked, muted: muted.checked }));
    expect([a.violations, muted.below]).toEqual([[], []]);
    // It read 8 nodes when added: the eyebrow, About, the title, the caption, Play, Back, Next and Exit.
    expect(a.checked).toBeGreaterThanOrEqual(6);
    expect(a.read).toEqual(['button-name', 'aria-allowed-attr', 'aria-valid-attr-value', 'empty-heading']);
    await page.getByTestId('guide-next').click();

    // Step 2: Hand off before losing sight. D47 is selected and its card open; D28's after the handover.
    await loaded(2);
    await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'drone:47');
    read.push(await runFigures(page, 2));
    await caption(2, 3);
    await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'drone:28');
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
    // The station's lines come with its second caption, none before: the links it knows are in trouble.
    await caption(3, 1);
    await expect(page.getByTestId('comms-count')).toBeVisible();
    read.push(await runFigures(page, 3));
    await expect(page.getByTestId('comms-count')).toHaveCount(0);
    await caption(3, 3);
    await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'truth');
    await page.getByTestId('guide-next').click();

    // Step 4: Cut off, still working. Fifteen out by its second caption; Truth, then the picture again; heard at the heal.
    await loaded(4);
    read.push(await runFigures(page, 4));
    await caption(4, 2);
    await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'truth');
    await caption(4, 3);
    await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'picture');
    await page.getByTestId('guide-next').click();

    // Step 5: Reach restored, and why. Six out before the raise, six held after it, then D3 and its card.
    await loaded(5);
    await expect(page.getByTestId('guide-next')).toHaveText('Finish');
    read.push(await runFigures(page, 5));
    await caption(5, 2);
    await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'drone:3');
    // The focus stays in the guide's card through the guide's own selection: on Play, the run being paused.
    await expect(page.getByTestId('guide-play')).toBeFocused();
    // How many ticks each step's figures were read at: every caption's first and last that a figure names.
    console.log(JSON.stringify({ scene: 'run figures', ticks: read }));
    expect(read).toEqual([4, 8, 2, 4, 5]);

    // The last caption asks for the 3 key. The visitor takes it, collapses the card and shows it again: the lens stays
    // the one they took, and D3 stays selected (the card shown again sets nothing a caption did not just change).
    await caption(5, 3);
    await page.keyboard.press('3');
    await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'view');
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    await page.keyboard.press('g');
    await expect(card(page)).toHaveAttribute('data-mode', 'step');
    await expect(page.getByTestId('guide-caption')).toHaveText(STEPS[4].captions[3].text);
    expect([(await view(page)).lens, (await view(page)).select]).toEqual(['view', 'D3']);
    await page.keyboard.press('1');
    await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'picture');

    // Finish: the closing card, in place. Its Back shows the step again.
    const here = await address(page);
    await page.getByTestId('guide-next').click();
    await expect(card(page)).toHaveAttribute('data-mode', 'closing');
    await expect(page.getByRole('region', { name: 'That was the tour' })).toBeVisible();
    await expect(card(page)).toContainText('Every drone and every tracked vehicle opens a card, from the map or from its row in a list, and ? lists the keys.');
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

test('step 2 holds at the handover: the run pauses on the tick D47 is outbid with the focus on Play, both cards and the row say what the caption says, Enter plays on to the handed-over caption and never skips the step, the hold’s line shows only while the run stands there, and played into again the run stops there again; Exit leaves the tour in the scene, with no reload', async ({ page }) => {
  // The handover is 9.3 s of playback at 1× from the step's start, played into twice, and D28's caption 5.2 s after it:
  // 29.5, 29.8 and 28.4 s over three runs on one worker.
  test.setTimeout(ciTimeout(29_800));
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
  const held = page.getByTestId('guide-held');
  await expect(caption).toHaveText(step.captions[0].text);
  // A reload would lose this: Exit must not. And a watch, every frame, for the hold's line on screen while the run plays.
  await page.evaluate(() => {
    const w = window as unknown as { __kept: boolean; __heldWhilePlaying: number[] } & Win;
    w.__kept = true;
    w.__heldWhilePlaying = [];
    const watch = () => {
      const s = w.__skeinStore.getState();
      if (s.playing && document.querySelector('[data-testid="guide-held"]')) w.__heldWhilePlaying.push(s.curr?.tick ?? -1);
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
  const standing = (tick: number) =>
    page.waitForFunction((t) => {
      const s = (window as unknown as Win).__skeinStore.getState();
      return !s.playing && s.seekTo === null && s.landed === t && s.curr?.tick === t;
    }, tick, { timeout: 60_000 });
  // Before the hold: D47 holds T018 alone, as its card and its row say, and no line says the run is paused. Read once the
  // step plays from its own second, 9.3 s before the hold: until then the page shows the ticks the seek passes.
  await playing(page, 2);
  const panel = page.getByTestId('panel');
  const row = page.getByTestId('list-slot').locator('.list-row', { has: page.locator('.name', { hasText: /^T018$/ }) }).locator('.status');
  await expect(panel).toHaveAttribute('data-selected', 'drone:47');
  await expect(panel.locator('.card-summary')).toContainText('Holding T018 since T+03:52, which nobody else held', { timeout: 20_000 });
  await expect(row).toHaveText('held · D47');
  await expect(held).toHaveCount(0);
  // The hold: paused on the very tick D47 is outbid, however late the pause reached the worker.
  await expect(caption).toHaveAttribute('data-caption', '1', { timeout: 60_000 });
  await expect(caption).toHaveText(step.captions[1].text);
  await standing(2773);
  // What the caption says is on screen: D47 handing T018 over to D28, the loss predicted 12 s ahead, the row naming both.
  await expect(panel.locator('.card-summary')).toContainText('Handing T018 over to D28 since T+04:37; it watches until D28 reports', { timeout: 20_000 });
  await expect(page.getByTestId('reason')).toContainText('Outbid by D28: line of sight predicted lost in 12 s; watching until D28 reports');
  await expect(row).toHaveText('held · D28 D47');
  await expect(page.getByTestId('custody')).toHaveText('9/12 held');
  await expect(held).toHaveText('Paused here so this can be read. Play goes on.');
  // The focus is on Play, the filled button: Enter plays on. It does not load step 3.
  await expect(page.getByTestId('guide-play')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(caption).toHaveAttribute('data-caption', '2', { timeout: 20_000 });
  await expect(caption).toHaveText(step.captions[2].text);
  expect(await address(page)).toBe(stepUrl(2, page0));
  await expect(panel.locator('.card-summary')).toContainText('Handed over to D28; back to search', { timeout: 20_000 });
  await expect(row).toHaveText('held · D28');
  expect((await view(page)).playing).toBe(true);
  await expect(page.getByTestId('guide-play')).toHaveCount(0);
  await expect(held).toHaveCount(0);
  // Playing, the focus is back on Next, and Space pauses the run there: the guide's focus is no key's.
  await expect(page.getByTestId('guide-next')).toBeFocused();
  // D28's card, once the caption selects it: it took T018 from D47.
  await expect(caption).toHaveAttribute('data-caption', '3', { timeout: 30_000 });
  await expect(panel).toHaveAttribute('data-selected', 'drone:28');
  await expect(page.getByTestId('reason')).toContainText('Took custody of T018 from D47');
  await expect(page.getByTestId('guide-next')).toBeFocused();
  // Scrubbed back before the hold and played into it again, the run stops there again: its caption is never played through.
  await standAt(page, 2760);
  await expect(caption).toHaveAttribute('data-caption', '0');
  await expect(held).toHaveCount(0);
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().play());
  await expect(caption).toHaveAttribute('data-caption', '1', { timeout: 30_000 });
  await standing(2773);
  await expect(held).toBeVisible();
  // Paused by the visitor elsewhere in that caption's time, the line is not there: it is the hold's own tick's.
  await standAt(page, 2775);
  await expect(caption).toHaveAttribute('data-caption', '1');
  await expect(page.getByTestId('guide-play')).toBeVisible();
  await expect(held).toHaveCount(0);
  await expect(row).toHaveText('held · D28');
  // A seek past the hold while playing is the visitor's, and is not pulled back to it.
  await standAt(page, 2760);
  await page.evaluate(async () => {
    const s = (window as unknown as Win).__skeinStore.getState();
    s.play();
    await s.seek(2800);
  });
  await expect(caption).toHaveAttribute('data-caption', '2', { timeout: 30_000 });
  await expect.poll(async () => (await view(page)).playing).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { __heldWhilePlaying: number[] }).__heldWhilePlaying)).toEqual([]);
  // Exit: the card goes, the URL drops `tour`, the scene and the session stay.
  await page.getByTestId('guide-exit').click();
  await expect(card(page)).toHaveCount(0);
  expect(await address(page)).toBe(stepUrl(2, page0, false));
  expect(await page.evaluate(() => (window as unknown as { __kept?: boolean }).__kept)).toBe(true);
  expect((await view(page)).select).toBe('D47');
  // Off the tour, G brings the welcome, not the step.
  await page.keyboard.press('g');
  await expect(card(page)).toHaveAttribute('data-mode', 'welcome');
  expect(errors).toEqual([]);
});

test('steps 2 and 5 are framed: at 1600 × 900, 1920 × 1080 and 1366 × 630 the handover’s two drones and its vehicle, and the far valley’s six drones, their vehicles, the station and its MAST label, stand inside the stage, clear of the guide’s card and of the stage’s controls', async ({ page }) => {
  // Six page loads, three of the fifty-drone scene, at three window sizes: 33.4, 30.8 and 28.9 s over three runs on one
  // worker.
  test.setTimeout(ciTimeout(33_400));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const sizes = [[1600, 900], [1920, 1080], [1366, 630]] as const;
  const apart: number[] = [];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    // Step 2, stood on the hold's tick: D47, D28 and T018, and the map drawn close in.
    await page.goto('/?tour=2&lookahead=0');
    await playing(page, 2);
    await standAt(page, 2773);
    const want2 = { drones: [47, 28], tracks: [18], labels: [] };
    await expect.poll(async () => (await framed(page, want2)).problems, { message: `step 2 at ${width} × ${height}`, timeout: 30_000 }).toEqual([]);
    expect(await placement(page), `step 2 at ${width} × ${height}`).toEqual([]);
    // Close in: D47 and D28, 700 m apart on the ground, stand well over 120 px apart (35 to 61 px on the whole map).
    const at = (await framed(page, want2)).at;
    apart.push(Math.round(Math.hypot(at.D47[0] - at.D28[0], at.D47[1] - at.D28[1])));
    // Step 5, before the raise and after it: every drone, track and the station drawn, and the mast's label.
    await page.goto('/?tour=5&lookahead=0');
    await playing(page, 5);
    for (const tick of [4700, 4830]) {
      await standAt(page, tick);
      const want5 = { drones: tick === 4830 ? [1, 2, 3, 4, 5, 6] : [], labels: tick === 4830 ? ['MAST 90 M'] : ['6 OUT'], all: true };
      await expect.poll(async () => (await framed(page, want5)).problems, { message: `step 5 at ${width} × ${height}, tick ${tick}`, timeout: 30_000 }).toEqual([]);
    }
    // And with D3's card open, which narrows the stage (or takes the list's place on the laptop): framed again.
    await standAt(page, 4960);
    await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'drone:3');
    await expect.poll(async () => (await framed(page, { drones: [1, 2, 3, 4, 5, 6], labels: ['MAST 90 M'], all: true })).problems, { message: `step 5 with D3's card at ${width} × ${height}`, timeout: 30_000 }).toEqual([]);
    expect(await placement(page), `step 5 at ${width} × ${height}`).toEqual([]);
  }
  console.log(JSON.stringify({ scene: 'framed', d47ToD28Px: apart }));
  expect(apart.every((px) => px > 120), String(apart)).toBe(true);
  expect(errors).toEqual([]);
});

test('G and the rail’s Guide button show the card and collapse it, the focus into it and back to the button, and Space still pauses and plays wherever the guide put the focus; Esc collapses it before it closes a card; About opens from the card as a modal dialog, holds the keys and the Tab, and gives the focus back; axe on About', async ({ page }) => {
  // 7.5, 10.2 and 8.0 s over three runs on one worker: one load of the six-drone scene, the Space and Esc presses, and
  // axe on About twice.
  test.setTimeout(ciTimeout(10_200));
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
  const scene = await address(page);
  await page.keyboard.press('g');
  await expect(card(page)).toHaveAttribute('data-mode', 'welcome');
  await expect(guide).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('guide-tour')).toBeFocused();
  // G, then Space: the run pauses. The welcome's first action holds the focus, by the guide's doing and not a key's, so
  // Space is still play and pause: it does not press Take the tour, and the visitor's scene stays (review finding 2).
  expect((await view(page)).playing).toBe(true);
  await page.keyboard.press(' ');
  await expect.poll(async () => (await view(page)).playing).toBe(false);
  expect(await address(page)).toBe(scene);
  await expect(card(page)).toHaveAttribute('data-mode', 'welcome');
  await page.keyboard.press(' ');
  await expect.poll(async () => (await view(page)).playing).toBe(true);
  // Esc, then Space: the card collapses, the focus on the rail's button, and the run pauses; the card stays away.
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(guide).toBeFocused();
  await page.keyboard.press(' ');
  await expect.poll(async () => (await view(page)).playing).toBe(false);
  await expect(card(page)).toHaveCount(0);
  await page.keyboard.press(' ');
  await expect.poll(async () => (await view(page)).playing).toBe(true);
  expect(await address(page)).toBe(scene);
  // A focus the keyboard itself moved keeps its Space: Tab to the rail's last button, Keys, and Space opens the keys list.
  await page.keyboard.press('Tab');
  await expect(rail.getByRole('button', { name: 'Keys', exact: true })).toBeFocused();
  await page.keyboard.press(' ');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  expect((await view(page)).playing).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('g');
  await expect(card(page)).toHaveAttribute('data-mode', 'welcome');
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
  // From the dialog itself, Shift+Tab goes to its last control, as from past the end of a row (review finding 8).
  await page.keyboard.press('Shift+Tab');
  expect(await focused()).toBe('Take the tour');
  const stops: string[] = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    stops.push(await focused());
  }
  expect(stops).toEqual(['Close', 'Source code', 'Take the tour', 'Close']);
  await page.keyboard.press('Shift+Tab');
  expect(await focused()).toBe('Take the tour');
  // The figures a visitor reads here, as `aboutText.test.ts` holds them to their files.
  await expect(about).toContainText('one step of the simulation takes 18.9 ms in a native build, against a budget of 3 ms');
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
  // Esc closes it alone, the focus back on the control that opened it, the card still open. Space then pauses the run:
  // the focus About gave back is no key's, so it does not open About again.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(aboutButton).toBeFocused();
  await expect(card(page)).toBeVisible();
  await page.keyboard.press(' ');
  await expect.poll(async () => (await view(page)).playing).toBe(false);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press(' ');
  await expect.poll(async () => (await view(page)).playing).toBe(true);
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

test('at the laptop’s 1366 × 630 the rail holds the Guide button whole and pressable above Keys, and step 2’s card stands at the right, clear of the strip, the timeline, the stage’s controls and the map’s centre, with D47’s card in the list slot and the handover clear of both', async ({ page }) => {
  // 12.9, 6.0 and 6.2 s over three runs on one worker: one load of the fifty-drone scene and a seek in it.
  test.setTimeout(ciTimeout(12_900));
  await page.setViewportSize({ width: 1366, height: 630 });
  await page.goto('/?tour=2&lookahead=0');
  await playing(page, 2);
  // The guide made the selection, so the focus stays on its Next, though a selection gives the card's heading the focus
  // at this size: Enter goes on.
  await expect(page.getByTestId('guide-next')).toBeFocused();
  // Stood two seconds into the step, well before its hold, so what follows is read of one tick however slow the machine.
  await standAt(page, 2700);
  // D47's card takes the list slot here, and the map stands at the canvas's middle: the guide's card stands at the right,
  // and the step's frame puts the handover in the stage between the two.
  await expect(page.getByTestId('panel')).toHaveAttribute('data-slot', 'slot');
  await expect(card(page)).toHaveAttribute('data-side', 'right', { timeout: 20_000 });
  await expect.poll(() => placement(page), { timeout: 20_000 }).toEqual([]);
  await expect.poll(async () => (await framed(page, { drones: [47, 28], tracks: [18], labels: [] })).problems, { timeout: 30_000 }).toEqual([]);
  // Paused, the focus is still in the guide's card, on Play.
  await expect(page.getByTestId('guide-play')).toBeFocused();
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
