import { type Page, expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIT_INSET } from '../src/scene/cameraMath';
import { MARK, TRACK_HELD, TRACK_HIGH, TRACK_MARK } from '../src/scene/marks';
import { COLORS } from '../src/scene/palette';
import { trackCell } from '../src/scene/symbolGeometry';
import { LINK, LINK_STRIDE } from '../src/transport/frame';
import { CHEVRON_PX } from '../src/ui/furniture';
import { KEY, KEY_SPAN, TRACK_ORIGIN } from '../src/ui/labelKeys';
import { FIGURE_MS } from '../src/ui/rates';
import { LANES, LANE_OF, THUMB_PX, laneBox, stripHeightPx, stripX } from '../src/ui/timelineMath';
import { holdNotices } from './notices';
import { decodePng, magnify } from './png';

/*
 * M1.5a's, M1.5b's and M1.5c's screenshots (design §8), for the controller, the reviewers and M1.5d's design review
 * (opt-in):
 *   CAPTURE=1 npx playwright test e2e/capture-m1-5.spec.ts --workers=1
 * Written to web/captures/m1-5/<name>.png, which git ignores. Valley Watch, seed 1, paused, unless a capture names another
 * world; every one at a fixed session start (`EPOCH`), so its DTG reads the same in every run.
 */

const OUT = fileURLToPath(new URL('../captures/m1-5/', import.meta.url));

interface Store {
  getState(): {
    session: object | null;
    curr: { tick: number; links: Float32Array } | null;
    /** The log so far: here only a track going stale is read (`TrackStale`). */
    events: { tick: number; kind: { TrackStale?: { track: { origin: number; seq: number }; number: number } } }[];
    seekTo: number | null;
    /** The display-only context ring, once loaded (design §4.4 TR6). */
    context: object | null;
    pause(): void;
    play(): void;
    setRate(ticksPerSecond: number): void;
    seek(tick: number): Promise<void>;
    select(s: { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number } | null): void;
    /** The drones the last jump named (F34, R13). */
    named: { drones: number[]; at: number } | null;
    landed: number | null;
    pending: unknown[];
    listPanel: string | null;
    /** The panel in the list slot: Tracks, Drones or Areas (M1.5b), or the others the rail opens there. */
    setListPanel(panel: string | null): void;
    setLens(lens: 'picture' | 'truth' | 'view'): void;
    sendInput(input: unknown): Promise<void>;
    /** The basemap asked for (design §4.4 F14): Imagery loads the drape on the first switch. */
    setBasemap(b: 'relief' | 'imagery'): void;
    /** The drape, once loaded; null before and on a terrain with none. */
    imagery: object | null;
    layers: Record<string, boolean>;
    toggleLayer(id: string): void;
  };
}
type Win = {
  __skeinStore: Store;
  __skeinView: { mode: string; moving: boolean; mpp: number };
  __skeinRender: { frames: number };
  __skeinMarks: { count: number; kind: Uint8Array; a: Float64Array; b: Float64Array; visible: Uint8Array; state: Uint8Array; cell: Uint8Array; x: Float32Array; y: Float32Array };
  __skeinStage: { left: number; top: number; right: number; bottom: number };
  __skeinSceneStats: { trailSegments: number; drSegments: number; footprintLoops: number; footprintClipped: number; imageryOn: number; gridSegments: number };
};

/**
 * The canvas still: two readings of the frames it has drawn, `FIGURE_MS` and 100 ms apart (the labels' 1 s text read, the
 * frames they owe within it, and a frame), agree. It draws on demand (Task 8b), so it stops once the view, the labels and
 * the furniture they read have settled. Polled, not slept on (Task 3 review M4): a machine of any pace.
 */
async function still(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(async (ms) => {
          const r = (window as unknown as Win).__skeinRender;
          const before = r.frames;
          await new Promise((resolve) => setTimeout(resolve, ms));
          return r.frames === before;
        }, FIGURE_MS + 100),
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

/**
 * The session's UTC start every capture passes (M1.5c Task 5's `?epoch=`), so the strip's Zulu DTG is the same in every
 * run: `301405Z SEP 26` at T+05:10.
 */
const EPOCH = '2026-09-30T13:59:50Z';

/** Valley Watch, seed 1 (or the world and seed `query` names), at `width × height`, paused on `tick`, drawn. */
async function openAt(page: Page, width: number, height: number, tick: number, query = 'seed=1'): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto(`/?${query}&lookahead=0&epoch=${EPOCH}`);
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().session !== null);
  await page.evaluate(async (t) => {
    const s = (window as unknown as Win).__skeinStore.getState();
    s.pause();
    await s.seek(t);
  }, tick);
  // Landed; then still, which outlasts the labels' 1 s read and the strip's figures, read at the same rate.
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
  // The card's figures and the click draw nothing on the canvas; still, so the shot is of a settled scene.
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
  await expect(panel.getByTestId('summary')).toHaveText(/^Held (since T\+\d\d:\d\d, now )?by D\d+/);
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
  // From the marked tick before seed 1's handoff of T004 from D7 to D38 at 1013 (the smoke test's premise), playing. Both a
  // tick later since M2a Task 15 (969 and 1012 before): each take is logged when the taker's heartbeat reaches the station.
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().seek(970));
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

/**
 * The first custodian selected, centered in the visible stage (the card's Center on, F35), then zoomed 2× about it: its
 * footprint outlined, nothing left out of the outline's buffer (L15: the release note records it at the captures), still.
 */
async function footprintClose(page: Page): Promise<void> {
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
}

test('@capture b-footprint: the first custodian selected at T+05:10, zoomed 2× about it: its footprint outlined in the white over its faint fill, the ring fainter, no hue, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await footprintClose(page);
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
  await expect(readout).toHaveText(/^11S QA \d{4} \d{4} · \d+ m MSL$/);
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
  // Nothing damps the zoom, so it has landed; the labels re-read the chrome within QUERY_MS and the figures on their 1 s
  // tick, then the canvas stops.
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

// M1.5c's captures (design §8; the M1.5c plan's Task 16): the Alerts panel, the lost square, the Orders panel, Layers in
// Truth, the handover badge, Truth's untracked vehicle and the lanes. Each at 1600 × 900 and the fixed session start, still
// before its shot.

/** Where the visible mark of `kind` whose first figure is `a` (a drone's id, a lost track's number) draws, stage px. */
async function markOn(page: Page, kind: number, a: number): Promise<{ x: number; y: number }> {
  const found = await page.waitForFunction(
    ({ kind, a }) => {
      const m = (window as unknown as Win).__skeinMarks;
      for (let i = 0; i < (m?.count ?? 0); i++) if (m.kind[i] === kind && m.a[i] === a && m.visible[i]) return { x: m.x[i], y: m.y[i] };
      return null;
    },
    { kind, a },
    { timeout: 20_000 },
  );
  return (await found.jsonValue())!;
}

/** The map zoomed `factor`× about a point of the stage (the wheel zooms about the pointer), in small steps, then still. */
async function zoomAbout(page: Page, at: { x: number; y: number }, factor: number): Promise<void> {
  const stage = (await page.getByTestId('stage').boundingBox())!;
  await page.mouse.move(stage.x + at.x, stage.y + at.y);
  const mpp = async () => Number(await page.getByTestId('scale-bar').getAttribute('data-mpp'));
  const before = await mpp();
  while ((await mpp()) > before / factor) {
    const was = await mpp();
    await page.mouse.wheel(0, -100);
    // Frame-bound: polled 20 s (H8; Task 8 review n-1).
    await expect.poll(mpp, { timeout: 20_000 }).toBeLessThan(was);
  }
  await page.mouse.move(stage.x + 8, stage.y + stage.height - 8);
  await still(page);
}

/**
 * The Alerts panel's scene: Test Ridges seed 16, 30 s after its first loss (T004, dropped at 2,604). Seed 1's first loss
 * plus 30 s, the plan's scene, holds no cleared row since staleness took custody's on-delay (M1.5c Task 14's fix round), and
 * no seed of Valley Watch or Cut Off holds an active loss, another active entry and a cleared one at once (the close-out's
 * scan of seeds 1 to 20). The patrol world's unheld entries are its known limit, a flood ISA-18.2 would flag.
 */
const ALERTS_SCENE = { query: 'scenario=/test-ridges.json&seed=16', tick: 2904, lost: 4 };

test('@capture c-alerts: the Alerts panel 30 s after a loss: the loss active, the bell red, an unheld entry acknowledged, a staleness cleared, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, ALERTS_SCENE.tick, ALERTS_SCENE.query);
  await page.keyboard.press('n');
  const row = (key: string) => page.getByTestId('alerts-panel').locator(`[data-testid="alert-row"][data-key="${key}"]`);
  await expect(row(`lost:${ALERTS_SCENE.lost}:2604`)).toHaveAttribute('data-state', 'active', { timeout: 20_000 });
  await expect(page.getByTestId('bell')).toHaveClass(/\balert\b/);
  // Acknowledged with the row's own control, the newest unheld entry: its icon goes hollow, its words muted.
  await row('custody:5:2795').locator('[data-role="ack"]').click();
  await expect(row('custody:5:2795')).toHaveAttribute('data-state', 'acknowledged');
  await expect(row('stale:1:2458')).toHaveAttribute('data-state', 'cleared');
  // The pointer off the panel, so no row shows hovered.
  await page.mouse.move(800, 450);
  await still(page);
  await shot(page, 'c-alerts');
});

/**
 * The Alerts panel in a custody world (Q13), beside `c-alerts`' patrol world: Cut Off seed 3 at tick 2200 (T+03:40), T005
 * unheld since 1968, its entry open since its on-delay ran out at 2068 and active until T005 is held again at 2414. Of Cut
 * Off seeds 1 to 6 (M1.5d Task 12c's scan of the log to each run's end) seeds 2, 3 and 4 open custody entries, each a
 * track unheld; this one stays active longest, 35 s, where seed 2's two stay under 2 s each and seed 4's 5 s. Under the
 * station's custody links (M2a Task 5) T005's spell starts at 1968, not the drones' own 1966, so its key is
 * `custody:5:1968` (`alerts.test.ts` pins the same entry); 2200 stays well inside it, and the station's links leave no other
 * spell of 15 s or more in Cut Off seeds 1 to 6 (M2a Task 14's scan, `docs/perf/m2a-ui/measurements.md`).
 */
const CUSTODY_ALERTS_SCENE = { query: 'scenario=/cut-off.json&seed=3', tick: 2200, key: 'custody:5:1968', track: 'T005' };

test('@capture c-alerts-custody: the Alerts panel in a custody world, Cut Off seed 3 at tick 2200 (T+03:40): T005 unheld, its entry active and counted, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, CUSTODY_ALERTS_SCENE.tick, CUSTODY_ALERTS_SCENE.query);
  await page.keyboard.press('n');
  const panel = page.getByTestId('alerts-panel');
  const row = panel.locator(`[data-testid="alert-row"][data-key="${CUSTODY_ALERTS_SCENE.key}"]`);
  // The custody entry, active (holding, unacknowledged) at the attention level, under Active, and counted by the head.
  await expect(row).toHaveAttribute('data-state', 'active', { timeout: 20_000 });
  await expect(row).toHaveAttribute('data-level', 'attention');
  await expect(panel.locator('[role="group"][aria-labelledby="alerts-active"]').locator(`[data-key="${CUSTODY_ALERTS_SCENE.key}"]`)).toHaveCount(1);
  await expect(row).toContainText(CUSTODY_ALERTS_SCENE.track);
  await expect(panel.getByTestId('alerts-count')).not.toHaveText('0');
  await page.mouse.move(800, 450);
  await still(page);
  await shot(page, 'c-alerts-custody');
});

test('@capture c-lost-track: the same tick, zoomed 2× about the lost square and its label, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, ALERTS_SCENE.tick, ALERTS_SCENE.query);
  await zoomAbout(page, await markOn(page, MARK.lost, ALERTS_SCENE.lost), 2);
  await expect(page.locator('.label:not([hidden])').filter({ hasText: 'LOST · LAST MEASURED' })).toHaveText('T004LOST · LAST MEASURED T+03:50');
  await shot(page, 'c-lost-track');
});

/**
 * A watch area and a high priority sent paused at the tick shown, then played until neither pends, then paused: `c-orders`'
 * two orders, and the marks `c-lanes` shows in its Orders lane.
 */
async function sendOrders(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const s = (window as unknown as Win).__skeinStore.getState();
    const l = s.curr!.links;
    const ring = [
      { e: 4700, n: 5300 },
      { e: 5500, n: 5300 },
      { e: 5500, n: 6000 },
      { e: 4700, n: 6000 },
    ];
    await s.sendInput({ AddWatchArea: { name: 'Station watch', priority: 2, polygon: ring } });
    await s.sendInput({ SetTrackPriority: { track: { origin: l[1], seq: l[2] }, high: true } });
    s.play();
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__skeinStore.getState().pending.length), { timeout: 20_000 }).toBe(0);
}

test('@capture c-orders: Valley Watch at T+05:10, a watch area and a high priority each at the station, the Orders panel open, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  // Sent paused at T+05:10, then played until neither pends; landed again at T+05:10, a few ticks on, both applied.
  await sendOrders(page);
  await page.evaluate(async () => {
    const s = (window as unknown as Win).__skeinStore.getState();
    s.pause();
    await s.seek(3105);
  });
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().landed === 3105, undefined, { timeout: 20_000 });
  await page.keyboard.press('o');
  const cards = page.getByTestId('orders-panel').getByTestId('order-card');
  await expect(cards.getByTestId('order-chip')).toHaveText(['AT STATION', 'AT STATION'], { timeout: 20_000 });
  await expect(cards.first().locator('.order-title')).toHaveText(/^High priority · T\d{3}$/);
  await expect(cards.nth(1).locator('.order-title')).toHaveText('Watch area · Station watch · P1');
  await page.mouse.move(800, 450);
  await still(page);
  await shot(page, 'c-orders');
});

test("@capture c-layers: Valley Watch at T+05:10 in Truth, the Layers panel open at its head: the Basemap group, then the Picture group's first three rows, the drone, handing over and the group badge (its Truth group and the glossary below the fold, in `c-layers-truth`), at 1600 × 900", async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await page.keyboard.press('2');
  await page.keyboard.press('l');
  await expect(page.getByTestId('layers-panel')).toHaveAttribute('data-lens', 'truth');
  await still(page);
  await shot(page, 'c-layers');
});

test('@capture c-layers-truth: Valley Watch at T+05:10 in Truth, the Layers panel scrolled to its Truth group: the vehicles held and not in the picture, the error lines, the drone ghost and the Comms layer, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await page.keyboard.press('2');
  await page.keyboard.press('l');
  const layers = page.getByTestId('layers-panel');
  await expect(layers).toHaveAttribute('data-lens', 'truth');
  // `c-layers` opens on the Basemap group, and the Truth group stands below the panel's fold (Q14): scrolled to it.
  const truth = layers.locator('[data-group="truth"]');
  const inSight = () =>
    truth.evaluate((group) => {
      const body = group.closest('.list-body')!.getBoundingClientRect();
      return [...group.querySelectorAll('h3, .layer-row, .layer-foot')].map((el) => {
        const r = el.getBoundingClientRect();
        return r.top >= body.top - 0.5 && r.bottom <= body.bottom + 0.5;
      });
    });
  expect(await inSight(), 'below the fold as the panel opens').toContain(false);
  await truth.evaluate((group) => group.scrollIntoView({ block: 'start' }));
  // Its head, its five rows (M2a's drone ghost, Task 10, and Comms, Task 11, after the first three) and its foot all in the
  // panel's body.
  await expect(truth.locator('.layer-row')).toHaveCount(5);
  expect(await inSight()).toEqual([true, true, true, true, true, true, true]);
  await page.mouse.move(800, 450);
  await still(page);
  await shot(page, 'c-layers-truth');
});

test('@capture c-handover-4x: Valley Watch seed 3 at tick 3884, zoomed 4× about D11 handing T010 over (the NW badge), at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  // The handover-only state, rare under keep-station: by the drones' own duties seed 3 held it at 3879 and 3883–3884 (M1.5b's
  // honest limit); by the station's custody links (M2a Task 5) at 3883–3885, so the scene takes the middle tick (M2a Task 14's
  // scan, `docs/perf/m2a-ui/measurements.md`: Valley Watch seeds 1 to 6 hold it on 9 ticks in all).
  await openAt(page, 1600, 900, 3884, 'seed=3');
  await expect(page.getByTestId('list-slot').locator('.list-row', { hasText: 'T010' })).toContainText('handing over · D11');
  await zoomAbout(page, await markOn(page, MARK.drone, 11), 4);
  await shot(page, 'c-handover-4x');
});

test('@capture c-truth-ghosts: Valley Watch at T+05:10 in Truth, the untracked vehicle labeled NOT IN PICTURE, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await page.keyboard.press('2');
  await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'truth');
  await expect(page.locator('.label:not([hidden])').filter({ hasText: 'NOT IN PICTURE' }).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('untracked-count')).toHaveCount(1);
  await still(page);
  await shot(page, 'c-truth-ghosts');
});

test('@capture c-lanes: Valley Watch at T+10:00, a watch area and a high priority sent at T+05:10, the timeline magnified 2×: a mark in each of the Tracks, Custody and Orders lanes', async ({ page }) => {
  test.setTimeout(120_000);
  // The orders first, as `c-orders` sends them (Q15), at T+05:10: their marks stand about halfway to the thumb and the head
  // at T+10:00, under neither; then on to T+10:00.
  await openAt(page, 1600, 900, 3100);
  await sendOrders(page);
  await page.evaluate(async () => {
    const s = (window as unknown as Win).__skeinStore.getState();
    s.pause();
    await s.seek(6000);
  });
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().landed === 6000, undefined, { timeout: 20_000 });
  await still(page);
  const strip = page.getByTestId('event-strip');
  await expect(strip).toHaveAttribute('data-lanes', '3');
  // A mark in each lane, read off the screen: its ink in the lane's band of the strip, and a column of it clear of the
  // thumb's (`THUMB_PX` either side of T+10:00).
  const at = (await strip.boundingBox())!;
  const img = decodePng(await page.screenshot({ clip: at }));
  const width = Math.round(at.width);
  const thumbX = stripX(6000, 12_000, width, THUMB_PX);
  const marked = Object.fromEntries(
    ([['detection', COLORS.trackFresh], ['handoff', COLORS.friendly], ['input', COLORS.intent]] as const).map(([mark, ink]) => {
      const band = laneBox(mark, 3, stripHeightPx(3));
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(ink.slice(i, i + 2), 16));
      const columns = new Set<number>();
      for (let y = Math.ceil(band.top); y < Math.floor(band.top + band.height); y++) {
        for (let x = 0; x < img.width; x++) {
          const o = (y * img.width + x) * 4;
          if (Math.abs(img.data[o] - r) <= 2 && Math.abs(img.data[o + 1] - g) <= 2 && Math.abs(img.data[o + 2] - b) <= 2 && Math.abs(x - thumbX) > THUMB_PX) columns.add(x);
        }
      }
      return [LANE_OF[mark], columns.size];
    }),
  );
  expect(Object.keys(marked)).toEqual([...LANES]);
  for (const lane of LANES) expect(marked[lane], `a visible mark in the ${lane} lane`).toBeGreaterThan(0);
  const box = (await page.locator('.timeline').boundingBox())!;
  const png = await page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: box.height } });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'c-lanes.png'), await magnify(page, png, 2));
});

// M1.5d's captures (design §8): the Imagery basemap at both desktop sizes and with a track selected close in, and the MGRS
// grid. Valley Watch seed 1 at T+05:10, the fixed session start, still before each shot.

/** Imagery asked for, as `B` asks (design §4.4 F14), and the drape loaded and drawn. */
async function imagery(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().setBasemap('imagery'));
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__skeinStore.getState().imagery !== null), { timeout: 20_000 }).toBe(true);
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__skeinSceneStats.imageryOn), { timeout: 20_000 }).toBe(1);
}

for (const [name, width, height] of [['d-imagery-1600', 1600, 900], ['d-imagery-1366', 1366, 768]] as const) {
  test(`@capture ${name}: Valley Watch at T+05:10 over the gray NAIP drape, every symbol over it, at ${width} × ${height}`, async ({ page }) => {
    test.setTimeout(120_000);
    await openAt(page, width, height, 3100);
    await imagery(page);
    await still(page);
    await shot(page, name);
  });
}

test('@capture d-imagery-selected: Imagery at T+05:10, zoomed 3× about the first held track, selected: its card, its trail, the rest dimmed, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await imagery(page);
  // The first custody link's track: held, by its link.
  const track = await page.evaluate((link) => {
    const l = (window as unknown as Win).__skeinStore.getState().curr!.links;
    return { origin: l[link.origin], seq: l[link.seq] };
  }, LINK);
  await page.evaluate((t) => (window as unknown as Win).__skeinStore.getState().select({ kind: 'track', ...t }), track);
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', `track:${track.origin}.${track.seq}`);
  await expect(page.getByTestId('panel').getByTestId('summary')).toHaveText(/^Held (since T\+\d\d:\d\d, now )?by D\d+/);
  const at = await page.waitForFunction(
    ({ kind, t }) => {
      const m = (window as unknown as Win).__skeinMarks;
      for (let i = 0; i < m.count; i++) if (m.kind[i] === kind && m.a[i] === t.origin && m.b[i] === t.seq && m.visible[i]) return { x: m.x[i], y: m.y[i] };
      return null;
    },
    { kind: MARK.track, t: track },
    { timeout: 20_000 },
  );
  await zoomAbout(page, (await at.jsonValue())!, 3);
  // Its trail drawn (focus and context: the selection's own).
  expect(await page.evaluate(() => (window as unknown as Win).__skeinSceneStats.trailSegments)).toBeGreaterThan(0);
  await shot(page, 'd-imagery-selected');
});

/** The MGRS grid on, zoomed 2× about the visible stage centre: its kilometer lines drawn and their figures shown, still. */
async function gridClose(page: Page): Promise<void> {
  await page.evaluate(() => {
    const s = (window as unknown as Win).__skeinStore.getState();
    if (!s.layers.grid) s.toggleLayer('grid');
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__skeinSceneStats.gridSegments), { timeout: 20_000 }).toBeGreaterThan(0);
  const v = await page.evaluate(() => (window as unknown as Win).__skeinStage);
  await zoomAbout(page, { x: (v.left + v.right) / 2, y: (v.top + v.bottom) / 2 }, 2);
  // The grid's figures, by their keys' exact span (a key prefix would take them for tracks' too).
  const figures = await page.evaluate(
    ({ start, span }) => [...document.querySelectorAll<HTMLElement>('.label:not([hidden])')].filter((el) => Number(el.dataset.key) >= start && Number(el.dataset.key) < start + span).map((el) => el.textContent),
    { start: KEY.grid, span: KEY_SPAN },
  );
  expect(figures.length).toBeGreaterThan(0);
  for (const f of figures) expect(f).toMatch(/^\d\d$/);
}

test('@capture d-grid: Relief at T+05:10, the MGRS grid on, zoomed 2× about the visible stage centre: kilometer lines and their figures, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await gridClose(page);
  await shot(page, 'd-grid');
});

// M1.5d Task 12a: the states M1.5d's design review found in no capture ("things the captures do not show"): the off-screen
// chevron (design §4.4; L13), a stale track's dotted tail (L7, Q4), a footprint over Imagery (Q3) and the grid over it (Q9).
// Each keeps the file's 120 s: the slowest of three runs beside a second browser (the QoS fix on), × 1.6, is 58.2, 75.7,
// 62.2 and 53.1 s, in the order below.

test('@capture d-offscreen-chevron: at T+05:10, of the drones in the west half of the visible stage the one farthest from the ground station selected, then the map zoomed 3× about the station: the drone out of sight, the off-screen chevron at the edge pointing at it, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  // In the stage's left half, so its card, at the right, leaves it in sight (a new selection out of sight is flown to once:
  // R10); the farthest from the station, so a zoom about the station carries it off while the busy middle stays on screen.
  const pick = await page.evaluate(
    ({ drone, station, inset }) => {
      const w = window as unknown as Win;
      const [m, v] = [w.__skeinMarks, w.__skeinStage];
      let s = 0;
      while (s < m.count && m.kind[s] !== station) s++;
      const mid = (v.left + v.right) / 2;
      let best: { id: number; d: number } | null = null;
      for (let i = 0; i < m.count; i++) {
        if (m.kind[i] !== drone || !m.visible[i] || m.x[i] < v.left + inset.left || m.x[i] > mid || m.y[i] < v.top + inset.top || m.y[i] > v.bottom - inset.bottom) continue;
        const d = Math.hypot(m.x[i] - m.x[s], m.y[i] - m.y[s]);
        if (!best || d > best.d) best = { id: m.a[i], d };
      }
      return { id: best?.id ?? -1, station: { x: m.x[s], y: m.y[s] } };
    },
    { drone: MARK.drone, station: MARK.station, inset: FIT_INSET },
  );
  expect(pick.id, 'a drone in sight west of the middle').toBeGreaterThan(0);
  const drone = pick.id;
  await page.evaluate((id) => (window as unknown as Win).__skeinStore.getState().select({ kind: 'drone', id }), drone);
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', `drone:${drone}`);
  await expect(page.getByTestId('reason')).toBeVisible();
  await still(page);
  await zoomAbout(page, pick.station, 3);
  await expect(page.getByTestId('offscreen-chevron')).toBeVisible({ timeout: 20_000 });
  // Out of sight, its mark outside the visible stage less its inset; the chevron's icon turned along the line from the
  // inset's centre to it (`chevronAt`), so it points at the drone.
  const sight = await page.evaluate(
    ({ kind, drone, inset }) => {
      const w = window as unknown as Win;
      const [m, v] = [w.__skeinMarks, w.__skeinStage];
      let i = 0;
      while (i < m.count && !(m.kind[i] === kind && m.a[i] === drone)) i++;
      const r = { left: v.left + inset.left, top: v.top + inset.top, right: v.right - inset.right, bottom: v.bottom - inset.bottom };
      const icon = document.querySelector<SVGElement>('[data-testid="offscreen-chevron"] svg')?.style.transform ?? '';
      return {
        out: i < m.count && (m.x[i] < r.left || m.x[i] > r.right || m.y[i] < r.top || m.y[i] > r.bottom),
        toward: Math.atan2(m.y[i] - (r.top + r.bottom) / 2, m.x[i] - (r.left + r.right) / 2),
        turned: Number(/rotate\((-?[\d.]+)rad\)/.exec(icon)?.[1] ?? Number.NaN),
      };
    },
    { kind: MARK.drone, drone, inset: FIT_INSET },
  );
  expect(sight.out, 'the selected drone out of sight').toBe(true);
  expect(Math.abs(sight.turned - sight.toward), 'the chevron points at it').toBeLessThan(0.01);
  // At the edge: its button's box against the edge of the visible stage less its inset that the line from the inset's
  // centre to the drone meets first, as `chevronAt` places it (its translate rounds to the pixel).
  const edge = await page.evaluate(
    ({ kind, drone, inset, size }) => {
      const w = window as unknown as Win;
      const [m, v] = [w.__skeinMarks, w.__skeinStage];
      let i = 0;
      while (i < m.count && !(m.kind[i] === kind && m.a[i] === drone)) i++;
      const r = { left: v.left + inset.left, top: v.top + inset.top, right: v.right - inset.right, bottom: v.bottom - inset.bottom };
      const [cx, cy, half] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2, size / 2];
      const [dx, dy] = [m.x[i] - cx, m.y[i] - cy];
      const sx = dx === 0 ? Infinity : ((dx > 0 ? r.right - half : r.left + half) - cx) / dx;
      const sy = dy === 0 ? Infinity : ((dy > 0 ? r.bottom - half : r.top + half) - cy) / dy;
      const side = sx <= sy ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'bottom' : 'top';
      const button = document.querySelector<HTMLElement>('[data-testid="offscreen-chevron"]')!;
      const [b, stage] = [button.getBoundingClientRect(), button.closest('.stage')!.getBoundingClientRect()];
      const box = { left: b.left - stage.left, top: b.top - stage.top, right: b.right - stage.left, bottom: b.bottom - stage.top };
      return { side, gap: Math.abs(box[side] - r[side]) };
    },
    { kind: MARK.drone, drone, inset: FIT_INSET, size: CHEVRON_PX },
  );
  expect(edge.gap, `the chevron at the ${edge.side} edge`).toBeLessThanOrEqual(1);
  await shot(page, 'd-offscreen-chevron');
});

test('@capture d-stale-tail: Valley Watch seed 1 at T+04:31 (tick 2,712), T010 held and stale since 2,701, zoomed 16× about it: STALE 0:11, the triangle, and its trail since its last measurement dotted, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 2712);
  // The latest track to go stale by then, T010 at 2,701: the second of seed 1's two stale spells, both T010's, and the one
  // a custodian holds through (custodians keep their tracks fresh). A custody link reaches it; its label names the state.
  const t = await page.evaluate(
    ({ link, stride }) => {
      const s = (window as unknown as Win).__skeinStore.getState();
      const stale = s.events.filter((e) => e.kind.TrackStale !== undefined).pop()!;
      const { track, number } = stale.kind.TrackStale!;
      const l = s.curr!.links;
      let held = 0;
      for (let i = 0; i + stride <= l.length; i += stride) if (l[i + link.origin] === track.origin && l[i + link.seq] === track.seq) held++;
      return { ...track, number, tick: stale.tick, held };
    },
    { link: LINK, stride: LINK_STRIDE },
  );
  expect([t.number, t.tick, t.held > 0]).toEqual([10, 2701, true]);
  const label = page.locator(`.label:not([hidden])[data-key="${KEY.track + t.origin * TRACK_ORIGIN + t.seq}"]`);
  await expect(label).toHaveText('T010STALE 0:11');
  // Zoomed close, so its 11 s since the measurement reach past its label.
  const at = await page.waitForFunction(
    ({ kind, t }) => {
      const m = (window as unknown as Win).__skeinMarks;
      for (let i = 0; i < m.count; i++) if (m.kind[i] === kind && m.a[i] === t.origin && m.b[i] === t.seq && m.visible[i]) return { x: m.x[i], y: m.y[i] };
      return null;
    },
    { kind: MARK.track, t },
    { timeout: 20_000 },
  );
  await zoomAbout(page, (await at.jsonValue())!, 16);
  await expect(label).toHaveText('T010STALE 0:11');
  // Its symbol carries the triangle (`needsMark`, stale): the flag the map wrote and the atlas cell it drew.
  const drawn = await page.evaluate(
    ({ kind, t }) => {
      const m = (window as unknown as Win).__skeinMarks;
      for (let i = 0; i < m.count; i++) if (m.kind[i] === kind && m.a[i] === t.origin && m.b[i] === t.seq) return { state: m.state[i], cell: m.cell[i] };
      return null;
    },
    { kind: MARK.track, t },
  );
  expect(drawn, 'T010 drawn').not.toBeNull();
  expect(drawn!.state & TRACK_MARK, 'the attention mark').toBe(TRACK_MARK);
  expect(drawn!.cell, 'the cell with the triangle').toBe(trackCell({ held: true, high: (drawn!.state & TRACK_HIGH) !== 0, mark: true }));
  // Its dotted tail drawn (the dead-reckoned segments, `sceneStats.ts`): seed 1's only stale track, so all of them are its.
  expect(await page.evaluate(() => (window as unknown as Win).__skeinSceneStats.drSegments)).toBeGreaterThan(0);
  await shot(page, 'd-stale-tail');
});

test('@capture d-footprint-imagery: Imagery at T+05:10, the first custodian selected and zoomed 2× about it: its footprint over the drape, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await imagery(page);
  await footprintClose(page);
  expect(await page.evaluate(() => (window as unknown as Win).__skeinSceneStats.imageryOn)).toBe(1);
  await shot(page, 'd-footprint-imagery');
});

test('@capture d-grid-imagery: Imagery at T+05:10, the MGRS grid on, zoomed 2× about the visible stage centre: its lines and figures over the drape, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await imagery(page);
  await gridClose(page);
  expect(await page.evaluate(() => (window as unknown as Win).__skeinSceneStats.imageryOn)).toBe(1);
  await shot(page, 'd-grid-imagery');
});

/**
 * The area labels on screen, their words (`Highway corridor · P2 · 44`, the drones inside last: OD43), read as the scene
 * shows them: line 1's own text, without the words only a screen reader hears.
 */
function areasNamed(page: Page): Promise<string[]> {
  return page.evaluate(
    ({ start, span }) =>
      [...document.querySelectorAll<HTMLElement>('.label:not([hidden])')]
        .filter((el) => Number(el.dataset.key) >= start && Number(el.dataset.key) < start + span)
        .map((el) => el.querySelector('.l1')?.firstChild?.textContent ?? ''),
    { start: KEY.area, span: KEY_SPAN },
  );
}

/** Where the swarm works: the areas with three or more drones inside, as the Areas list counts them; the Tracks list back after. */
async function swarmAreas(page: Page): Promise<string[]> {
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().setListPanel('areas'));
  await expect(page.locator('.list-slot[data-panel="areas"] .list-row').first()).toBeVisible();
  const rows = await page.locator('.list-slot[data-panel="areas"] .list-row').evaluateAll((els) => els.map((el) => ({ name: el.querySelector('.name')?.textContent ?? '', inside: Number((el.querySelector('.aside')?.textContent ?? '0').split(' ')[0]) })));
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().setListPanel('tracks'));
  return rows.filter((r) => r.inside >= 3).map((r) => r.name);
}

test('@capture d-five-seconds: Valley Watch seed 1 at T+01:00 and T+05:10, with the answers the screen gives and the areas it names (design §1 criterion 2; OD26); the same names at the 1280 × 720, 1366 × 768 and 1920 × 1080 fits, reported, Junction watch among them or not (OD42 1)', async ({ page }) => {
  // Eight loads and seeks, the two scenes at 1600 × 900 and then at three more fits: 1.4, 2.0 and 1.1 min over three runs on
  // one worker, the machine at about 65 % CPU from other sessions, so 120 s × 1.6 = 192 s.
  test.setTimeout(192_000);
  mkdirSync(OUT, { recursive: true });
  const answers: Record<string, { custody: string; trouble: string; swarm: string[]; named: string[] }> = {};
  const TICKS = [
    ['0100', 600],
    ['0510', 3100],
  ] as const;
  for (const [name, tick] of TICKS) {
    await openAt(page, 1600, 900, tick);
    await still(page);
    await page.screenshot({ path: join(OUT, `d-five-seconds-${name}.png`) });
    const custody = [await page.getByTestId('custody').innerText(), await page.getByTestId('custody-breakdown').textContent({ timeout: 1000 }).catch(() => null)].filter(Boolean).join(' · ');
    const first = page.locator('.list-group[aria-labelledby="list-group-attention"] .list-row').first();
    const trouble = (await first.count()) > 0 ? (await first.innerText()).replace(/\s+/g, ' ') : 'nothing flagged';
    const named = await areasNamed(page);
    answers[name] = { custody, trouble, swarm: await swarmAreas(page), named };
  }
  // Reported, not gated (OD42 1): at the other fits, the swarm's areas left unnamed and whether Junction watch is named.
  const fits: Record<string, Record<string, { named: string[]; unnamed: string[]; junctionWatch: boolean }>> = {};
  for (const [width, height] of [
    [1280, 720],
    [1366, 768],
    [1920, 1080],
  ] as const) {
    const fit: Record<string, { named: string[]; unnamed: string[]; junctionWatch: boolean }> = {};
    for (const [name, tick] of TICKS) {
      await openAt(page, width, height, tick);
      await still(page);
      const named = await areasNamed(page);
      const swarm = await swarmAreas(page);
      fit[name] = { named, unnamed: swarm.filter((a) => !named.some((t) => t.startsWith(`${a} · `))), junctionWatch: named.some((t) => t.startsWith('Junction watch · ')) };
    }
    fits[`${width}x${height}`] = fit;
  }
  writeFileSync(join(OUT, 'd-five-seconds.json'), `${JSON.stringify({ scenario: 'valley-watch', seed: 1, answers, fits }, null, 2)}\n`);
  console.log(JSON.stringify({ answers, fits }));
});
