import { type Page, expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRIORITY } from '../src/ui/labels';
import { laneBox, stripHeightPx } from '../src/ui/timelineMath';
import { labelKeys } from './frame';
import { holdNotices } from './notices';

/*
 * Screenshots of what M1d changes on screen, for the controller and reviewers (opt-in):
 *   CAPTURE=1 npx playwright test --grep @capture
 * Written to web/captures/m1d/<name>.png, which git ignores.
 */

const OUT = fileURLToPath(new URL('../captures/m1d/', import.meta.url));

interface Store {
  getState(): {
    session: object | null;
    pause(): void;
    seek(tick: number): Promise<void>;
    select(selection: { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number } | null): void;
    play(): void;
    setRate(ticksPerSecond: number): void;
    drawing: boolean;
  };
}
type Win = { __skeinStore: Store };

/** Valley Watch, seed 1, at 1600 × 900, paused on `tick`, rendered (as `capture.spec.ts` opens it). */
async function openAt(page: Page, tick: number): Promise<void> {
  await page.setViewportSize({ width: 1600, height: 900 });
  // No look-ahead: these scenes do not need it, and a seek past the horizon must settle to be seen.
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().session !== null);
  await page.evaluate(async (t) => {
    const s = (window as unknown as Win).__skeinStore.getState();
    s.pause();
    await s.seek(t);
  }, tick);
  await page.waitForTimeout(800);
}

async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: join(OUT, `${name}.png`) });
}

type Clip = { x: number; y: number; width: number; height: number };

/**
 * The box `selector`'s element draws, as a screenshot's clip: a crop of the timeline follows the element's box wherever the
 * layout puts it, under the banners or not, never fixed figures (Task 12a's finding, as `capture.spec.ts` clips).
 */
async function clipOf(page: Page, selector: string): Promise<Clip> {
  const box = await page.locator(selector).boundingBox();
  expect(box, `${selector} on the page`).not.toBeNull();
  return box!;
}

/** The smallest clip holding both. */
function union(a: Clip, b: Clip): Clip {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

test('@capture a seek back lands on its tick; the header and the timeline agree', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 3100);
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().seek(1777));
  await page.waitForTimeout(800);
  await shot(page, 'seek-landed');
});

test('@capture a seek past the simulated horizon says where it is while it settles', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 3100);
  // From 05:10 to 15:00, beyond what has been simulated: not awaited, so the shot is mid-settle.
  await page.evaluate(() => void (window as unknown as Win).__skeinStore.getState().seek(9000));
  await page.getByTestId('settle-status').waitFor();
  await page.waitForTimeout(600);
  await shot(page, 'seek-settling');
});

test('@capture the probe running, and its result ready to copy', async ({ page }) => {
  // About 21 s here, most of it the probe's bounded waits (see `probe.spec.ts`); captures run locally.
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?scenario=/test-ridges.json&seed=1&probe=light&coverWait=30');
  await expect(page.getByTestId('probe-status')).toBeVisible({ timeout: 90_000 });
  await shot(page, 'probe-running');
  await expect(page.getByTestId('probe-result')).toBeVisible({ timeout: 150_000 });
  await shot(page, 'probe-result');
});

test('@capture first impressions: a label clicked, a jump said, the marks explained, the rate after a seek', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 3100);
  // A seek starts the message rate afresh: paused, it says what it waits for (C7).
  await expect(page.getByTestId('message-rate')).toHaveText('— msg/s·drone');
  await shot(page, 'rate-after-seek');
  // A held track's label: below alert priority, it never covers a symbol, so a click on it is the label's. Found by its
  // key's span and its priority (`labelKeys`), never by a key prefix, which other kinds' keys can share (Task 4 review m-4).
  await expect.poll(async () => (await labelKeys(page, 'track', PRIORITY.held)).length).toBeGreaterThan(0);
  const label = page.locator(`.label:not([hidden])[data-key="${(await labelKeys(page, 'track', PRIORITY.held))[0]}"]`);
  const box = (await label.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', /^track:/);
  await page.waitForTimeout(600);
  await shot(page, 'label-click');
  // The notice clears itself after 4 s, which the two screenshots can outlast on a slow machine: held
  // (`holdNotices`) until they are taken, then let go before the keys list.
  const release = await holdNotices(page);
  await page.keyboard.press('[');
  // In the timeline's own line, under the slider beside the event buttons, clear of the stage.
  await expect(page.getByTestId('jump-notice')).toHaveText(/^Jumped to T\+\d\d:\d\d · /);
  await page.waitForTimeout(400);
  await shot(page, 'jump-notice');
  // The timeline band's own box: the fixed `y 800, height 100` took the bottom banner and 8 px of the stage with it.
  await page.screenshot({ path: join(OUT, 'jump-notice-timeline.png'), clip: union(await clipOf(page, '.timeline'), await clipOf(page, '[data-testid="jump-notice"]')) });
  await release();
  await page.keyboard.press('?');
  await expect(page.getByTestId('marks-legend')).toBeVisible();
  await shot(page, 'keys-legend');
});

/** Select drone `id` and wait for its panel to answer. */
async function selectDrone(page: Page, id: number): Promise<void> {
  await page.evaluate((d) => (window as unknown as Win).__skeinStore.getState().select({ kind: 'drone', id: d }), id);
  await expect(page.getByTestId('activity')).toBeVisible();
  await page.waitForTimeout(600);
}

test('@capture close-out: a custodian hovering at its observation point says so (#9)', async ({ page }) => {
  test.setTimeout(120_000);
  // 03:48: D18 holds T1.19 from its observation point while the vehicle drives on. Since custodians
  // keep station with their vehicles (M2a, OD17a), M1's D37 flies after its track here; D18 hovers
  // at every 10th tick from 03:40 to 04:00 (the drone query, read in Node's WASM).
  await openAt(page, 2280);
  await selectDrone(page, 18);
  await expect(page.getByTestId('speed')).toHaveText('0 m/s · hovering at its observation point');
  await shot(page, 'close-out-speed');
});

test('@capture close-out: P1 is the highest priority, and the WHY arithmetic names the weight (#11)', async ({ page }) => {
  test.setTimeout(120_000);
  // 03:48, D37's WHY: its options' weights.
  await openAt(page, 2280);
  await selectDrone(page, 37);
  await shot(page, 'close-out-priority-why');
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().select(null));
  // Drawing by the tile's east edge, near the stage's right: the popover, kept inside the stage,
  // offers P1 (high) and P2 (normal).
  const stage = (await page.getByTestId('stage').boundingBox())!;
  await page.keyboard.press('w');
  for (const [x, y] of [
    [870, 200],
    [990, 190],
    [1005, 290],
  ]) {
    await page.mouse.click(x, y);
  }
  await page.keyboard.press('Enter');
  await page.getByLabel('Name').fill('Ridge watch');
  await page.waitForTimeout(300);
  const form = (await page.getByRole('form', { name: 'Place the watch area' }).boundingBox())!;
  console.log(`popover ${form.width.toFixed(0)} × ${form.height.toFixed(0)} px; its right edge ${(stage.x + stage.width - form.x - form.width).toFixed(0)} px inside the stage`);
  await shot(page, 'close-out-priority-form');
});

test('@capture close-out: a drawing under way when the run ends stops and says why, in words (#10)', async ({ page }) => {
  // About 20 s here: it seeks Valley Watch to a second before the end with no look-ahead.
  test.setTimeout(180_000);
  await openAt(page, 11990);
  // Held (`holdNotices`): the notice clears itself after 4 s, which the steps to the screenshot can outlast on a slow machine.
  await holdNotices(page);
  await page.keyboard.press('w');
  await page.mouse.click(700, 300);
  await page.mouse.click(800, 300);
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().play());
  await expect(page.getByTestId('toast')).toHaveText('Watch area refused: the run has ended, so nothing more can be applied');
  expect(await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().drawing)).toBe(false);
  await expect(page.getByRole('button', { name: 'Watch area' })).toBeDisabled();
  await shot(page, 'close-out-run-ended');
});

test('@capture close-out: the WHY list puts the choice first and sets apart what another drone holds (#3)', async ({ page }) => {
  test.setTimeout(120_000);
  // 03:48: D37 chose T1.13; its option on T39.0's second slot, which another drone holds, is set
  // apart (under keep-station, M2a; M1's scene was T15.0 and T30.4).
  await openAt(page, 2280);
  await selectDrone(page, 37);
  await expect(page.getByTestId('alternatives').locator('li').first()).toHaveClass(/chosen/);
  await expect(page.getByTestId('held-options')).toBeVisible();
  await page.screenshot({ path: join(OUT, 'close-out-why-d37.png'), clip: (await page.getByTestId('panel').boundingBox())! });
  // 10:54: D31's two search options in Junction watch, told apart by where and how stale.
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().seek(6540));
  await selectDrone(page, 31);
  await page.waitForTimeout(600);
  console.log(await page.getByTestId('alternatives').innerText());
  await page.screenshot({ path: join(OUT, 'close-out-why-d31.png'), clip: (await page.getByTestId('panel').boundingBox())! });
});

test('@capture close-out: the NIS shows its 95 % bound, shaded under the trace (#12)', async ({ page }) => {
  test.setTimeout(120_000);
  // 03:48, D37 holding T1.13: played on at 1× for 8 s, so the trace since the selection fills in. It
  // holds T1.13 to 04:10 at least (under keep-station, M2a; M1's D37 held T15.0 and handed over at 04:04).
  await openAt(page, 2280);
  await selectDrone(page, 37);
  await page.evaluate(() => {
    const s = (window as unknown as Win).__skeinStore.getState();
    s.setRate(10);
    s.play();
  });
  await page.waitForTimeout(8000);
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().pause());
  await page.waitForTimeout(600);
  console.log(`D37 ${await page.getByTestId('nis').innerText()} · ${await page.getByTestId('nis').getAttribute('title')}`);
  await page.screenshot({ path: join(OUT, 'close-out-nis-drone.png'), clip: (await page.getByTestId('panel').boundingBox())! });
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().select({ kind: 'track', origin: 1, seq: 13 }));
  // The track card's Filter fact (M1.5b Task 7): the 95 % bound in its words and in its tooltip.
  await expect(page.getByTestId('track-nis')).toContainText('95 % bound 5.99');
  await expect(page.getByTestId('track-nis')).toHaveAttribute('title', /95 % bound of 5\.99/);
  await page.screenshot({ path: join(OUT, 'close-out-nis-track.png'), clip: (await page.getByTestId('panel').boundingBox())! });
});

test('@capture close-out: View as says what its lighter ground means (#5)', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 2280);
  await selectDrone(page, 37);
  await page.keyboard.press('3');
  await expect(page.getByTestId('coverage-legend')).toBeVisible();
  await page.waitForTimeout(1200);
  await shot(page, 'close-out-view-legend');
});

test('@capture close-out: the jump notice and the hover tip take turns in their line (rule 4)', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1800);
  // Held (`holdNotices`): the notice clears itself after 4 s, which the screenshot and the walk to a
  // mark can outlast on a slow machine; the tip then hides it, as it does any notice.
  await holdNotices(page);
  await page.keyboard.press('[');
  await expect(page.getByTestId('jump-notice')).toHaveText(/^Jumped to /);
  // The timeline band's own box, holding the notice's line (Task 12a's finding: the fixed `y 800, height 100` took the
  // bottom banner and 8 px of the stage with it).
  const line = union(await clipOf(page, '.timeline'), await clipOf(page, '[data-testid="jump-notice"]'));
  await page.screenshot({ path: join(OUT, 'close-out-jump-notice.png'), clip: line });
  // Along the strip under the notice's words until a mark's tip shows: in the Tracks lane, where confirmations draw (M1.5c
  // Task 10's lanes; the strip's middle is now the Custody lane, which holds only handoffs).
  const strip = (await page.getByTestId('event-strip').boundingBox())!;
  const lanes = Number(await page.getByTestId('event-strip').getAttribute('data-lanes'));
  const lane = laneBox('detection', lanes, stripHeightPx(lanes));
  for (let x = strip.x + 8; x < strip.x + 300; x += 2) {
    await page.mouse.move(x, strip.y + lane.top + lane.height / 2);
    if (await page.getByRole('tooltip').isVisible()) break;
  }
  await expect(page.getByRole('tooltip')).toBeVisible();
  // The tip within the band, or past it: the clip holds both, as `capture.spec.ts`' timeline tip does.
  await page.screenshot({ path: join(OUT, 'close-out-jump-notice-tip.png'), clip: union(await clipOf(page, '.timeline'), await clipOf(page, '.strip-tip')) });
});

test('@capture close-out: Truth with a drone selected, the context dimmed and every name legible over the lines (D3b)', async ({ page }) => {
  test.setTimeout(120_000);
  // 05:10, the Truth lens, the first custodian selected: its tracks at full strength, the rest dimmed,
  // the truth ghosts' names undimmed.
  await openAt(page, 3100);
  await page.keyboard.press('2');
  await page.evaluate(() => {
    const s = (window as unknown as { __skeinStore: { getState(): { curr: { links: Float32Array } | null; select(x: { kind: 'drone'; id: number }): void } } }).__skeinStore.getState();
    const drone = s.curr?.links[0];
    if (drone !== undefined) s.select({ kind: 'drone', id: drone });
  });
  await expect(page.getByTestId('activity')).toBeVisible();
  await page.waitForTimeout(1200);
  await shot(page, 'close-out-truth-selected');
});
