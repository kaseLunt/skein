import { type Page, expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MARK, TRACK_HELD } from '../src/scene/marks';
import { KEY } from '../src/ui/labelKeys';
import { holdNotices } from './notices';
import { magnify } from './png';

/*
 * M1.5a's and M1.5b's screenshots (design §8), for the controller, the reviewers and M1.5d's design review (opt-in):
 *   CAPTURE=1 npx playwright test e2e/capture-m1-5.spec.ts
 * Written to web/captures/m1-5/<name>.png, which git ignores. Valley Watch, seed 1, paused.
 */

const OUT = fileURLToPath(new URL('../captures/m1-5/', import.meta.url));

interface Store {
  getState(): {
    session: object | null;
    curr: { tick: number; links: Float32Array } | null;
    seekTo: number | null;
    /** The display-only context ring, once loaded (design §4.4 TR6). */
    context: object | null;
    pause(): void;
    play(): void;
    setRate(ticksPerSecond: number): void;
    seek(tick: number): Promise<void>;
    select(s: { kind: 'drone'; id: number } | null): void;
    /** The drones the last jump named (F34, R13). */
    named: { drones: number[]; at: number } | null;
  };
}
type Win = {
  __skeinStore: Store;
  __skeinView: { mode: string; moving: boolean; mpp: number };
  __skeinRender: { frames: number };
  __skeinMarks: { count: number; kind: Uint8Array; a: Float64Array; visible: Uint8Array; state: Uint8Array; x: Float32Array; y: Float32Array };
  __skeinStage: { left: number; top: number; right: number; bottom: number };
  __skeinSceneStats: { trailSegments: number; footprintLoops: number; footprintClipped: number };
};

/**
 * The canvas still: two readings of the frames it has drawn, 600 ms apart (the labels' 500 ms read and a frame), agree. It
 * draws on demand (Task 8b), so it stops once the view, the labels and the furniture they read have settled. Polled, not
 * slept on (Task 3 review M4): a machine of any pace.
 */
async function still(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const r = (window as unknown as Win).__skeinRender;
          const before = r.frames;
          await new Promise((resolve) => setTimeout(resolve, 600));
          return r.frames === before;
        }),
      { timeout: 60_000 },
    )
    .toBe(true);
}

/** 3D, landed: the scale bar measures at the focus, the camera's switch has ended, and the canvas is still. */
async function in3d(page: Page): Promise<void> {
  await expect(page.getByTestId('scale-label')).toHaveText(/ at focus$/);
  await page.waitForFunction(() => {
    const v = (window as unknown as Win).__skeinView;
    return v.mode === '3d' && !v.moving;
  });
  await still(page);
}

/** Valley Watch, seed 1, at `width × height`, paused on `tick`, drawn. */
async function openAt(page: Page, width: number, height: number, tick: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().session !== null);
  await page.evaluate(async (t) => {
    const s = (window as unknown as Win).__skeinStore.getState();
    s.pause();
    await s.seek(t);
  }, tick);
  // Landed; then still, which outlasts the strip's 2 Hz figures too.
  await still(page);
}

async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: join(OUT, `${name}.png`) });
}

/** The first custodian at this frame, selected: the card opens (its own design is M1.5b's), explained, the canvas still. */
async function selectCustodian(page: Page): Promise<void> {
  const drone = await page.evaluate(() => {
    const s = (window as unknown as Win).__skeinStore.getState();
    const d = s.curr!.links[0];
    s.select({ kind: 'drone', id: d });
    return d;
  });
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', `drone:${drone}`);
  await expect(page.getByTestId('reason')).toBeVisible();
  await still(page);
}

test('@capture a-five-seconds-1600: the five-second scene, T+05:10, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  // "Which one is in trouble": none here, recorded as it is (OD26). Since custodians keep station with their vehicles (M2a,
  // OD17a), every operator track is held, so no attention mark shows; the figure is short only by the vehicle no track
  // stands for yet. The trouble scene moves to the contested world: Cut Off at its cut, with M2a's UI part.
  await expect(page.getByTestId('custody')).toHaveText('11/12 held');
  await expect(page.getByTestId('custody-breakdown')).toHaveText('1 untracked');
  // The Tracks list, open by default (M1.5b), says the same: every track in Held, none in Needs attention, and the vehicle
  // no track stands for in its note.
  const list = page.getByTestId('list-slot');
  await expect(list.locator('.list-group h3')).toHaveText(['Held 11']);
  await expect(list.locator('.list-note')).toHaveText('At least 1 declared vehicle has no track');
  await shot(page, 'a-five-seconds-1600');
});

for (const [name, height] of [['a-five-seconds-1366', 768], ['a-five-seconds-1366x630', 630]] as const) {
  test(`@capture ${name}: the laptop layout at 1366 × ${height}, a custodian's card in the list slot`, async ({ page }) => {
    test.setTimeout(120_000);
    await openAt(page, 1366, height, 3100);
    // The same honest state as at 1600 × 900 (OD26): every operator track held, the figure short by one untracked vehicle.
    await expect(page.getByTestId('custody')).toHaveText('11/12 held');
    await expect(page.getByTestId('custody-breakdown')).toHaveText('1 untracked');
    await selectCustodian(page);
    await shot(page, name);
  });
}

test('@capture b-drone-card-factors: the drone card at T+05:10, the first custodian, its WHY with Show factors opened, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await selectCustodian(page);
  await page.getByTestId('show-factors').click();
  await expect(page.getByTestId('alternatives').locator('.factors').first()).toBeVisible();
  // The card's 2 Hz figures and the click draw nothing on the canvas; still, so the shot is of a settled scene.
  await still(page);
  await shot(page, 'b-drone-card-factors');
});

test('@capture b-track-card: a held track selected from the Tracks list at T+05:10, its card beside the list, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  // The first row of Held: a click selects it and centers it (F35); the card opens beside the list (design §3.1).
  const row = page.getByTestId('list-slot').locator('.list-group', { hasText: 'Held' }).locator('button.list-row').first();
  const sel = await row.getAttribute('data-sel');
  await row.click();
  const panel = page.getByTestId('panel');
  await expect(panel).toHaveAttribute('data-selected', sel!);
  await expect(panel.getByTestId('summary')).toHaveText(/^Held by D\d+/);
  await expect(panel.locator('[data-fact]')).toHaveCount(8);
  // Moved off the row, so the shot shows the selected row, not a hovered one; then the fly and the labels settle.
  await page.mouse.move(800, 450);
  await still(page);
  await shot(page, 'b-track-card');
});

test('@capture b-jump: ] to a handoff at the far tier: paused, its track selected, both drones labeled and pulsing, the notice saying where, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  // Simulated to T+05:10 first, so the handoff is in the log (`?lookahead=0`); then the far tier, where only the jump's
  // naming labels a drone (H7).
  await openAt(page, 1600, 900, 3100);
  await holdNotices(page);
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__skeinView.mpp), { timeout: 20_000 }).toBeGreaterThan(16);
  // From the marked tick before seed 1's handoff of T004 from D7 to D38 at 1012 (the smoke test's premise), playing.
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().seek(969));
  await still(page);
  await page.evaluate(() => {
    (window as unknown as Win).__skeinStore.getState().play();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ']' }));
  });
  await expect(page.getByTestId('jump-notice')).toHaveText('Jumped to T+01:41 · D7 → D38 · T004', { timeout: 20_000 });
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'track:13.6', { timeout: 20_000 });
  for (const d of [38, 7]) await expect(page.locator(`.label:not([hidden])[data-key="${KEY.drone + d}"]`)).toBeVisible({ timeout: 20_000 });
  // At once, so the shot can hold the pulse's ring (600 ms): it may catch it at any point, or just after.
  await shot(page, 'b-jump');
});

test('@capture b-search: a station number typed in the Tracks list search, the list filtered to those that match, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  // `/` focuses the open list's search (design §5); the count says how many of the panel's tracks match. At T+05:10 the
  // numbers run T001 to T011, so `T0` (design §8) matches every one; `T01` shows the filter at work: T010 and T011 by their
  // names, and T001 by its number, 2525's `T1` form (M1.5c Task 13, ruling 8).
  await page.keyboard.press('/');
  await expect(page.getByTestId('list-search')).toBeFocused();
  await page.keyboard.type('T01');
  await expect(page.getByTestId('list-count')).toHaveText(/^[1-9]\d* of 11$/);
  expect(Number((await page.getByTestId('list-count').textContent())!.split(' ')[0])).toBeLessThan(11);
  for (const name of await page.getByTestId('list-slot').locator('button.list-row .name').allTextContents()) expect(name).toMatch(/^T(01|001$)/);
  await still(page);
  await shot(page, 'b-search');
});

test('@capture b-trails-4x: Valley Watch played at 4× from T+04:50 to T+05:10, paused and zoomed 2× about a held track: its last 60 s, fading, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 2900);
  // Played at 4× (40 ticks a second) to T+05:10, then landed on it exactly, so the shot is the same each run: the trail
  // layer a seek lands on is the one playing sent (the trails smoke test).
  await page.evaluate(async () => {
    const s = (window as unknown as Win).__skeinStore.getState();
    s.setRate(40);
    s.play();
    while (((window as unknown as Win).__skeinStore.getState().curr?.tick ?? 0) < 3100) await new Promise((resolve) => setTimeout(resolve, 20));
    s.pause();
    await s.seek(3100);
  });
  await still(page);
  // The held track nearest the visible stage's middle, its symbol on the map: the wheel zooms about the pointer.
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const at = await page.evaluate(
    ({ kind, held }) => {
      const w = window as unknown as Win;
      const [m, v] = [w.__skeinMarks, w.__skeinStage];
      const [cx, cy] = [(v.left + v.right) / 2, (v.top + v.bottom) / 2];
      let best: { x: number; y: number; d: number } | null = null;
      for (let i = 0; i < m.count; i++) {
        if (m.kind[i] !== kind || !m.visible[i] || (m.state[i] & held) === 0) continue;
        const d = Math.hypot(m.x[i] - cx, m.y[i] - cy);
        if (!best || d < best.d) best = { x: m.x[i], y: m.y[i], d };
      }
      return best;
    },
    { kind: MARK.track, held: TRACK_HELD },
  );
  expect(at, 'a held track on the map').not.toBeNull();
  await page.mouse.move(stage.x + at!.x, stage.y + at!.y);
  const mpp = async () => Number(await page.getByTestId('scale-bar').getAttribute('data-mpp'));
  const before = await mpp();
  // Small steps, each landed before the next, until the scale has halved.
  while ((await mpp()) > before / 2) {
    const was = await mpp();
    await page.mouse.wheel(0, -100);
    // Frame-bound: polled 20 s (H8; Task 8 review n-1).
    await expect.poll(mpp, { timeout: 20_000 }).toBeLessThan(was);
  }
  await page.mouse.move(stage.x + 8, stage.y + stage.height - 8);
  await still(page);
  expect(await page.evaluate(() => (window as unknown as Win).__skeinSceneStats.trailSegments)).toBeGreaterThan(0);
  await shot(page, 'b-trails-4x');
});

test('@capture b-footprint: the first custodian selected at T+05:10, zoomed 2× about it: its footprint outlined in the white over its faint fill, the ring fainter, no hue, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await selectCustodian(page);
  // Centered in the visible stage (the card's Center on, F35), the fly landed; then its symbol on the map, about which the
  // wheel zooms.
  await page.getByTestId('center-on').click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForFunction(() => !(window as unknown as Win).__skeinView.moving);
  await still(page);
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const at = await page.evaluate((kind) => {
    const w = window as unknown as Win;
    const [m, d] = [w.__skeinMarks, w.__skeinStore.getState().curr!.links[0]];
    for (let i = 0; i < m.count; i++) if (m.kind[i] === kind && m.a[i] === d && m.visible[i]) return { x: m.x[i], y: m.y[i] };
    return null;
  }, MARK.drone);
  expect(at, 'the custodian on the map').not.toBeNull();
  await page.mouse.move(stage.x + at!.x, stage.y + at!.y);
  const mpp = async () => Number(await page.getByTestId('scale-bar').getAttribute('data-mpp'));
  const before = await mpp();
  // Small steps, each landed before the next, until the scale has halved.
  while ((await mpp()) > before / 2) {
    const was = await mpp();
    await page.mouse.wheel(0, -100);
    // Frame-bound: polled 20 s (H8; Task 8 review n-1).
    await expect.poll(mpp, { timeout: 20_000 }).toBeLessThan(was);
  }
  await page.mouse.move(stage.x + 8, stage.y + stage.height - 8);
  await still(page);
  // Outlined, and nothing left out of the outline's buffer (L15: the release note records it at the captures).
  const stats = await page.evaluate(() => (window as unknown as Win).__skeinSceneStats);
  expect(stats.footprintLoops).toBeGreaterThan(0);
  expect(stats.footprintClipped).toBe(0);
  await shot(page, 'b-footprint');
});

test('@capture a-truth-3d: the Truth lens in 3D in the frame, its lens bar and frame round the visible stage', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await page.keyboard.press('2');
  await page.keyboard.press('p');
  await in3d(page);
  await shot(page, 'a-truth-3d');
});

test('@capture a-replay: behind the head, the time chip says so, the slider marks the head, the notice line says where a jump landed', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().seek(1800));
  await expect(page.getByTestId('time-chip')).toHaveText('REPLAY · head T+05:10');
  // A jump to the next event, still behind the head: its notice on the notice line under the slider (design §4.3), held
  // (`holdNotices`) past the screenshot. A seek from the store says nothing (pre-flight L4).
  await holdNotices(page);
  await page.keyboard.press(']');
  await expect(page.getByTestId('jump-notice')).toHaveText(/^Jumped to T\+\d\d:\d\d · /);
  // Landed, on a machine of any pace: no seek's status in the picture.
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().seekTo === null);
  await expect(page.getByTestId('time-chip')).toHaveText('REPLAY · head T+05:10');
  await expect(page.getByTestId('head-mark')).toHaveCount(1);
  await still(page);
  await shot(page, 'a-replay');
});

test('@capture a-cursor-2x: the cursor readout over the ground station, at twice its size', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  const stage = (await page.getByTestId('stage').boundingBox())!;
  /** The pointer onto the ground station's symbol: waited for, since the marks are published with the frames drawn. */
  const station = async () => {
    const found = await page.waitForFunction((kind) => {
      const m = (window as unknown as { __skeinMarks?: { count: number; kind: Uint8Array; x: Float32Array; y: Float32Array } }).__skeinMarks;
      for (let i = 0; i < (m?.count ?? 0); i++) if (m!.kind[i] === kind) return { x: m!.x[i], y: m!.y[i] };
      return null;
    }, MARK.station);
    const at = (await found.jsonValue())!;
    await page.mouse.move(stage.x + at.x, stage.y + at.y);
  };
  await station();
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -600);
  // Polled, not slept on (pre-flight H7): the scale bar and the readout follow a frame later.
  await expect.poll(async () => Number(await page.getByTestId('scale-bar').getAttribute('data-mpp'))).toBeLessThan(2);
  await station();
  const readout = page.getByTestId('cursor-readout');
  await expect(readout).toHaveText(/^11S QA \d{4} \d{4} · \d+ m$/);
  const box = (await readout.boundingBox())!;
  const png = await page.screenshot({ clip: { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 } });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'a-cursor-2x.png'), await magnify(page, png, 2));
});

test('@capture a-boundary-truth: the boundary against the truth grey and the contours, zoomed on its north-west corner', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await page.keyboard.press('2');
  const label = page.locator('.label:not([hidden])', { hasText: 'EXERCISE AREA' });
  await expect(label).toHaveCount(1);
  const box = (await label.boundingBox())!;
  const mpp = async () => Number(await page.getByTestId('scale-bar').getAttribute('data-mpp'));
  const before = await mpp();
  // Zoomed about the corner (the label stands just right of it), so the corner stays under the pointer.
  await page.mouse.move(box.x, box.y + box.height / 2);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -400);
  // Polled, not slept on (pre-flight H7): the scale bar follows the frame drawn at the new zoom.
  await expect.poll(mpp).toBeLessThan(before / 2);
  // Nothing damps the zoom, so it has landed; the labels re-read the figures and the chrome on their 500 ms tick, then the
  // canvas stops.
  await still(page);
  await expect(label).toHaveCount(1);
  await shot(page, 'a-boundary-truth');
});

test('@capture a-3d-context: 3D at the fit, the exercise area among the terrain round it', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().context !== null);
  await page.keyboard.press('p');
  await in3d(page);
  await shot(page, 'a-3d-context');
});
