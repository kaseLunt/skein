import { type Page, expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUN_FIGURES } from '../src/guide/figures';
import { STEPS } from '../src/guide/steps';
import type { useStore } from '../src/state/store';
import { framesSettled } from './frame';
import { encodeGif, encodePalettePng } from './gif';
import { type Rgba, decodePng } from './png';

/*
 * The README's pictures, made again from the running app and written to docs/media/, where the README shows them:
 *   cd web && npm run wasm && npm run build && MEDIA=1 npx playwright test e2e/capture-readme.spec.ts --workers=1
 * Each test opens the scene its picture's alt text names, holds the page to what the alt text says is on it, and only
 * then writes the file: a picture that no longer shows what the README says of it fails here and is not written. The
 * scenes of the tour's steps are read off the steps themselves (`src/guide/steps.ts`), so they follow the tour when a
 * change of behaviour moves it (`tools/tour/scenes.mjs`). What a scene shows beyond that is printed, for the alt text.
 * One worker: side by side, long seeks time out. The files are PNGs of 256 palette colours and one GIF (`e2e/gif.ts`);
 * the status strip's date and time group is the hour of the capture, so no two runs are byte for byte.
 */

/** docs/media/, resolved from this file whatever the working directory. */
const MEDIA = fileURLToPath(new URL('../../docs/media/', import.meta.url));

type Win = { __skeinStore: typeof useStore };

const started = (page: Page) => page.waitForFunction(() => (window as unknown as Win).__skeinStore?.getState().session !== null, undefined, { timeout: 120_000 });
/** The run paused and standing on `tick`, however it got there: the address's own seek, or `standAt`'s. */
const standing = (page: Page, tick: number) =>
  page.waitForFunction((t) => {
    const s = (window as unknown as Win).__skeinStore.getState();
    return !s.playing && s.landed === t && s.seekTo === null && s.curr?.tick === t;
  }, tick, { timeout: 180_000 });
async function standAt(page: Page, tick: number): Promise<void> {
  await page.evaluate(async (t) => {
    const s = (window as unknown as Win).__skeinStore.getState();
    s.pause();
    await s.seek(t);
  }, tick);
  await standing(page, tick);
}
/** A tour step's page playing from its own second, its first caption on the card: nothing is sought before this (`guide.spec.ts`, `playing`). */
async function stepPlaying(page: Page, n: number): Promise<void> {
  await started(page);
  await page.waitForFunction((t) => {
    const s = (window as unknown as Win).__skeinStore.getState();
    return s.playing && s.seekTo === null && (s.curr?.tick ?? 0) >= t && document.querySelector('[data-testid="guide-caption"]')?.getAttribute('data-caption') === '0';
  }, STEPS[n - 1].start * 10, { timeout: 180_000 });
}
/** The labels on the map that hold `text`, whole. */
const labels = (page: Page, text: RegExp) => page.locator('.label:not([hidden])').filter({ hasText: text }).allTextContents();
const strip = (page: Page) => ({ custody: page.getByTestId('custody'), breakdown: page.getByTestId('custody-breakdown'), mesh: page.getByTestId('mesh') });
/** A simulated second as the clock writes it. */
const clock = (s: number) => `T+${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

test('@media hero-cut-off: the README’s first picture, Cut Off seed 1 at the address ?scenario=/cut-off.json&seed=1&at=360, paused at T+06:00 in the operator’s picture, at 1600 × 900', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?scenario=/cut-off.json&seed=1&at=360');
  await started(page);
  await standing(page, 3600);
  // What the alt text says: the count and what it is short by, the Mesh readout, the group's badge a minute into the
  // cut, and no track marked lost (the run before v0.3.2 had lost T006 here).
  await expect(page.getByTestId('clock')).toHaveText('T+06:00');
  await expect(strip(page).custody).toHaveText('11/12 held', { timeout: 20_000 });
  await expect(strip(page).breakdown).toHaveText('1 untracked');
  await expect(strip(page).mesh).toHaveText('Mesh 35/50 · 1 group out');
  await expect.poll(() => labels(page, /15 OUT/), { timeout: 20_000 }).toEqual(['15 OUTLAST 1:00']);
  expect(await labels(page, /LOST/)).toEqual([]);
  await framesSettled(page);
  console.log(JSON.stringify({ picture: 'hero-cut-off.png', rows: await page.getByTestId('list-slot').locator('.list-row').count(), labels: await labels(page, /OUT|SEARCHING|CUSTODY|MAST/) }));
  writeFileSync(join(MEDIA, 'hero-cut-off.png'), encodePalettePng(decodePng(await page.screenshot())));
});

test('@media cut-and-heal: Cut Off seed 1 in the operator’s picture, a frame for each simulated second from T+04:50 to T+07:10, the map of a 1366 × 630 window from the Tracks list’s edge, with the strip above it and the timeline below, 900 × 590', async ({ page }) => {
  // 141 seeks, each waited still and photographed, then the GIF's coding: about four minutes on the desktop.
  test.setTimeout(1_800_000);
  await page.setViewportSize({ width: 1366, height: 630 });
  await page.goto('/?scenario=/cut-off.json&seed=1&at=290&lookahead=0');
  await started(page);
  await standing(page, 2900);
  // The picture's part of the page: from the Tracks list's right edge, where the map begins, 900 px wide, from the
  // strip's top to the timeline's foot. The window's last 146 px, the fleet bar's end and the stage's instruments, are
  // left out, as they were in the picture this one replaces.
  const clip = await page.evaluate(() => {
    const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
    const [list, top, foot] = [box('[data-testid="list-slot"]'), box('.status-strip'), box('.timeline')];
    return { x: Math.round(list.right), y: Math.round(top.top), width: 900, height: Math.round(foot.bottom - top.top) };
  });
  expect([clip.x, clip.width, clip.height]).toEqual([320, 900, 590]);
  const cut = STEPS[3];
  const [silent, heard] = [Math.round(cut.captions[1].at * 10), Math.round(cut.captions[4].at * 10)];
  const frames: Rgba[] = [];
  for (let s = 290; s <= 430; s++) {
    await standAt(page, s * 10);
    // What the alt text says of the cut and of the heal, each on its second: all in contact until the cut; the fifteen
    // silent, badged and counted five seconds after it; and all heard, twelve of twelve held, a second after it ends.
    if (s === 300) await expect(strip(page).mesh).toHaveText('Mesh 50/50', { timeout: 20_000 });
    if (s === Math.ceil(silent / 10)) {
      await expect(strip(page).mesh).toHaveText('Mesh 35/50 · 1 group out', { timeout: 20_000 });
      await expect.poll(() => labels(page, /15 OUT/), { timeout: 20_000 }).toHaveLength(1);
    }
    if (s === Math.ceil(heard / 10)) {
      await expect(strip(page).mesh).toHaveText('Mesh 50/50', { timeout: 20_000 });
      await expect(strip(page).custody).toHaveText('12/12 held', { timeout: 20_000 });
    }
    await framesSettled(page);
    frames.push(decodePng(await page.screenshot({ clip })));
  }
  expect([frames.length, Math.ceil(silent / 10), Math.ceil(heard / 10)]).toEqual([141, 305, 421]);
  const gif = encodeGif(frames, 10);
  console.log(JSON.stringify({ picture: 'cut-and-heal.gif', frames: frames.length, bytes: gif.length, clip }));
  writeFileSync(join(MEDIA, 'cut-and-heal.gif'), gif);
});

test('@media climb-relay: moment 5 where the tour leaves it, Stranded seed 1 with its order on the last caption’s tick, the tour exited and the relay selected, at 1600 × 900', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?tour=5');
  await stepPlaying(page, 5);
  const step = STEPS[4];
  const last = step.captions[step.captions.length - 1];
  await standAt(page, Math.round(last.at * 10));
  await expect(page.getByTestId('guide-caption')).toHaveText(last.text);
  // The tour's own selection and panel, then Exit: the card goes, the scene stays.
  const card = page.getByTestId('panel');
  await expect(card).toHaveAttribute('data-selected', 'drone:3');
  await page.getByTestId('guide-exit').click();
  await expect(page.getByTestId('guide')).toHaveCount(0);
  // What the alt text says: the strip, the relay's label, the order's card and the relay's own.
  await expect(page.getByTestId('clock')).toHaveText(clock(last.at));
  await expect(strip(page).custody).toHaveText('3/3 held', { timeout: 20_000 });
  await expect(strip(page).mesh).toHaveText('Mesh 6/6');
  await expect.poll(() => labels(page, /RELAY/), { timeout: 20_000 }).toEqual(['D3RELAY · 400 M AGL']);
  expect(await labels(page, /^T\d{3}/)).toEqual(['T001', 'T006', 'T007']);
  for (const words of ['Watch area · Loop west · P1', 'AT STATION', 'sent T+00:27']) await expect(page.getByTestId('orders-panel')).toContainText(words);
  await expect(page.getByTestId('order-receipt').first()).toHaveText('received by all 6');
  await expect(card.getByTestId('activity')).toHaveText('RELAY');
  const climbed = clock(step.captions[2].at);
  await expect(card.locator('.card-summary')).toHaveText(`Relay for its team since it climbed at ${climbed}: the station’s heartbeat names it, so it holds its place and takes no vehicle, and the team keeps its link through it.`, { timeout: 20_000 });
  await expect(card.getByTestId('station-climb')).toContainText('its last heartbeat reported the climb and the station hears it directly');
  await expect(card).toContainText('relay · holding its place');
  await expect(card.getByTestId('climb-why')).toHaveCount(2);
  await framesSettled(page);
  console.log(JSON.stringify({ picture: 'climb-relay.png', clock: clock(last.at), climbed }));
  writeFileSync(join(MEDIA, 'climb-relay.png'), encodePalettePng(decodePng(await page.screenshot())));
});

test('@media jammed-truth: step 3 of the tour in the Truth lens, Valley Watch (contested) seed 1 at T+05:39, with the tour’s card, at 1600 × 900', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?tour=3');
  await stepPlaying(page, 3);
  const step = STEPS[2];
  // Two seconds into the step's last caption, which shows Truth.
  const at = Math.round(step.captions[3].at * 10) + 20;
  await standAt(page, at);
  await expect(page.getByTestId('guide-caption')).toHaveText(step.captions[3].text);
  await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'truth');
  await expect(page.getByTestId('clock')).toHaveText(clock(at / 10));
  // What the alt text says: the measured region named on the map, and the drones labelled JAMMED, counted.
  const region = RUN_FIGURES[2].find((f) => f.read.at === 'region')!.shows;
  await expect.poll(() => labels(page, new RegExp(region.replace(/[()]/g, '\\$&'))), { timeout: 20_000 }).toHaveLength(1);
  const jammed = await labels(page, /JAMMED/);
  expect(jammed).toHaveLength(4);
  await framesSettled(page);
  console.log(JSON.stringify({ picture: 'jammed-truth.png', clock: clock(at / 10), jammed, deaf: await labels(page, /DEAF/), side: await page.getByTestId('guide').getAttribute('data-side') }));
  writeFileSync(join(MEDIA, 'jammed-truth.png'), encodePalettePng(decodePng(await page.screenshot())));
});

test('@media why-factors: a drone’s reasons with their factors open, step 2’s scene with no tour: Valley Watch seed 5 on the tick the old custodian is outbid, that drone selected and Show factors pressed, at 1600 × 900', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 900 });
  const step = STEPS[1];
  const hold = step.captions[1];
  const from = step.select?.kind === 'drone' ? step.select.id : -1;
  await page.goto(`/?scenario=${step.scenario}&seed=${step.seed}&at=${hold.at}`);
  await started(page);
  await standing(page, Math.round(hold.at * 10));
  await page.evaluate((id) => (window as unknown as Win).__skeinStore.getState().select({ kind: 'drone', id }), from);
  const card = page.getByTestId('panel');
  await expect(card).toHaveAttribute('data-selected', `drone:${from}`);
  // What the alt text says, as the tour's own figures give it: the summary and the reason under WHY.
  const shows = (at: string, n = 0) => RUN_FIGURES[1].filter((f) => f.caption === 1 && f.read.at === at)[n].shows;
  await expect(card.locator('.card-summary')).toHaveText(`${shows('summary')}.`, { timeout: 20_000 });
  await expect(card.getByTestId('reason')).toContainText(`${shows('reason', 1)}: ${shows('reason', 0)}`);
  await card.getByRole('button', { name: 'Show factors' }).click();
  await expect(card.getByRole('button', { name: 'Hide factors' })).toBeVisible();
  // The options the alt text quotes, with their scores and factors: its choice, and the one another drone claims.
  for (const words of ['hold T017 · claimed by D35 at 0.83', 'weight 1.0 × visibility 0.73 × travel 0.95 × (1 + 0.05)', 'Claimed by another drone', 'hold T009 · claimed by D32 at 0.93']) await expect(card).toContainText(words);
  await framesSettled(page);
  console.log(JSON.stringify({ picture: 'why-factors.png', clock: await page.getByTestId('clock').textContent(), custody: await strip(page).custody.textContent(), card: (await card.innerText()).split('\n') }));
  writeFileSync(join(MEDIA, 'why-factors.png'), encodePalettePng(decodePng(await page.screenshot())));
});
