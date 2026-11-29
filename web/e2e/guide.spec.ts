import AxeBuilder from '@axe-core/playwright';
import { type Page, expect, test } from '@playwright/test';
import { AGAINST_CENTRAL } from '../src/guide/aboutText';
import { DISMISSED_KEY } from '../src/guide/dismissal';
import { RUN_FIGURES, type RunFigure, figureTicks } from '../src/guide/figures';
import { SOURCE_URL } from '../src/guide/links';
import { STEPS, TOUR_MINUTES, captionIndex, rateOf, tourSeconds, viewAt } from '../src/guide/steps';
import { DRONE_CLIMBED, DRONE_RELAY, DRONE_SILENT } from '../src/scene/marks';
import { droneCell } from '../src/scene/symbolGeometry';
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
  __skeinMarks: { count: number; kind: Uint8Array; a: Float64Array; b: Float64Array; cell: Uint8Array; num: Float64Array; x: Float32Array; y: Float32Array; visible: Uint8Array };
  __skeinSceneStats: { measuredRegionSegments: number };
  __skeinView: { mpp: number };
  __shown?: { is: string | null; text: string; seeking: boolean; tick: number | null; custody: string | null }[];
};

/**
 * Step 2's handover, read off the step and its figures, so the tests below follow the scene the search found
 * (`tools/tour/scenes.mjs`; `steps.test.ts` holds the step to that record): the drone the step opens on, which hands
 * over; the drone its fourth caption selects, which takes over; the track whose row its figures read; the ticks of the
 * hold, of the handed-over caption and of the newcomer's; and what the page shows for a figure (`shows`).
 */
function handover() {
  const step = STEPS[1];
  const id = (sel: (typeof step)['select'] | undefined) => (sel?.kind === 'drone' ? sel.id : -1);
  const row = RUN_FIGURES[1].find((f) => f.read.at === 'row')!;
  const [hold, over, next] = [1, 2, 3].map((i) => Math.round(step.captions[i].at * 10));
  const shows = (caption: number, at: RunFigure['read']['at'], n = 0) => RUN_FIGURES[1].filter((f) => f.caption === caption && f.read.at === at)[n].shows;
  return { step, from: id(step.select), to: id(step.captions[3].select), track: row.read.at === 'row' ? row.read.track : '', hold, over, next, shows };
}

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

/** One frame of a playing step, read inside the page in one turn: the view the store holds and the tick drawn. */
interface Instant {
  tick: number;
  lens: string;
  comms: boolean;
  select: string | null;
  rate: number;
  playing: boolean;
}

/**
 * Step `n`'s page, started and playing from its own second, and what it held at the first frame it did. The step's start
 * is a seek into its scene, of 4.4 minutes of a fifty-drone run for step 2, which a loaded machine or CI's takes many
 * seconds over: until it lands the page shows the ticks on the way, so nothing of the scene is read before this, and a
 * seek sent before it races the step's own.
 *
 * The run plays on from here, at its own pace and not the test's: a caption, a selection or a hold comes when the run
 * reaches it, however long the runner took over the lines between. So what a test reads of a playing step it reads
 * here, in the page, in the one frame the condition first holds (the first caption on the card, its line saying what
 * Space does, the focus on Next), and anything else it reads standing on a tick (`standAt`), never off a page that is
 * still playing.
 */
async function playing(page: Page, n: number): Promise<Instant> {
  await started(page);
  await expect(card(page)).toHaveAttribute('data-mode', 'step');
  const at = await page.waitForFunction((t) => {
    const s = (window as unknown as Win).__skeinStore.getState();
    const text = (id: string) => document.querySelector(`[data-testid="${id}"]`);
    if (!s.playing || (s.curr?.tick ?? 0) < t || s.seekTo !== null) return false;
    if (text('guide-caption')?.getAttribute('data-caption') !== '0' || text('guide-hint')?.textContent !== 'Space pauses.') return false;
    if (document.activeElement?.getAttribute('data-testid') !== 'guide-next') return false;
    return { tick: s.curr!.tick, lens: s.lens, comms: s.layers.comms, select: s.selection === null ? null : s.selection.kind === 'drone' ? `D${s.selection.id}` : 'track', rate: s.rate, playing: s.playing };
  }, STEPS[n - 1].start * 10, { timeout: 120_000 });
  return (await at.jsonValue()) as Instant;
}

/**
 * Watch what the guide's card shows from the page's first moment: each change of its caption (`preparing`, then a
 * caption's index), with whether a seek was still on its way, the tick drawn and the strip's custody figure then. So a
 * test can say what the card showed during the wait for a step's scene, however short the wait was on this machine.
 */
async function watchCaptions(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Win;
    w.__shown = [];
    new MutationObserver(() => {
      const el = document.querySelector('[data-testid="guide-caption"]');
      const is = el?.getAttribute('data-caption') ?? null;
      const seen = w.__shown!;
      if (!el || is === null || seen[seen.length - 1]?.is === is) return;
      const s = w.__skeinStore?.getState();
      seen.push({ is, text: el.textContent ?? '', seeking: !s || s.seekTo !== null || s.landed === null, tick: s?.curr?.tick ?? null, custody: document.querySelector('[data-testid="custody"]')?.textContent ?? null });
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-caption'] });
  });
}

/** What the page shows where a run figure is read (`figures.ts`). */
function shown(page: Page, f: RunFigure) {
  const r = f.read;
  if (r.at === 'custody') return expect(page.getByTestId('custody')).toHaveText(f.shows, { timeout: 20_000 });
  if (r.at === 'breakdown') return expect(page.getByTestId('custody-breakdown')).toHaveText(f.shows, { timeout: 20_000 });
  if (r.at === 'mesh') return expect(page.getByTestId('mesh')).toHaveText(f.shows, { timeout: 20_000 });
  if (r.at === 'summary') return expect(page.getByTestId('panel').locator('.card-summary')).toContainText(f.shows, { timeout: 20_000 });
  if (r.at === 'reason') return expect(page.getByTestId('reason')).toContainText(f.shows, { timeout: 20_000 });
  // The Orders panel's newest card's count of who holds its order.
  if (r.at === 'order') return expect(page.getByTestId('order-receipt').first()).toHaveText(f.shows, { timeout: 20_000 });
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
 * Whether each drone and each track named (by its number), each label named and (with `all`) every drone and track mark
 * drawn, and the station's unless `all` is `'vehicles'`, stands inside the visible stage, clear of the guide's card and
 * of the stage's own controls by a symbol's half width; and, with `ring`, the circle of that many metres round that
 * drone, the ground its camera sees, too. Each problem in words.
 */
async function framed(page: Page, want: { drones: number[]; tracks?: number[]; labels: string[]; all?: boolean | 'vehicles'; ring?: { drone: number; m: number } }): Promise<{ problems: string[]; at: Record<string, [number, number]> }> {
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
      if (!named && !(want.all && (drone || track || (m.kind[i] === 3 && want.all !== 'vehicles')))) continue;
      if (!m.visible[i]) problems.push(`${name} off the canvas`);
      else check(name, m.x[i] - HALF, m.y[i] - HALF, m.x[i] + HALF, m.y[i] + HALF);
      if (want.ring && drone && m.a[i] === want.ring.drone) {
        // The circle itself, against the stage's visible part (a docked card ends it) and the guide's card.
        const [x, y, r] = [m.x[i], m.y[i], want.ring.m / w.__skeinView.mpp];
        if (x - r < v.left || x + r > v.right || y - r < v.top || y + r > v.bottom) problems.push(`${name}'s ring outside the visible stage`);
        const g = chrome[0];
        if (Math.hypot(Math.max(g.l - x, 0, x - g.r), Math.max(g.t - y, 0, y - g.b)) < r) problems.push(`${name}'s ring under ${g.sel}`);
      }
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
    // Whole: no part of it is reached only by scrolling inside it, its actions least of all.
    const el = document.querySelector('[data-testid="guide"]')!;
    if (el.scrollHeight > el.clientHeight + 1) out.push(`taller than its room by ${el.scrollHeight - el.clientHeight} px: it scrolls`);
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
    // Nine page loads, seven of them a step and its seek into its scene, 25 seeks to the ticks the run's figures are
    // read at, and one order given, in a scene of its own (82.9 s was the slowest of three runs with eight loads and
    // 23 seeks; 5.1 min on PR #15's runner).
    test.setTimeout(ciTimeout(82_900));
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1600, height: 900 });
    await watchCaptions(page);
    await page.goto('/?lookahead=0');
    await started(page);
    // The welcome's button says how long the tour takes, as the steps' own times give it.
    expect(TOUR_MINUTES).toBe(Math.round(tourSeconds() / 60));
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
      // Landed on its second, it plays at its speed in its view, its first caption on the card with the line that says
      // what Space does, and Next holding the focus, so Enter goes on: all of one frame, read in the page (`playing`).
      const { tick, ...at } = await playing(page, n);
      expect(at, `step ${n}`).toEqual({ lens: step.lens, comms: step.comms, select: step.select?.kind === 'drone' ? `D${step.select.id}` : null, rate: rateOf(step.speed), playing: true });
      expect(tick, `step ${n}`).toBeGreaterThanOrEqual(step.start * 10);
      await expect(page.getByTestId('guide-back')).toBeVisible();
      await expect(page.getByTestId('guide-exit')).toBeVisible();
      // What the card showed on the way: the wait said as a wait while the scene was simulated to its start, and its
      // first caption only once the run stood on the step's own tick, where the strip's figures are the scene's.
      const shown = await page.evaluate(() => (window as unknown as Win).__shown ?? []);
      expect(shown.slice(0, 2).map((x) => [x.is, x.seeking]), `step ${n}: ${JSON.stringify(shown.slice(0, 3))}`).toEqual([['preparing', true], ['0', false]]);
      expect(shown[1].tick, `step ${n}`).toBe(step.start * 10);
      const clock = `T+${String(Math.floor(step.start / 60)).padStart(2, '0')}:${String(step.start % 60).padStart(2, '0')}`;
      expect(shown[0].text, `step ${n}`).toBe(`Preparing this scene: simulating to ${clock}, where it starts. The counts at the top are not the scene’s until then.`);
      expect(shown[1].text, `step ${n}`).toBe(step.captions[0].text);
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
    // Paused by the seeks, the card offers Play, and the line says how to go on.
    await expect(page.getByTestId('guide-play')).toBeVisible();
    await expect(page.getByTestId('guide-hint')).toHaveText('Paused. Play or Space goes on.');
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

    // Step 2: Hand off before losing sight. The drone that hands over is selected and its card open; the newcomer's
    // after the handover.
    await loaded(2);
    read.push(await runFigures(page, 2));
    await caption(2, 3);
    await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', `drone:${handover().to}`);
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

    // Step 5: Cut off by terrain, back by itself. The order's line with the team out, the climb in Truth, the relay in
    // the picture, the picture of its vehicles settling at 8×, and D3's card. Its address carries the order, and the
    // Orders panel is open to show its line.
    await loaded(5);
    await expect(page.getByTestId('guide-next')).toHaveText('Finish');
    await expect(page.getByTestId('orders-panel')).toBeVisible();
    read.push(await runFigures(page, 5));
    // The caption that plays faster sets the speed, and the last sets it back: read standing on each one's first tick.
    await caption(5, 4);
    expect((await view(page)).rate).toBe(rateOf(8));
    await caption(5, 5);
    expect((await view(page)).rate).toBe(rateOf(1));
    // Where the step ends, by premise: the first tick from which the count stands at 3/3 held for half a minute (the
    // search's `held_all_tick`; it stands from T+01:28.9 to T+02:31.7). The count is 3/3 there and still half a minute
    // on; the tick before it is short, two tracks on one vehicle just merged and the vehicle's next track not yet held.
    // No track is marked lost on the map at either tick: this run drops none.
    const last = Math.round(STEPS[4].captions[5].at * 10);
    const lost = page.locator('.label:not([hidden])', { hasText: /LOST/ });
    await standAt(page, last - 1);
    await expect(page.getByTestId('custody')).toHaveText('2/3 held', { timeout: 20_000 });
    await expect(lost).toHaveCount(0);
    await standAt(page, last + 300);
    await expect(page.getByTestId('custody')).toHaveText('3/3 held', { timeout: 20_000 });
    await standAt(page, last);
    await expect(lost).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId('custody')).toHaveText('3/3 held', { timeout: 20_000 });
    // The relay's card (M2 D12: a heard drone's card is its own record). Its own account leads: the summary, Task and
    // WHY say it is the relay and why, with no option it will not take; the chip and the line under the summary are
    // the station's reading, by name.
    const relay = page.getByTestId('panel');
    // The second it climbed in, as its card writes it: the Truth caption's, which is on the climb's tick (`steps.test.ts`).
    const climbed = `T+00:${String(Math.floor(STEPS[4].captions[2].at)).padStart(2, '0')}`;
    await expect(relay).toHaveAttribute('data-selected', 'drone:3');
    await expect(relay.getByTestId('activity')).toHaveText('RELAY');
    await expect(relay.locator('.card-summary')).toHaveText(`Relay for its team since it climbed at ${climbed}: the station’s heartbeat names it, so it holds its place and takes no vehicle, and the team keeps its link through it.`, { timeout: 20_000 });
    await expect(relay.getByTestId('station-climb')).toHaveText('At the station: its last heartbeat reported the climb and the station hears it directly, so the map names it RELAY.', { timeout: 20_000 });
    await expect(relay).toContainText('relay · holding its place');
    await expect(relay.getByTestId('reason')).toContainText('Holding its place as the relay · climbed ');
    await expect(relay.getByTestId('climb-why')).toHaveText([
      'Why it climbed: 10 s or more had passed without the station, and of the 6 drones it heard, itself among them, it ranked lowest: searchers before custodians, then by the value of the task.',
      'Why it holds its place: a station heartbeat it heard in the last 10 s names it and it hears 5 teammates, so it is the relay: their reports reach the station through it, and it bids for no vehicle.',
    ]);
    await expect(relay.getByTestId('alternatives')).toHaveCount(0);
    await expect(relay.getByTestId('choice-note')).toHaveCount(0);
    // The focus stays in the guide's card through the guide's own selection: on Play, the run being paused.
    await expect(page.getByTestId('guide-play')).toBeFocused();
    // How many ticks each step's figures were read at: every caption's first and last that a figure names.
    console.log(JSON.stringify({ scene: 'run figures', ticks: read }));
    expect(read).toEqual([4, 7, 2, 4, 7]);

    // View as D3: the same account, the drone's own, and no line from the station. The visitor collapses the card and
    // shows it again: the lens stays the one they took, and D3 stays selected (the card shown again sets nothing a
    // caption did not just change).
    await page.keyboard.press('3');
    await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'view');
    await expect(relay.locator('.card-summary')).toContainText(`Relay for its team since it climbed at ${climbed}`, { timeout: 20_000 });
    await expect(relay.getByTestId('activity')).toHaveText('RELAY');
    await expect(relay.getByTestId('station-climb')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    await page.keyboard.press('g');
    await expect(card(page)).toHaveAttribute('data-mode', 'step');
    await expect(page.getByTestId('guide-caption')).toHaveText(STEPS[4].captions[5].text);
    expect([(await view(page)).lens, (await view(page)).select]).toEqual(['view', 'D3']);
    await page.keyboard.press('1');
    await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'picture');

    // Finish: the closing card, in place. Its Back shows the step again.
    const here = await address(page);
    await page.getByTestId('guide-next').click();
    await expect(card(page)).toHaveAttribute('data-mode', 'closing');
    await expect(page.getByRole('region', { name: 'That was the tour' })).toBeVisible();
    await expect(card(page)).toContainText('Every drone and every tracked vehicle opens a card, from the map or from its row in a list, and ? lists the keys.');
    await expect(card(page)).toContainText('To give an order, open a vehicle’s card and press Set high priority: it goes out through the ground station and asks for two drones on that vehicle.');
    expect(await address(page)).toBe(here);
    // Other scenes, each a link on the page's own path; About; the source.
    const scenes = await card(page).locator('.guide-scenes a').evaluateAll((links) => links.map((l) => [l.textContent, l.getAttribute('href')]));
    expect(scenes).toEqual([
      ['Valley Watch', '/?scenario=/valley-watch.json&seed=1&lookahead=0'],
      ['Valley Watch, with interference', '/?scenario=/valley-watch-contested.json&seed=1&lookahead=0'],
      ['Cut Off', '/?scenario=/cut-off.json&seed=1&lookahead=0'],
      ['Far Valleys', '/?scenario=/far-valleys.json&seed=1&lookahead=0'],
      ['Stranded', '/?scenario=/stranded.json&seed=1&lookahead=0'],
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
    // The order the closing card invites, as it says: a vehicle's card, Set high priority. Sent through the ground
    // station, pending while the run is paused, then the vehicle has two custody slots, one of them filled. Given in
    // Far Valleys, one of the closing card's scenes, after its mast is up, where one drone holds T003 alone: which
    // drone is the run's to say (D3, then D5 once a claim was read by position), and the summary names one and no more.
    await page.goto('/?scenario=/far-valleys.json&seed=1&at=507.5&lookahead=0');
    await started(page);
    await standAt(page, 5075);
    await page.getByTestId('list-slot').locator('.list-row', { has: page.locator('.name', { hasText: /^T003$/ }) }).click();
    const order = page.getByTestId('panel');
    await expect(order.locator('.card-summary')).toHaveText(/^Held since T\+\d\d:\d\d, now by D\d+\. Last measured /, { timeout: 20_000 });
    await order.getByRole('button', { name: 'Set high priority' }).click();
    await expect(order.getByRole('button', { name: 'Pending · applies on play' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Orders: 1 in progress' })).toBeVisible();
    await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().play());
    await expect(order.getByRole('button', { name: 'Clear high priority' })).toBeVisible({ timeout: 30_000 });
    await expect(order.locator('.card-summary')).toContainText('1 of its 2 slots', { timeout: 20_000 });
    expect(errors).toEqual([]);
  });
});

test('step 2 holds at the handover: the run pauses on the tick the old custodian is outbid with the focus on Play, both cards and the row say what the caption says, Enter plays on to the handed-over caption and never skips the step, the hold’s line shows only while the run stands there, and played into again the run stops there again; Exit leaves the tour in the scene, with no reload', async ({ page }) => {
  // The handover is played into from 4.1 s before it, and once more from 1.3 s before it: 19.8 s on one worker (22.6,
  // 21.7 and 22.8 s over three runs when the first was from 7.3 s before it; 30.0 s when it played from the step's
  // start; 46 s on PR #15's runner).
  test.setTimeout(ciTimeout(30_000));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 900 });
  // The step alone names its scene: the URL is set to it before the session starts.
  await page.goto('/?tour=2&lookahead=0');
  await started(page);
  const page0 = { pathname: '/', search: '?lookahead=0' };
  expect(await address(page)).toBe(stepUrl(2, page0));
  // The scene as the search found it: the drone that hands over (`from`), the one that takes over (`to`), the track,
  // and the ticks of the hold (the old custodian outbid), of the handed-over caption and of the newcomer's.
  const { step, from, to, track, hold, over, next, shows } = handover();
  const caption = page.getByTestId('guide-caption');
  const held = page.getByTestId('guide-held');
  const hint = page.getByTestId('guide-hint');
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
  /** The run plays again and has left `tick` behind: waited for in the page, whatever caption it has reached since. */
  const playedPast = (tick: number) =>
    page.waitForFunction((t) => {
      const s = (window as unknown as Win).__skeinStore.getState();
      return s.playing && s.seekTo === null && (s.curr?.tick ?? 0) > t;
    }, tick, { timeout: 60_000 });
  const standing = (tick: number) =>
    page.waitForFunction((t) => {
      const s = (window as unknown as Win).__skeinStore.getState();
      return !s.playing && s.seekTo === null && s.landed === t && s.curr?.tick === t;
    }, tick, { timeout: 60_000 });
  // The step plays from its own second with the old custodian selected: one frame's reading, in the page (`playing`).
  expect((await playing(page, 2)).select).toBe(`D${from}`);
  // Before the hold, stood on a tick eight seconds into the step: the old custodian holds the track alone, as its card
  // and its row say, and no line says the run was stopped to be read. The hold is 12.1 s of playback from the step's
  // start, and a runner may take longer than that over these lines.
  const panel = page.getByTestId('panel');
  const row = page.getByTestId('list-slot').locator('.list-row', { has: page.locator('.name', { hasText: new RegExp(`^${track}$`) }) }).locator('.status');
  const early = step.start * 10 + 80;
  expect(early).toBeLessThan(hold - 10);
  await standAt(page, early);
  await expect(panel).toHaveAttribute('data-selected', `drone:${from}`);
  await expect(panel.locator('.card-summary')).toContainText(`${shows(0, 'summary')}, which nobody else held`, { timeout: 20_000 });
  await expect(row).toHaveText(`held · D${from}`);
  await expect(caption).toHaveText(step.captions[0].text);
  await expect(held).toHaveCount(0);
  await expect(hint).toHaveText('Paused. Play or Space goes on.');
  // Played on, the run reaches the hold: paused on the very tick the old custodian is outbid, however late the pause
  // reached the worker.
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().play());
  await expect(caption).toHaveAttribute('data-caption', '1', { timeout: 60_000 });
  await expect(caption).toHaveText(step.captions[1].text);
  await standing(hold);
  // What the caption says is on screen: the old custodian handing the track over to the newcomer, the loss of its line
  // of sight predicted that far ahead, the row naming both, and the count as the next caption gives it.
  await expect(panel.locator('.card-summary')).toContainText(shows(1, 'summary'), { timeout: 20_000 });
  await expect(page.getByTestId('reason')).toContainText(`${shows(1, 'reason', 1)}: ${shows(1, 'reason', 0)}; watching until D${to} reports`);
  await expect(row).toHaveText(shows(1, 'row', 0));
  await expect(page.getByTestId('custody')).toHaveText(shows(2, 'custody'));
  await expect(held).toHaveText('Paused here so this can be read. Play or Space goes on.');
  await expect(hint).toHaveCount(0);
  // The focus is on Play, the filled button: Enter plays on. It does not load step 3.
  await expect(page.getByTestId('guide-play')).toBeFocused();
  await page.keyboard.press('Enter');
  await playedPast(hold);
  // What stays so for as long as it plays, whichever caption the run has reached: on step 2's own address, Play and the
  // hold's line gone, the focus back on Next. (The run plays on from here to the step's last caption, which holds again and ends the step.)
  expect((await view(page)).playing).toBe(true);
  expect(await address(page)).toBe(stepUrl(2, page0));
  await expect(page.getByTestId('guide-play')).toHaveCount(0);
  await expect(held).toHaveCount(0);
  await expect(page.getByTestId('guide-next')).toBeFocused();
  // Then each caption's words against the cards and the row, stood on a tick of its own: the run plays at 1×, and a
  // runner slower than the captions' ten seconds would otherwise read one caption's words against the next one's card.
  expect([over + 14 < next, over + 24 < next]).toEqual([true, true]);
  await standAt(page, over + 14);
  await expect(caption).toHaveText(step.captions[2].text);
  await expect(panel.locator('.card-summary')).toContainText(shows(2, 'summary'), { timeout: 20_000 });
  await expect(row).toHaveText(`held · D${to}`);
  // The newcomer's card, once the caption selects it: it took the track from the old custodian. The focus stays in the
  // guide's card.
  await standAt(page, next + 14);
  await expect(caption).toHaveAttribute('data-caption', '3');
  await expect(panel).toHaveAttribute('data-selected', `drone:${to}`);
  await expect(page.getByTestId('reason')).toContainText(shows(3, 'reason'));
  await expect(card(page).locator(':focus')).toHaveCount(1);
  // Scrubbed back before the hold and played into it again, the run stops there again: its caption is never played through.
  await standAt(page, hold - 13);
  await expect(caption).toHaveAttribute('data-caption', '0');
  await expect(held).toHaveCount(0);
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().play());
  await expect(caption).toHaveAttribute('data-caption', '1', { timeout: 30_000 });
  await standing(hold);
  await expect(held).toBeVisible();
  // Space goes on from the hold, as its line says: the focus on Play is the guide's doing, so Space is still play.
  await expect(page.getByTestId('guide-play')).toBeFocused();
  await page.keyboard.press(' ');
  await playedPast(hold);
  expect((await view(page)).playing).toBe(true);
  await expect(hint).toHaveText('Space pauses.');
  // Paused by the visitor elsewhere in that caption's time, the hold's line is not there: it is the hold's own tick's.
  expect(hold + 2).toBeLessThan(over);
  await standAt(page, hold + 2);
  await expect(caption).toHaveAttribute('data-caption', '1');
  await expect(page.getByTestId('guide-play')).toBeVisible();
  await expect(held).toHaveCount(0);
  await expect(hint).toHaveText('Paused. Play or Space goes on.');
  await expect(row).toHaveText(`held · D${to}`);
  // A seek past the hold while playing is the visitor's, and is not pulled back to it.
  await standAt(page, hold - 13);
  await page.evaluate(async (t) => {
    const s = (window as unknown as Win).__skeinStore.getState();
    s.play();
    await s.seek(t);
  }, over + 14);
  // It lands past the hold and plays on from there: never paused, and never back on the hold's tick.
  await page.waitForFunction((t) => {
    const s = (window as unknown as Win).__skeinStore.getState();
    return s.seekTo === null && s.playing && (s.curr?.tick ?? 0) >= t;
  }, over + 14, { timeout: 60_000 });
  expect(Number(await caption.getAttribute('data-caption'))).toBeGreaterThanOrEqual(2);
  expect(await page.evaluate(() => (window as unknown as { __heldWhilePlaying: number[] }).__heldWhilePlaying)).toEqual([]);
  // The step's last caption holds too, and there the step is over: 29 ticks on, the count is no longer the one its
  // captions teach. So the line says the step has ended, Next is the filled button and has the focus, and Play is
  // offered quietly: Enter goes on to step 3, and does not play on past the step.
  const last = Math.round(step.captions[step.captions.length - 1].at * 10);
  await page.getByTestId('guide-back').focus();
  await standAt(page, last);
  await expect(caption).toHaveAttribute('data-caption', String(step.captions.length - 1));
  await expect(held).toHaveText('Paused at the end of this step. Next goes on.');
  await expect(page.getByTestId('guide-next')).toBeFocused();
  await expect(page.getByTestId('guide-next')).toHaveClass(/\bprimary\b/);
  await expect(page.getByTestId('guide-play')).toHaveClass(/\bquiet\b/);
  // Stood on a tick of the handed-over caption, where the guide's selection is the old custodian again, whatever the
  // run played to.
  await standAt(page, over + 24);
  await expect(caption).toHaveAttribute('data-caption', '2');
  await expect.poll(async () => (await view(page)).select).toBe(`D${from}`);
  // Exit: the card goes, the URL drops `tour`, the scene and the session stay.
  await page.getByTestId('guide-exit').click();
  await expect(card(page)).toHaveCount(0);
  expect(await address(page)).toBe(stepUrl(2, page0, false));
  expect(await page.evaluate(() => (window as unknown as { __kept?: boolean }).__kept)).toBe(true);
  expect((await view(page)).select).toBe(`D${from}`);
  // Off the tour, G brings the welcome, not the step.
  await page.keyboard.press('g');
  await expect(card(page)).toHaveAttribute('data-mode', 'welcome');
  expect(errors).toEqual([]);
});

test('steps 2 and 5 are framed: at 1600 × 900, 1920 × 1080 and 1366 × 630 the handover’s two drones and its vehicle, and the stranded team’s six drones with the labels its captions read, stand inside the stage, clear of the guide’s card and of the stage’s controls; the climbed chevron is on the relay alone, and only once the station has heard of the climb', async ({ page }) => {
  // Six page loads, three of the fifty-drone scene, at three window sizes, and the closing card at each: 36.3, 33.7 and
  // 31.6 s over three runs on one worker.
  test.setTimeout(ciTimeout(36_300));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const sizes = [[1600, 900], [1920, 1080], [1366, 630]] as const;
  const apart: number[] = [];
  const closeIn: number[] = [];
  /** Each drone's mark as the map draws it: its atlas cell and its flags. */
  const drawn = () =>
    page.evaluate(() => {
      const m = (window as unknown as Win).__skeinMarks;
      const out: Record<string, [number, number]> = {};
      for (let i = 0; i < m.count; i++) if (m.kind[i] === 1) out[`D${m.a[i]}`] = [m.cell[i], m.b[i]];
      return out;
    });
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    // Step 2, stood on its first tick and on the hold's: the two drones and the track, and the map drawn close in.
    await page.goto('/?tour=2&lookahead=0');
    await playing(page, 2);
    const h = handover();
    const want2 = { drones: [h.from, h.to], tracks: [Number(h.track.slice(1))], labels: [] };
    await standAt(page, STEPS[1].start * 10);
    await expect.poll(async () => (await framed(page, want2)).problems, { message: `step 2 at ${width} × ${height}, its first tick`, timeout: 30_000 }).toEqual([]);
    await standAt(page, h.hold);
    await expect.poll(async () => (await framed(page, want2)).problems, { message: `step 2 at ${width} × ${height}`, timeout: 30_000 }).toEqual([]);
    expect(await placement(page), `step 2 at ${width} × ${height}`).toEqual([]);
    // Close in: the two drones, 500 m apart on the ground on that tick (docs/perf/tour/scenes.json, `at_outbid`), stand
    // over 120 px apart, where the whole map at 1600 × 900, 15.6 m a pixel, would put them 32 px apart.
    const at = (await framed(page, want2)).at;
    const [p, q] = [at[`D${h.from}`], at[`D${h.to}`]];
    apart.push(Math.round(Math.hypot(p[0] - q[0], p[1] - q[1])));
    // Step 5, close in on the stranded team: in contact as it opens, cut off at the hold, in Truth with D3's card open
    // (which narrows the stage, or takes the list's place on the laptop), heard again with the relay named, and at the
    // last caption, the vehicles found, with D3's card again. All six drones stand inside the stage each time, with the label the caption reads.
    await page.goto('/?tour=5&lookahead=0');
    await playing(page, 5);
    const [c1, c2, c3, , c4] = STEPS[4].captions.slice(1).map((c) => Math.round(c.at * 10));
    const scenes: [number, string[], string | null][] = [
      [STEPS[4].start * 10, [], null],
      [c1, ['6 OUT'], null],
      [c2 + 50, ['TRUE POSITION · ', ' · 160 M AGL'], 'drone:3'],
      [c3, ['RELAY · '], null],
      [c4, ['RELAY · '], 'drone:3'],
    ];
    for (const [tick, labels, selected] of scenes) {
      await standAt(page, tick);
      // The guide's own selection, or none: the inspector stays on the page, hidden, with nothing selected.
      await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', selected ?? 'none');
      await expect.poll(async () => (await framed(page, { drones: [1, 2, 3, 4, 5, 6], labels, all: 'vehicles' })).problems, { message: `step 5 at ${width} × ${height}, tick ${tick}`, timeout: 30_000 }).toEqual([]);
    }
    expect(await placement(page), `step 5 at ${width} × ${height}`).toEqual([]);
    // The chevron, by the map's own marks. On the last tick before the station hears D3 the picture marks no climb,
    // though D3 has been climbing for 11.1 s: its cell is the silent searcher's. On the next it is the climbed cell, with
    // RELAY, and no other drone carries either.
    const climb = DRONE_CLIMBED | DRONE_RELAY;
    await standAt(page, c3 - 1);
    await expect.poll(async () => Object.values(await drawn()).map(([, flags]) => flags & climb), { message: `no climb in the picture at ${width} × ${height}`, timeout: 20_000 }).toEqual([0, 0, 0, 0, 0, 0]);
    expect((await drawn()).D3).toEqual([droneCell('search', true), expect.any(Number)]);
    expect((await drawn()).D3[1] & DRONE_SILENT).toBe(DRONE_SILENT);
    await standAt(page, c3);
    await expect.poll(async () => (await drawn()).D3, { message: `the relay at ${width} × ${height}`, timeout: 20_000 }).toEqual([droneCell('search', false, false, true), climb]);
    expect(Object.entries(await drawn()).filter(([, [, flags]]) => (flags & climb) !== 0).map(([name]) => name)).toEqual(['D3']);
    await standAt(page, c4);
    closeIn.push(Math.round((await page.evaluate(() => (window as unknown as Win).__skeinView.mpp)) * 10) / 10);
    // The closing card, the tallest, stands whole at this size too: its actions are in reach without scrolling.
    await page.getByTestId('guide-next').click();
    await expect(card(page)).toHaveAttribute('data-mode', 'closing');
    await expect(card(page).getByRole('button', { name: 'Explore' })).toBeInViewport({ ratio: 1 });
    expect(await placement(page), `the closing card at ${width} × ${height}`).toEqual([]);
    await page.getByTestId('guide-back').click();
    await expect(card(page)).toHaveAttribute('data-mode', 'step');
  }
  console.log(JSON.stringify({ scene: 'framed', handoverDronesPx: apart, strandedMetresPerPx: closeIn }));
  expect(apart.every((px) => px > 120), String(apart)).toBe(true);
  // Close in: under 5 m a pixel, where every drone's label carries its height, the figure the Truth caption reads.
  expect(closeIn.every((mpp) => mpp < 5), String(closeIn)).toBe(true);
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
  // Its sections in order: what was found against a central controller stands after what is simulated and before the limits.
  const headings = ['What is simulated', 'Against a central controller', 'What it is not, and its limits', 'What it covers', 'Data and credits', 'Links'];
  for (const heading of headings) await expect(about.getByRole('heading', { name: heading })).toBeVisible();
  await expect(about.getByRole('heading', { level: 3 })).toHaveText(headings);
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
  // Against a central controller: every paragraph of it, each an element of its own.
  for (const words of AGAINST_CENTRAL) await expect(about.getByText(words, { exact: true })).toBeVisible();
  // Axe on About: its words' contrast, its muted words at 6:1, the dialog named, its lists lists, its links named. The
  // dialog is taller than the page and scrolls, and axe reads the words in view: read at its top, then at its foot.
  const rules = ['aria-dialog-name', 'button-name', 'link-name', 'list', 'listitem', 'definition-list', 'dlitem', 'empty-heading', 'aria-allowed-attr', 'aria-valid-attr-value'];
  const top = await axe(page, '[data-testid="about"]', rules);
  await about.evaluate((d) => d.scrollTo(0, d.scrollHeight));
  const foot = await axe(page, '[data-testid="about"]', rules);
  const muted = await mutedText(page, '[data-testid="about"]');
  console.log(JSON.stringify({ scene: 'about', checked: [top.checked, foot.checked], muted: muted.checked }));
  expect([top.violations, foot.violations, muted.below]).toEqual([[], [], []]);
  // It read 27 nodes at its top and 27 at its foot when added (1600 × 900), and each floor was set five under. With the
  // section against a central controller it reads 24 and 24: its four paragraphs stand in view where more and shorter
  // nodes did, so the floors, unchanged, are two under. The muted words are the six headings, the five terms and the
  // foot.
  expect(top.checked).toBeGreaterThanOrEqual(22);
  expect(foot.checked).toBeGreaterThanOrEqual(22);
  expect(muted.checked).toBeGreaterThanOrEqual(12);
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

test('at the laptop’s 1366 × 630 the rail holds the Guide button whole and pressable above Keys, and step 2’s card stands at the right, clear of the strip, the timeline, the stage’s controls and the map’s centre, with the old custodian’s card in the list slot and the handover clear of both', async ({ page }) => {
  // 5.9, 6.0 and 6.1 s over three runs on one worker, 12.9 s in one earlier: one load of the fifty-drone scene and a
  // seek in it.
  test.setTimeout(ciTimeout(12_900));
  await page.setViewportSize({ width: 1366, height: 630 });
  await page.goto('/?tour=2&lookahead=0');
  // The guide made the selection, so the focus stays on its Next, though a selection gives the card's heading the focus
  // at this size: Enter goes on. Read in the page, in the frame the step first plays (`playing` waits for it).
  const h = handover();
  expect((await playing(page, 2)).select).toBe(`D${h.from}`);
  // Stood eight seconds into the step, well before its hold, so what follows is read of one tick however slow the machine.
  await standAt(page, h.step.start * 10 + 80);
  // The old custodian's card takes the list slot here, and the map stands at the canvas's middle: the guide's card stands
  // at the right, and the step's frame puts the handover in the stage between the two.
  await expect(page.getByTestId('panel')).toHaveAttribute('data-slot', 'slot');
  await expect(card(page)).toHaveAttribute('data-side', 'right', { timeout: 20_000 });
  await expect.poll(() => placement(page), { timeout: 20_000 }).toEqual([]);
  await expect.poll(async () => (await framed(page, { drones: [h.from, h.to], tracks: [Number(h.track.slice(1))], labels: [] })).problems, { timeout: 30_000 }).toEqual([]);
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
