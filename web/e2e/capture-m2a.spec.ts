import { type Page, expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BADGE_RIGHT_PX, BADGE_UP_PX, OUTLINE_PAD_PX } from '../src/scene/groupOutlineGeometry';
import { MARK } from '../src/scene/marks';
import { KEY, KEY_SPAN } from '../src/ui/labelKeys';
import { PRIORITY } from '../src/ui/labels';
import { FIGURE_MS } from '../src/ui/rates';

/*
 * M2a's screenshots, the contested scenes (Task 13), for the controller, the reviewers and the cold visitor's close-out
 * (opt-in):
 *   CAPTURE=1 npx playwright test e2e/capture-m2a.spec.ts --workers=1
 * Written to web/captures/m2a/<name>.png, which git ignores, beside M1.5d's folders. Cut Off and Far Valleys, seed 1,
 * paused, in Relief (the default basemap), every one at the fixed session start M1.5c's captures use (`EPOCH`), so the DTG
 * reads the same in every run. Each capture checks the state it shows before it shoots, and the five-second scene writes
 * the answers the screen gives (`m2a-five-seconds.json`), as M1.5d's `d-five-seconds` does.
 */

const OUT = fileURLToPath(new URL('../captures/m2a/', import.meta.url));

interface Store {
  getState(): {
    session: { scenario: { ground_station: { e: number; n: number }; mast?: { height_m: number; up_at_s: number }; areas: { name: string; polygon: { e: number; n: number }[] }[] } } | null;
    curr: { tick: number; drones: Float32Array; fleet: Float32Array; contact: Float32Array; mesh: Float32Array; radioLinks: Float32Array } | null;
    lens: 'picture' | 'truth' | 'view';
    layers: Record<string, boolean>;
    listPanel: string | null;
    pause(): void;
    seek(tick: number): Promise<void>;
    select(s: { kind: 'drone'; id: number } | null): void;
    setLens(lens: 'picture' | 'truth' | 'view'): void;
    setListPanel(panel: string | null): void;
    toggleLayer(id: string): void;
  };
}
type Win = {
  __skeinStore: Store;
  __skeinView: { mpp: number; maxMpp: number; mode: string; moving: boolean };
  __skeinFlight: { asked: object | null; goal: object | null };
  __skeinRender: { frames: number; request(): void };
  __skeinMarks: { count: number; kind: Uint8Array; a: Float64Array; visible: Uint8Array; x: Float32Array; y: Float32Array };
  __skeinStage: { left: number; top: number; right: number; bottom: number };
  __skeinSceneStats: { commsSegments: number; outlineSegments: number; outlineCut: number; errorLineSegments: number };
};

/**
 * The session's UTC start every capture passes (M1.5c Task 5's `?epoch=`; M1.5c Task 16's `EPOCH` in `capture-m1-5.spec.ts`),
 * so the strip's Zulu DTG is the same in every run.
 */
const EPOCH = '2026-09-30T13:59:50Z';
const CUT_OFF = 'scenario=/cut-off.json&seed=1';
const FAR_VALLEYS = 'scenario=/far-valleys.json&seed=1';
/** OD26's five-second scene: Cut Off at T+06:00, a minute into the cut (300 to 420 s). */
const AT_THE_CUT = 3600;
/**
 * The chevron scene (design batch Q14): Cut Off at T+08:10, where the station reaches D43 one way and weak (T+08:04 to
 * T+08:19); every one-way row runs from the station, so it draws dotted with its chevron.
 */
const CHEVRON_TICK = 4900;
const CHEVRON_DRONE = 43;
/** The label tiers' scales the captures fly to (`tierOf`: near at 5 m/px or less, mid to 16). */
const NEAR_MPP = 4.5;
const MID_MPP = 10;

/**
 * The canvas still: two readings of the frames it has drawn, `FIGURE_MS` and 100 ms apart (the labels' 1 s text read, the
 * frames they owe within it, and a frame), agree. Polled, not slept on: a machine of any pace (`capture-m1-5.spec.ts`).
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

/** The world and seed `query` names, at `width × height`, paused on `tick`, drawn (`capture-m1-5.spec.ts`'s `openAt`). */
async function openAt(page: Page, width: number, height: number, tick: number, query: string): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto(`/?${query}&lookahead=0&epoch=${EPOCH}`);
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().session !== null);
  await page.evaluate(async (t) => {
    const s = (window as unknown as Win).__skeinStore.getState();
    s.pause();
    await s.seek(t);
  }, tick);
  await page.waitForFunction((t) => (window as unknown as Win).__skeinStore.getState().curr?.tick === t, tick, { timeout: 120_000 });
  await still(page);
}

async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: join(OUT, `${name}.png`) });
}

/** A camera move asked for as the app asks for one (`flyTo`), landed. */
async function fly(page: Page, goal: object): Promise<void> {
  await page.evaluate((g) => {
    const w = window as unknown as Win;
    w.__skeinFlight.asked = g;
    w.__skeinRender.request();
  }, goal);
  await page.waitForFunction(() => {
    const w = window as unknown as Win;
    return w.__skeinFlight.asked === null && w.__skeinFlight.goal === null;
  });
}

/** The map at `mpp` m per px, centred on (e, n) in the visible stage, still. */
async function frameAt(page: Page, mpp: number, e: number, n: number): Promise<void> {
  const now = await page.evaluate(() => (window as unknown as Win).__skeinView.mpp);
  await fly(page, { kind: 'zoom', factor: now / mpp });
  await fly(page, { kind: 'point', e, n });
  await still(page);
}

/** The silent drones of the landed frame (CONTACT's `contact` 1) and where the station holds each (their FLEET rows). */
function silentDrones(page: Page): Promise<{ id: number; e: number; n: number }[]> {
  return page.evaluate(() => {
    const c = (window as unknown as Win).__skeinStore.getState().curr!;
    const out: { id: number; e: number; n: number }[] = [];
    for (let i = 0; i * 7 < c.contact.length; i++) if (c.contact[i * 7 + 1] === 1) out.push({ id: c.fleet[i * 5], e: c.fleet[i * 5 + 1], n: c.fleet[i * 5 + 2] });
    return out;
  });
}

/** The middle of the silent drones' held positions: where a capture of the group frames. */
async function groupCentre(page: Page): Promise<{ e: number; n: number }> {
  const g = await silentDrones(page);
  const [es, ns] = [g.map((d) => d.e), g.map((d) => d.n)];
  return { e: (Math.min(...es) + Math.max(...es)) / 2, n: (Math.min(...ns) + Math.max(...ns)) / 2 };
}

/** The shown labels of one kind (`KEY`), each its key, priority and words. */
function labelsOf(page: Page, kind: keyof typeof KEY): Promise<{ key: number; priority: string; text: string }[]> {
  return page.evaluate(
    ({ start, span }) =>
      [...document.querySelectorAll<HTMLElement>('.label:not([hidden])')]
        .map((el) => ({ key: Number(el.dataset.key), priority: el.dataset.priority ?? '', text: el.textContent ?? '' }))
        .filter((l) => l.key >= start && l.key < start + span),
    { start: KEY[kind], span: KEY_SPAN },
  );
}

/** The label layer's hidden alerts (`data-hidden-high`) and tier. */
async function layerFacts(page: Page): Promise<{ hiddenHigh: number; tier: string }> {
  const layer = page.getByTestId('labels');
  return { hiddenHigh: Number(await layer.getAttribute('data-hidden-high')), tier: (await layer.getAttribute('data-tier')) ?? '' };
}

/** No cluster badge reads `OUT`: a grouped silent drone's group label stands for it, so no badge counts it (design batch Q1). */
async function noOutBadge(page: Page): Promise<void> {
  expect((await labelsOf(page, 'badge')).filter((b) => /OUT/.test(b.text))).toEqual([]);
}

/**
 * X1 (the owner's choice; design batch X1): the outline is the union of discs of `OUTLINE_PAD_PX` about each member's mark
 * and its no-contact badge's centre (`BADGE_RIGHT_PX` right, `BADGE_UP_PX` up), read off the marks drawn on the map: the
 * station's distance from the nearest disc centre, px, and the heard drones standing inside a disc (a non-member's symbol
 * may stand on an outline, drawn over it: ruling 4), each with its distance.
 */
function outlineReach(page: Page): Promise<{ members: number; stationPx: number; heardInside: string[] }> {
  return page.evaluate(
    ({ kinds, right, up, pad }) => {
      const w = window as unknown as Win;
      const [m, c] = [w.__skeinMarks, w.__skeinStore.getState().curr!.contact];
      const silent = new Set<number>();
      for (let o = 0; o < c.length; o += 7) if (c[o + 1] === 1) silent.add(c[o]);
      const centres: [number, number][] = [];
      for (let i = 0; i < m.count; i++) if (m.kind[i] === kinds.drone && silent.has(m.a[i])) centres.push([m.x[i], m.y[i]], [m.x[i] + right, m.y[i] - up]);
      const nearest = (x: number, y: number) => Math.min(...centres.map(([cx, cy]) => Math.hypot(cx - x, cy - y)));
      let stationPx = Infinity;
      const heardInside: string[] = [];
      for (let i = 0; i < m.count; i++) {
        if (m.kind[i] === kinds.station) stationPx = nearest(m.x[i], m.y[i]);
        if (m.kind[i] === kinds.drone && !silent.has(m.a[i]) && m.visible[i]) {
          const d = nearest(m.x[i], m.y[i]);
          if (d < pad) heardInside.push(`D${m.a[i]} ${d.toFixed(1)} px`);
        }
      }
      return { members: centres.length / 2, stationPx: Math.round(stationPx * 10) / 10, heardInside };
    },
    { kinds: { drone: MARK.drone, station: MARK.station }, right: BADGE_RIGHT_PX, up: BADGE_UP_PX, pad: OUTLINE_PAD_PX },
  );
}

/**
 * The area labels on screen, their words (`Highway corridor · P2 · 33`), read as the scene shows them: line 1's own text,
 * without the words only a screen reader hears (`capture-m1-5.spec.ts`'s `areasNamed`).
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

/** A list in the slot, opened as the rail opens it, and its rows' words (each row's text, its white space folded). */
async function listRows(page: Page, panel: string, within = '.list-row'): Promise<string[]> {
  await page.evaluate((p) => (window as unknown as Win).__skeinStore.getState().setListPanel(p), panel);
  await expect(page.locator(`.list-slot[data-panel="${panel}"]`)).toBeVisible();
  return page.locator(`.list-slot[data-panel="${panel}"] ${within}`).evaluateAll((els) => els.map((el) => (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim()));
}

test('@capture m2a-five-seconds-cut-off: OD26\'s five-second scene, Cut Off seed 1 at T+06:00 in Picture, nothing selected, at 1600 × 900, 1366 × 768 and 1366 × 630, with the answers the screen gives (design §1 criterion 2) and the outline read against X1', async ({ page }) => {
  test.setTimeout(300_000);
  const scene: Record<string, unknown> = {};
  for (const [name, width, height] of [
    ['1600', 1600, 900],
    ['1366', 1366, 768],
    ['1366x630', 1366, 630],
  ] as const) {
    await openAt(page, width, height, AT_THE_CUT, CUT_OFF);
    await expect(page.getByTestId('mesh')).toHaveAttribute('title', /1 group out of contact/);
    await shot(page, `m2a-five-seconds-cut-off-${name}`);
    await noOutBadge(page);
    // X1: the station stands in no disc, and the reading names any heard drone inside one.
    const reach = await outlineReach(page);
    expect(reach.members, 'the cut drawn').toBe(15);
    expect(reach.stationPx, 'the station outside every disc').toBeGreaterThan(OUTLINE_PAD_PX);
    const group = await labelsOf(page, 'group');
    const read: Record<string, unknown> = { outline: reach, groupLabels: group.map((l) => l.text), layer: await layerFacts(page), mpp: await page.evaluate(() => (window as unknown as Win).__skeinView.mpp) };
    if (name === '1600') {
      // The three answers, read off the app before any visit (design §1 criterion 2; M1.5d's `d-five-seconds`): how many
      // vehicles are held, which drones are in trouble, and where the swarm is working.
      const custody = [await page.getByTestId('custody').innerText(), await page.getByTestId('custody-breakdown').textContent({ timeout: 1000 }).catch(() => null)].filter(Boolean).join(' · ');
      const mesh = { text: await page.getByTestId('mesh').innerText(), title: await page.getByTestId('mesh').getAttribute('title') };
      const lost = (await labelsOf(page, 'lost')).map((l) => l.text);
      const named = await areasNamed(page);
      const listAtLoad = await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().listPanel);
      // The Tracks list's first Needs-attention row; the Drones list's first group, Out of contact, and its rows; the queue.
      await listRows(page, 'tracks');
      const attention = page.locator('.list-group[aria-labelledby="list-group-attention"] .list-row').first();
      const tracksFirst = (await attention.count()) > 0 ? (await attention.innerText()).replace(/\s+/g, ' ').trim() : 'nothing flagged';
      await listRows(page, 'drones');
      const outOfContact = await page.evaluate(() => {
        const g = document.querySelector('.list-slot[data-panel="drones"] .list-group')!;
        const fold = (el: Element) => (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim();
        return { group: fold(g.querySelector('h3')!), drones: [...g.querySelectorAll('.list-row')].map(fold) };
      });
      // The Alerts panel, M1.5c's own section beside the lists: its rows in the queue's order.
      await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().setListPanel('alerts'));
      await expect(page.getByTestId('alerts-panel')).toBeVisible();
      const queue = await page
        .locator('[data-testid="alerts-panel"] [data-testid="alert-row"]')
        .evaluateAll((els) => els.map((el) => `${(el as HTMLElement).dataset.key} ${(el as HTMLElement).dataset.level} ${(el as HTMLElement).dataset.state}: ${(el as HTMLElement).innerText.replace(/\s+/g, ' ').trim()}`));
      // Where the swarm works: the areas with three or more drones inside, as the Areas list counts them.
      await listRows(page, 'areas');
      const areaRows = await page
        .locator('.list-slot[data-panel="areas"] .list-row')
        .evaluateAll((els) => els.map((el) => ({ name: el.querySelector('.name')?.textContent ?? '', inside: Number((el.querySelector('.aside')?.textContent ?? '0').split(' ')[0]) })));
      Object.assign(read, {
        answers: {
          held: custody,
          trouble: { mesh, outOfContact, tracksFirstNeedsAttention: tracksFirst, queue, lost },
          swarm: areaRows.filter((a) => a.inside >= 3).map((a) => a.name),
          named,
        },
        listAtLoad,
      });
    }
    scene[name] = read;
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'm2a-five-seconds.json'), `${JSON.stringify({ scenario: 'cut-off', seed: 1, tick: AT_THE_CUT, url: '/?scenario=/cut-off.json&seed=1&at=360', scene }, null, 2)}\n`);
  console.log(JSON.stringify(scene));
});

test('@capture m2a-far-valleys-before and -after: Far Valleys seed 1 at the raise − 10 s, the whole team silent and outlined at its last-heard positions near the launch island, and at the raise + 5 s, heard again, the mast on the station, at 1600 × 900', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`/?${FAR_VALLEYS}&lookahead=0&epoch=${EPOCH}`);
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().session !== null);
  const raise = await page.evaluate(() => Math.round((window as unknown as Win).__skeinStore.getState().session!.scenario.mast!.up_at_s * 10));
  await openAt(page, 1600, 900, raise - 100, FAR_VALLEYS);
  // Every drone silent, held where it was last heard: none inside the far valley, the area it flew to.
  const silent = await silentDrones(page);
  expect(silent.map((d) => d.id)).toEqual([1, 2, 3, 4, 5, 6]);
  const valley = await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().session!.scenario.areas[0].polygon);
  const [e0, e1, n0, n1] = [Math.min(...valley.map((v) => v.e)), Math.max(...valley.map((v) => v.e)), Math.min(...valley.map((v) => v.n)), Math.max(...valley.map((v) => v.n))];
  expect(silent.filter((d) => d.e >= e0 && d.e <= e1 && d.n >= n0 && d.n <= n1)).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as Win).__skeinSceneStats.outlineSegments)).toBeGreaterThan(0);
  expect((await labelsOf(page, 'group')).map((l) => l.text)).toEqual([expect.stringMatching(/^6 OUTLAST \d+:\d\d$/)]);
  await expect(page.locator('.label:not([hidden])', { hasText: /MAST 90 M/ })).toHaveCount(0);
  console.log(`before: ${JSON.stringify({ silent, outline: await outlineReach(page) })}`);
  await shot(page, 'm2a-far-valleys-before');
  await page.evaluate(async (t) => (window as unknown as Win).__skeinStore.getState().seek(t), raise + 50);
  await page.waitForFunction((t) => (window as unknown as Win).__skeinStore.getState().curr?.tick === t, raise + 50, { timeout: 120_000 });
  await still(page);
  expect(await silentDrones(page)).toEqual([]);
  await expect(page.locator('.label:not([hidden])', { hasText: /MAST 90 M/ })).toHaveCount(1);
  expect(await labelsOf(page, 'group')).toEqual([]);
  await shot(page, 'm2a-far-valleys-after');
});

test('@capture m2a-station-card: Cut Off at T+06:00, silent D36 selected: the station card, frozen at its last heartbeat, under its banner, and its footprint, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, AT_THE_CUT, CUT_OFF);
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().select({ kind: 'drone', id: 36 }));
  await expect(page.getByTestId('contact-banner')).toHaveText(/^Out of contact · last 1:0[01] — as last heard at the station$/);
  // Its footprint, the station's cells from where it holds the drone: on (the card's Footprint pressed), drawn.
  const footprint = page.getByTestId('show-footprint');
  if ((await footprint.getAttribute('aria-pressed')) !== 'true') await footprint.click();
  await expect(footprint).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect.poll(() => page.evaluate(() => (window as unknown as { __skeinSceneStats: { footprintLoops: number } }).__skeinSceneStats.footprintLoops)).toBeGreaterThan(0);
  await still(page);
  await noOutBadge(page);
  await shot(page, 'm2a-station-card');
});

test('@capture m2a-truth-comms: Cut Off at T+06:00 opened with ?lens=truth&comms=1, silent D36 selected: the drone ghosts, the error lines, its cut links broken at the selection, the lens bar counting; then near, framed on D36 (the ring, its error line and its ghost one drone), at 1600 × 900', async ({ page }) => {
  test.setTimeout(180_000);
  await openAt(page, 1600, 900, AT_THE_CUT, `${CUT_OFF}&lens=truth&comms=1`);
  await page.waitForFunction(() => {
    const s = (window as unknown as Win).__skeinStore.getState();
    return s.lens === 'truth' && s.layers.comms;
  });
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().select({ kind: 'drone', id: 36 }));
  await expect(page.getByTestId('comms-count')).toHaveText('COMMS · 316 weak · 533 cut by script');
  await still(page);
  const stats = () => page.evaluate(() => ({ ...(window as unknown as Win).__skeinSceneStats }));
  expect(await stats()).toMatchObject({ outlineSegments: 0 });
  expect((await stats()).commsSegments).toBeGreaterThan(0);
  expect((await stats()).errorLineSegments).toBeGreaterThan(0);
  await noOutBadge(page);
  await shot(page, 'm2a-truth-comms');
  // Near, framed on D36's true position and its held one alike: its ghost labeled `TRUE POSITION` (none at the middle tier
  // while grouped: design batch Q9), judged against the group's label by the label layer's one solver.
  const d36 = await page.evaluate(() => {
    const c = (window as unknown as Win).__skeinStore.getState().curr!;
    for (let i = 0; i * 5 < c.fleet.length; i++) if (c.fleet[i * 5] === 36) return { held: { e: c.fleet[i * 5 + 1], n: c.fleet[i * 5 + 2] }, truth: { e: c.drones[35 * 6], n: c.drones[35 * 6 + 1] } };
    return null;
  });
  await frameAt(page, NEAR_MPP, (d36!.held.e + d36!.truth.e) / 2, (d36!.held.n + d36!.truth.n) / 2);
  expect((await layerFacts(page)).tier).toBe('near');
  expect((await labelsOf(page, 'droneGhost')).map((l) => l.text)).toContain('D36TRUE POSITION');
  console.log(`truth near: ${JSON.stringify({ stats: await stats(), layer: await layerFacts(page), ghosts: await labelsOf(page, 'droneGhost'), groups: await labelsOf(page, 'group') })}`);
  await shot(page, 'm2a-truth-comms-near');
});

test('@capture m2a-comms-chevron and m2a-comms-dimmed: Cut Off at T+08:10 in Truth with Comms on, at the middle tier framed on the station and D43: the station reaches D43 one way, weak, dotted with its chevron; then the heard drone nearest D43 selected, its fan full and that link dimmed (design batch Q13, Q14), at 1600 × 900', async ({ page }) => {
  test.setTimeout(180_000);
  await openAt(page, 1600, 900, CHEVRON_TICK, `${CUT_OFF}&lens=truth&comms=1`);
  await page.waitForFunction(() => {
    const s = (window as unknown as Win).__skeinStore.getState();
    return s.lens === 'truth' && s.layers.comms;
  });
  // The frame's one-way rows: the station (0) to D43, weak (flags 1 or 2 with 4, never 8).
  const rows = await page.evaluate(() => {
    const r = (window as unknown as Win).__skeinStore.getState().curr!.radioLinks;
    const out: { a: number; b: number; flags: number }[] = [];
    for (let o = 0; o + 5 <= r.length; o += 5) {
      const f = r[o + 4];
      if (!(f & 8) && (f & 3) !== 3 && (f & 3) !== 0) out.push({ a: r[o], b: r[o + 1], flags: f });
    }
    return out;
  });
  expect(rows).toContainEqual({ a: 0, b: CHEVRON_DRONE, flags: expect.any(Number) });
  expect(rows.every((r) => (r.flags & 4) !== 0), 'every one-way row weak').toBe(true);
  const [station, drone] = await page.evaluate((id) => {
    const s = (window as unknown as Win).__skeinStore.getState();
    const d = s.curr!.drones;
    return [s.session!.scenario.ground_station, { e: d[(id - 1) * 6], n: d[(id - 1) * 6 + 1] }];
  }, CHEVRON_DRONE);
  await frameAt(page, MID_MPP, (station.e + drone.e) / 2, (station.n + drone.n) / 2);
  expect((await layerFacts(page)).tier).toBe('mid');
  const drawn = await page.evaluate(() => (window as unknown as Win).__skeinSceneStats.commsSegments);
  expect(drawn, 'the one-way link drawn with nothing selected').toBeGreaterThan(0);
  console.log(`chevron: ${JSON.stringify({ rows, commsSegments: drawn, words: await page.getByTestId('comms-count').textContent() })}`);
  await shot(page, 'm2a-comms-chevron');
  // The drone nearest D43 selected, a heard one: its fan full, solid and dotted, and the station's one-way link to D43, which
  // it does not touch, dimmed with its chevron (design batch Q13).
  const near = await page.evaluate((id) => {
    const d = (window as unknown as Win).__skeinStore.getState().curr!.drones;
    const [e, n] = [d[(id - 1) * 6], d[(id - 1) * 6 + 1]];
    let best = { id: 0, m: Infinity };
    for (let i = 0; i * 6 < d.length; i++) {
      const m = Math.hypot(d[i * 6] - e, d[i * 6 + 1] - n);
      if (i + 1 !== id && m < best.m) best = { id: i + 1, m };
    }
    return best.id;
  }, CHEVRON_DRONE);
  await page.evaluate((id) => (window as unknown as Win).__skeinStore.getState().select({ kind: 'drone', id }), near);
  await still(page);
  console.log(`dimmed: ${JSON.stringify({ selected: near, commsSegments: await page.evaluate(() => (window as unknown as Win).__skeinSceneStats.commsSegments) })}`);
  await shot(page, 'm2a-comms-dimmed');
});

test('@capture m2a-group-label-d1-mid: Cut Off at T+06:00 in Picture at the middle tier, framed on the group, heard D1 selected: the group label placed, its words dimmed, no alert hidden (design batch Q3), at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, AT_THE_CUT, CUT_OFF);
  const centre = await groupCentre(page);
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().select({ kind: 'drone', id: 1 }));
  await frameAt(page, MID_MPP, centre.e, centre.n);
  expect(await layerFacts(page)).toEqual({ hiddenHigh: 0, tier: 'mid' });
  expect((await labelsOf(page, 'group')).map((l) => l.text)).toEqual([expect.stringMatching(/^15 OUTLAST 1:0[01]$/)]);
  await noOutBadge(page);
  await shot(page, 'm2a-group-label-d1-mid');
});

test("@capture m2a-truth-near: Cut Off at T+06:00 in Truth, Comms off, near, framed on the group: the outline's beads, the ghosts labeled, `15 OUT` placed (its anchor the topmost member clear of the stage's top: Task 12c's fix); then heard D1 selected and framed on at 1920 × 1080: the group label placed, no alert hidden, each member's own label dimmed at the grouped rank, where one may yield (the controller's ruling on Task 13), at 1600 × 900", async ({ page }) => {
  test.setTimeout(180_000);
  await openAt(page, 1600, 900, AT_THE_CUT, `${CUT_OFF}&lens=truth`);
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().lens === 'truth');
  const centre = await groupCentre(page);
  await frameAt(page, NEAR_MPP, centre.e, centre.n);
  expect((await layerFacts(page)).tier).toBe('near');
  expect((await labelsOf(page, 'group')).map((l) => l.text), 'the group label in Truth near').toEqual([expect.stringMatching(/^15 OUTLAST 1:0[01]$/)]);
  expect(await page.evaluate(() => (window as unknown as Win).__skeinSceneStats.outlineSegments)).toBeGreaterThan(0);
  await noOutBadge(page);
  await shot(page, 'm2a-truth-near');
  // Heard D1 selected, framed on it at 1920 × 1080, Task 12b's scene (at 1600 × 900 D49 stands below the visible stage): the
  // group's label placed and no alert hidden. Each member's own label dims and keeps its rank, the grouped rank just below
  // the alert its group's label carries (`PRIORITY.grouped`, the controller's ruling on Task 13), so in this crowd one may
  // yield, as D49's does here (it stood by the cover pass at the alert's rank under Task 12b); which are placed is logged.
  await page.setViewportSize({ width: 1920, height: 1080 });
  const d1 = await page.evaluate(() => {
    const c = (window as unknown as Win).__skeinStore.getState().curr!;
    for (let i = 0; i * 5 < c.fleet.length; i++) if (c.fleet[i * 5] === 1) return { e: c.fleet[i * 5 + 1], n: c.fleet[i * 5 + 2] };
    return null;
  });
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().select({ kind: 'drone', id: 1 }));
  await frameAt(page, NEAR_MPP, d1!.e, d1!.n);
  expect(await layerFacts(page)).toEqual({ hiddenHigh: 0, tier: 'near' });
  const onStage = await page.evaluate((kind) => {
    const w = window as unknown as Win;
    const [m, v, c] = [w.__skeinMarks, w.__skeinStage, w.__skeinStore.getState().curr!.contact];
    const silent = new Set<number>();
    for (let o = 0; o < c.length; o += 7) if (c[o + 1] === 1) silent.add(c[o]);
    const ids: number[] = [];
    for (let i = 0; i < m.count; i++) if (m.kind[i] === kind && silent.has(m.a[i]) && m.x[i] >= v.left && m.x[i] <= v.right && m.y[i] >= v.top && m.y[i] <= v.bottom) ids.push(m.a[i]);
    return ids.sort((a, b) => a - b);
  }, MARK.drone);
  expect(onStage, 'D49 on the visible stage').toContain(49);
  expect((await labelsOf(page, 'group')).map((l) => l.text), 'the group label placed').toEqual([expect.stringMatching(/^15 OUTLAST 1:0[01]$/)]);
  const silentLabels = (await labelsOf(page, 'drone')).filter((l) => l.key - KEY.drone >= 36);
  expect(silentLabels.filter((l) => l.priority !== String(PRIORITY.grouped)), "every member's own label at the grouped rank").toEqual([]);
  console.log(`truth near, D1 selected: ${JSON.stringify({ onStage, silentLabels, d49: silentLabels.find((l) => l.key === KEY.drone + 49)?.text ?? 'yields' })}`);
  await shot(page, 'm2a-truth-near-d1');
});

test('@capture m2a-group-3d: Cut Off at T+06:00 in Picture, near, framed on the group, then in 3D: no out-of-contact outline in perspective, the members\' no-contact badges and the group\'s `15 OUT` standing for them (the controller\'s ruling on Task 13 review I-2), at 1600 × 900', async ({ page }) => {
  test.setTimeout(180_000);
  await openAt(page, 1600, 900, AT_THE_CUT, CUT_OFF);
  const centre = await groupCentre(page);
  await frameAt(page, NEAR_MPP, centre.e, centre.n);
  // On the map the outline draws: the positive control.
  expect(await page.evaluate(() => (window as unknown as Win).__skeinSceneStats.outlineSegments)).toBeGreaterThan(0);
  await page.keyboard.press('p');
  await expect(page.getByTestId('scale-label')).toHaveText(/ at focus$/);
  await page.waitForFunction(() => {
    const v = (window as unknown as Win).__skeinView;
    return v.mode === '3d' && !v.moving;
  });
  await still(page);
  // In perspective none is computed or drawn, and none refused; the group label and the members drawn with their badges stay.
  expect(await page.evaluate(() => ({ ...(window as unknown as Win).__skeinSceneStats }))).toMatchObject({ outlineSegments: 0, outlineCut: 0 });
  expect((await labelsOf(page, 'group')).map((l) => l.text)).toEqual([expect.stringMatching(/^15 OUTLAST 1:0[01]$/)]);
  const members = await page.evaluate((kind) => {
    const w = window as unknown as Win;
    const [m, c] = [w.__skeinMarks, w.__skeinStore.getState().curr!.contact];
    const silent = new Set<number>();
    for (let o = 0; o < c.length; o += 7) if (c[o + 1] === 1) silent.add(c[o]);
    let n = 0;
    for (let i = 0; i < m.count; i++) if (m.kind[i] === kind && m.visible[i] && silent.has(m.a[i])) n++;
    return n;
  }, MARK.drone);
  expect(members, 'silent members drawn, each with its badge').toBeGreaterThan(0);
  await noOutBadge(page);
  await shot(page, 'm2a-group-3d');
});

test('@capture m2a-lens-bar-narrow: Truth with Comms on and the list open, from 1150 down to 1100 px, the lens bar against Map · 3D (Task 12b review m-5, reported); and Picture with Comms on, the reserve after its words', async ({ page }) => {
  test.setTimeout(180_000);
  await openAt(page, 1600, 900, AT_THE_CUT, `${CUT_OFF}&lens=truth&comms=1`);
  await page.waitForFunction(() => {
    const s = (window as unknown as Win).__skeinStore.getState();
    return s.lens === 'truth' && s.layers.comms;
  });
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().setListPanel('drones'));
  const gap = () =>
    page.evaluate(() => {
      const bar = document.querySelector('[data-testid="lens-bar"]')!.getBoundingClientRect();
      const mode = document.querySelector('.mode-switch')!.getBoundingClientRect();
      return { barRight: Math.round(bar.right * 10) / 10, modeLeft: Math.round(mode.left * 10) / 10, gapPx: Math.round((mode.left - bar.right) * 10) / 10, rowsApart: bar.bottom <= mode.top || mode.bottom <= bar.top };
    });
  const readings: Record<string, unknown> = {};
  let first: number | null = null;
  for (let width = 1150; width >= 1080; width -= 5) {
    await page.setViewportSize({ width, height: 800 });
    await still(page);
    const g = await gap();
    readings[width] = g;
    if (first === null && g.gapPx < 0 && !g.rowsApart) {
      first = width;
      await shot(page, `m2a-lens-bar-${width}`);
    }
  }
  await page.setViewportSize({ width: 1143, height: 800 });
  await still(page);
  await shot(page, 'm2a-lens-bar-1143');
  // Picture: the box keeps the longest words it can read, so it holds space after `true links in Truth only`.
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().setLens('picture'));
  await expect(page.getByTestId('comms-count')).toHaveText('COMMS · true links in Truth only');
  // The words' own extent (a Range over them: their span stretches to the grid cell its reserves size) against the cell.
  const reserve = await page.evaluate(() => {
    const box = document.querySelector('.comms-count')!.getBoundingClientRect();
    const extent = document.createRange();
    extent.selectNodeContents(document.querySelector('[data-testid="comms-count"]')!);
    const words = extent.getBoundingClientRect();
    return { boxPx: Math.round(box.width * 10) / 10, wordsPx: Math.round(words.width * 10) / 10, emptyPx: Math.round((box.width - words.width) * 10) / 10 };
  });
  await still(page);
  await shot(page, 'm2a-lens-bar-picture');
  console.log(`lens bar: ${JSON.stringify({ firstMeeting: first, readings, picture: reserve })}`);
});
