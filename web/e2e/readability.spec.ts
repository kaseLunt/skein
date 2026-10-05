import { type Page, expect, test } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GHOST_UNTRACKED, MARK } from '../src/scene/marks';
import { COLORS } from '../src/scene/palette';
import { LINK, VEHICLE, VEHICLE_STRIDE } from '../src/transport/frame';
import { type Rgb, contrast, luminance, parseHex } from '../src/ui/contrast';
import { unheldTracks } from '../src/ui/hudMath';
import { KEY } from '../src/ui/labelKeys';
import { LABEL_GAP_PX } from '../src/ui/labelSolver';
import { CLOCK_HZ, FIGURE_HZ, FIGURE_MS } from '../src/ui/rates';
import { bannerCovered, framesSettled, labelsOutside, symbolsUnder } from './frame';
import { holdNotices } from './notices';
import { decodePng } from './png';

/*
 * The readability checks of spec §9 that need the running app (opt-in; the readability auditor
 * runs them):  READABILITY=1 npx playwright test --grep @readability
 * Valley Watch, seed 1.
 * - The reference scenes: five ticks × five viewports (1366 × 768 and 1366 × 630: a laptop, design
 *   §3.2) × three camera setups. In each, the least space between any two labels and the pairs
 *   closer than `LABEL_GAP_PX` (rule 4: two pills edge to edge read as one), labels of alert
 *   priority or more that found no place, labels outside the visible stage or over the stage
 *   furniture (design §3.1), the smallest label type (rule 7) and the friendly-coloured pixels
 *   around one drone (rule 2); and the one-unheld scene.
 * - A jump's forced labels (M1.5b Task 10, R13): `]` to a handoff at the far tier, at each viewport, gated as the
 *   reference scenes are.
 * - The hidden-alert sweep: every 100 ticks over the whole run, with the label solver's cover
 *   fallback and without it; and in Truth, with the fallback, every untracked vehicle labeled or counted in the lens bar,
 *   and the untracked ghost's two sides read off the canvas (design §4.5).
 * - The rate at which changing figures change (rule 7), at the badge tier and the near tier.
 * - The classification banner at both edges, never covered, and every text drawn in IBM Plex (OD10;
 *   design §4.2), with the font bytes a session fetches from a cold cache (design §7).
 * - A card's density (M1.5b Task 12; notes §9 items 4 and 9): at least three facts per 100 px of its facts grid, its
 *   labels clear, and no symbol under a yielding instrument drawn at full opacity (CD2).
 * Screenshots, results.json and rates.json (rates-headed.json when run with --headed, at the
 * display's frame rate) go to web/captures/readability/, which git ignores.
 */

/** web/captures/readability/, resolved from this file whatever the working directory. */
const OUT = fileURLToPath(new URL('../captures/readability/', import.meta.url));
const RESULTS = join(OUT, 'results.json');
/**
 * 4,200 is the five-second tick, here reached by one seek from a fresh page, as the task captures
 * reach it (where the readability audit found two labels touching), rather than in steps.
 */
const TICKS = [600, 3100, 4200, 6000, 11000];
const VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1366, height: 768 },
  { width: 1366, height: 630 },
  { width: 1600, height: 900 },
  { width: 1920, height: 1080 },
];
const MODES = ['map', 'map-3x', '3d'] as const;
type Mode = (typeof MODES)[number];
/**
 * One wheel event of this delta about the stage centre: three's controls zoom by 1 / 0.95 for each
 * 100, so about 3×. Each scene records the scale it reached.
 */
const ZOOM_3X_WHEEL = -2150;
/**
 * The one-unheld scene's tick: T1.22, T010 on screen, is unheld from 2,596 to 2,604 (OD26;
 * docs/perf/m2a/unheld-scan.json).
 */
const ONE_UNHELD_TICK = 2600;
/** After a seek or a camera change: the camera's transition, then the labels' next text tick (`FIGURE_MS`). */
const SETTLE_MS = FIGURE_MS + 400;
/** The sweep's step, ticks. */
const SWEEP_STEP = 100;
/** The side of the crop about a drone, px. */
const CROP_PX = 28;
/**
 * A drone symbol keeps at least this many friendly-colored pixels within 14 px of its center: its
 * 2 px arch, always solid (handover is its NW badge, never a dash: TR1), and never a sub-pixel dot.
 */
const MIN_FRIENDLY_PX = 40;
/** A pixel is friendly-coloured within this RGB distance (8-bit channels) of the friendly token. */
const FRIENDLY_DISTANCE = 70;
const FRIENDLY = parseHex(COLORS.friendly);
/** The rate test's window of 16× playback, ms; the rates are the app's own (spec §9 rule 7): the clocks `CLOCK_HZ`, every other figure `FIGURE_HZ`. */
const RATE_WINDOW_MS = 5000;

interface Store {
  getState(): {
    session: { durationTicks: number } | null;
    curr: { tick: number; tracks: Float32Array; links: Float32Array; vehicles: Float32Array } | null;
    setLens(lens: 'picture' | 'truth' | 'view'): void;
    pause(): void;
    play(): void;
    setRate(ticksPerSecond: number): void;
    seek(tick: number): Promise<void>;
    select(s: { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number } | null): void;
  };
}
interface Marks {
  count: number;
  kind: Uint8Array;
  a: Float64Array;
  x: Float32Array;
  y: Float32Array;
  visible: Uint8Array;
  state: Uint8Array;
}
type Win = {
  __skeinStore: Store;
  __skeinMarks: Marks;
  __skeinLabelSwitches: { cover: boolean };
  /** The visible stage, px from the stage's top left (design §3.1). */
  __skeinStage: { left: number; top: number; right: number; bottom: number };
};

interface Scene {
  tick: number;
  viewport: string;
  mode: Mode;
  /** Metres per px on the map, at the focus in 3D (the scale bar's). */
  mpp: number;
  /** The zoom from the default framing, on the zoomed map. */
  zoom: number | null;
  tier: string;
  labels: number;
  leaders: number;
  overlaps: number;
  /** The least space between two labels' boxes, px: negative for an overlap, null for one label. */
  minGapPx: number | null;
  /** Pairs of labels closer than `LABEL_GAP_PX`, touching and overlapping ones included. */
  closePairs: number;
  hiddenHigh: number;
  minFontPx: number;
  friendlyPx: number | null;
  friendlyDrone: number | null;
  /** The drones the friendly measure set aside, each under a piece of the stage furniture or the docked list: recorded, never gated (L19). */
  friendlyCovered: Covered[];
  /** Labels outside the visible stage, and labels over the stage furniture (design §3.1). */
  outside: number;
  underChrome: number;
  /** Which labels those are, by key and text. */
  offStage: string[];
}

const sceneName = (s: { tick: number; viewport: string; mode: string }) => `${s.tick} ${s.viewport} ${s.mode}`;

/**
 * A drone the friendly measure set aside: the piece of the stage furniture over its crop (its test id, else its first
 * class), or the docked panel beside the visible stage (`list-slot`, `panel`), how far it stands from its nearest
 * neighbour, px, and whether it would have been the one measured.
 */
interface Covered {
  drone: number;
  piece: string;
  isolatedGap: number;
  pick: boolean;
}

/** Merge `entries` into results.json, so each test adds its part whichever ran before it. */
function record(entries: Record<string, unknown>): void {
  mkdirSync(OUT, { recursive: true });
  const prior = existsSync(RESULTS) ? (JSON.parse(readFileSync(RESULTS, 'utf8')) as Record<string, unknown>) : {};
  writeFileSync(RESULTS, JSON.stringify({ ...prior, ...entries }, null, 2));
}

/**
 * Open Valley Watch, seed 1, at `width × height`, framed by default and paused, at a fixed session start (M1.5c Task 5's
 * `?epoch=`): the strip's Zulu DTG then reads the same in every run, so two sweeps' screenshots and figures compare (M1.5c
 * Task 7a's concern 6).
 */
async function open(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  // No look-ahead: these scenes do not need it, and it would take a core.
  await page.goto('/?seed=1&lookahead=0&epoch=2026-09-30T13:59:50Z');
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().session !== null);
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().pause());
}

async function seek(page: Page, tick: number): Promise<void> {
  await page.evaluate((t) => (window as unknown as Win).__skeinStore.getState().seek(t), tick);
}

/** The scale bar's metres per px. */
async function mpp(page: Page): Promise<number> {
  return Number(await page.getByTestId('scale-bar').getAttribute('data-mpp'));
}

/**
 * Labels and leaders shown; overlapping label pairs, the least space between two labels and the
 * pairs closer than `LABEL_GAP_PX`, from the boxes the app placed; hidden alerts, the tier and the
 * smallest type, px.
 */
async function labelFacts(page: Page) {
  // Labels outside the visible stage or over the furniture, from the one copy of that check (pre-flight L9).
  const offStage = await labelsOutside(page);
  const facts = await page.evaluate((minGap) => {
    const els = Array.from(document.querySelectorAll<HTMLElement>('.label:not([hidden])'));
    const boxes = els.map((el) => el.getBoundingClientRect());
    let overlaps = 0;
    let closePairs = 0;
    let minGapPx: number | null = null;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) overlaps++;
        // How far apart the two are along the axis they are farthest apart on: 0 when they touch.
        const gap = Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom);
        if (gap < minGap) closePairs++;
        minGapPx = minGapPx === null ? gap : Math.min(minGapPx, gap);
      }
    }
    // Each label's own type and its lines'.
    const fonts = els.flatMap((el) => [el, ...Array.from(el.children)].map((e) => parseFloat(getComputedStyle(e).fontSize)));
    const leaders = Array.from(document.querySelectorAll<SVGLineElement>('.leaders line')).filter((l) => l.style.display !== 'none').length;
    const layer = document.querySelector<HTMLElement>('[data-testid="labels"]')!;
    return {
      labels: els.length,
      leaders,
      overlaps,
      minGapPx,
      closePairs,
      hiddenHigh: Number(layer.dataset.hiddenHigh ?? 0),
      tier: layer.dataset.tier ?? '',
      minFontPx: fonts.length ? Math.min(...fonts) : 0,
    };
  }, LABEL_GAP_PX);
  return {
    ...facts,
    outside: offStage.filter((s) => s.endsWith(' outside')).length,
    underChrome: offStage.filter((s) => s.endsWith(' under the furniture')).length,
    offStage,
  };
}

/**
 * Friendly-coloured pixels in a `CROP_PX` square about the most isolated visible drone whose crop
 * lies on the visible stage (`__skeinStage`), clear of the stage furniture (design §3.1), and that
 * drone (`pick`, null if none). A drone under a piece of the furniture, the scale bar's say, or the
 * zoom pair's or the chevron's, which never fade (CD2, R11), or under a docked panel, the list open
 * by default at the canvas's left (M1.5b Task 4) or a card, is no measure of its symbol's ink: the
 * crop would read the piece or the panel. Each one set aside is returned (`covered`), with what
 * covers it and whether it would have been the pick, to be recorded and never gated (pre-flight
 * L19; Task 3's ruling, extended to the list). The measured drone is never a covered one.
 */
async function friendlyPixels(page: Page): Promise<{ pick: { px: number; drone: number } | null; covered: Covered[] }> {
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const half = CROP_PX / 2;
  const { at, covered } = await page.evaluate(
    ({ w, h, half, drone }) => {
      const [m, v] = [(window as unknown as Win).__skeinMarks, (window as unknown as Win).__skeinStage];
      const s = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
      /** The docked panel over the canvas at `x` (stage px) and `y`, beside the visible stage: its test id. */
      const panelAt = (x: number, y: number) => {
        const hit = document.elementFromPoint(s.left + x, s.top + Math.min(Math.max(y, 0), h - 1))?.closest<HTMLElement>('[data-testid]');
        return hit?.dataset.testid ?? 'panel';
      };
      const chrome = [...document.querySelectorAll<HTMLElement>('[data-chrome]')]
        .map((e) => ({ name: e.dataset.testid ?? e.classList[0] ?? e.tagName.toLowerCase(), r: e.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.height > 0)
        .map(({ name, r }) => ({ name, l: r.left - s.left, t: r.top - s.top, r: r.right - s.left, b: r.bottom - s.top }));
      let best: { x: number; y: number; gap: number; id: number } | null = null;
      // The pick with no drone set aside, to tell whether a covered one would have been measured.
      let unfiltered: { gap: number; id: number } | null = null;
      const covered: { drone: number; piece: string; isolatedGap: number; pick: boolean }[] = [];
      for (let i = 0; i < m.count; i++) {
        if (m.kind[i] !== drone || !m.visible[i]) continue;
        if (m.x[i] < half || m.y[i] < half || m.x[i] > w - half || m.y[i] > h - half) continue;
        let gap = Infinity;
        for (let j = 0; j < m.count; j++) if (j !== i && m.visible[j]) gap = Math.min(gap, Math.hypot(m.x[j] - m.x[i], m.y[j] - m.y[i]));
        if (!unfiltered || gap > unfiltered.gap) unfiltered = { gap, id: m.a[i] };
        const [x0, y0, x1, y1] = [m.x[i] - half, m.y[i] - half, m.x[i] + half, m.y[i] + half];
        // Beside the visible stage, a docked panel covers the crop: the list at the left, a card at the right.
        const docked = x0 < v.left ? panelAt(v.left - 1, m.y[i]) : x1 > v.right ? panelAt(v.right + 1, m.y[i]) : null;
        const piece = docked ?? chrome.find((c) => x0 < c.r && x1 > c.l && y0 < c.b && y1 > c.t)?.name;
        if (piece) {
          covered.push({ drone: m.a[i], piece, isolatedGap: Math.round(gap * 10) / 10, pick: false });
          continue;
        }
        if (!best || gap > best.gap) best = { x: m.x[i], y: m.y[i], gap, id: m.a[i] };
      }
      for (const c of covered) c.pick = c.drone === unfiltered?.id;
      return { at: best, covered };
    },
    { w: stage.width, h: stage.height, half, drone: MARK.drone },
  );
  if (!at) return { pick: null, covered };
  const clip = { x: Math.round(stage.x + at.x) - half, y: Math.round(stage.y + at.y) - half, width: CROP_PX, height: CROP_PX };
  const img = decodePng(await page.screenshot({ clip }));
  const [fr, fg, fb] = [FRIENDLY.r * 255, FRIENDLY.g * 255, FRIENDLY.b * 255];
  let n = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    if (Math.hypot(img.data[i] - fr, img.data[i + 1] - fg, img.data[i + 2] - fb) < FRIENDLY_DISTANCE) n++;
  }
  return { pick: { px: n, drone: at.id }, covered };
}

/** FNV-1a over the bytes: equal hashes, equal pixels. */
function fnv1a(bytes: Uint8Array | Uint8ClampedArray): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193) >>> 0;
  return h.toString(16);
}

/** The browser's own decoding of `png`, hashed as `fnv1a` hashes: `decodePng` must read the same pixels. */
async function browserHash(page: Page, png: Buffer): Promise<string> {
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let h = 0x811c9dc5;
    for (let i = 0; i < data.length; i++) h = Math.imul(h ^ data[i], 0x01000193) >>> 0;
    return h.toString(16);
  }, png.toString('base64'));
}

test('@readability the reference scenes', async ({ page }) => {
  // An opt-in suite: five viewports, 75 scenes. 6.2 min at M1.5c's close-out with other sessions on the machine; loaded as
  // the hidden-alerts sweep's budget assumes (2.74×), 6.2 min × 2.74 × 1.6 = 27.2 min, inside the 33.3 min kept here.
  test.setTimeout(2_000_000);
  mkdirSync(OUT, { recursive: true });
  const scenes: Scene[] = [];
  let decoder: { node: string; browser: string } | null = null;
  for (const vp of VIEWPORTS) {
    for (const tick of TICKS) {
      // A fresh page frames the whole tile; each tick's three setups follow from there: the
      // default map, the map zoomed 3× about the stage centre, then 3D from that zoomed view.
      await open(page, vp.width, vp.height);
      await seek(page, tick);
      const framed = await mpp(page);
      for (const mode of MODES) {
        if (mode === 'map-3x') {
          const stage = (await page.getByTestId('stage').boundingBox())!;
          await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
          await page.mouse.wheel(0, ZOOM_3X_WHEEL);
        } else if (mode === '3d') {
          await page.keyboard.press('p');
        }
        await page.waitForTimeout(SETTLE_MS);
        const name = `valley-watch-${tick}-${vp.width}x${vp.height}-${mode}`;
        const shot = await page.screenshot({ path: join(OUT, `${name}.png`) });
        // Once: the decoder reads a whole screenshot exactly as the browser does.
        decoder ??= { node: fnv1a(decodePng(shot).data), browser: await browserHash(page, shot) };
        const facts = await labelFacts(page);
        const scale = await mpp(page);
        const friendly = mode === '3d' ? null : await friendlyPixels(page);
        const covered = friendly?.covered ?? [];
        // Recorded, never gated (L19): each scene's drones the measure set aside, and the piece over each.
        if (covered.length > 0) {
          const listed = covered.map((c) => `D${c.drone} under ${c.piece}${c.pick ? ' (the pick)' : ''}`).join(', ');
          test.info().annotations.push({ type: 'friendly-covered', description: `${tick} ${vp.width}x${vp.height} ${mode}: ${listed}` });
        }
        scenes.push({
          tick,
          viewport: `${vp.width}x${vp.height}`,
          mode,
          mpp: scale,
          zoom: mode === 'map-3x' ? framed / scale : null,
          ...facts,
          friendlyPx: friendly?.pick?.px ?? null,
          friendlyDrone: friendly?.pick?.drone ?? null,
          friendlyCovered: covered,
        });
      }
    }
  }

  // The one-unheld scene: exactly one unheld operator track, counted as the HUD counts it. Since
  // custodians keep station with their vehicles (M2a, OD17a), every operator track is held at the
  // five-second test's ticks, and an unheld track is rare and brief: this is tick 2,600, inside the
  // spell of T1.22 (T010 on screen) from 2,596 to 2,604, the longest on this seed (OD26;
  // docs/perf/m2a/unheld-scan.json).
  await open(page, 1600, 900);
  let pinned: { tick: number; track: string; custody: string; breakdown?: string | null; labels?: Awaited<ReturnType<typeof labelFacts>> } | null =
    null;
  const c = await page.evaluate(async (tick) => {
    const store = (window as unknown as Win).__skeinStore;
    await store.getState().seek(tick);
    const curr = store.getState().curr!;
    return { tracks: Array.from(curr.tracks), links: Array.from(curr.links) };
  }, ONE_UNHELD_TICK);
  const unheld = unheldTracks(Float32Array.from(c.tracks), Float32Array.from(c.links));
  if (unheld.length === 1) pinned = { tick: ONE_UNHELD_TICK, track: `T${unheld[0].origin}.${unheld[0].seq}`, custody: '' };
  await page.waitForTimeout(SETTLE_MS);
  await page.screenshot({ path: join(OUT, 'one-unheld.png') });
  if (pinned) {
    pinned.custody = await page.getByTestId('custody').innerText();
    // Why the figure is short, beside it: the unheld tracks and the vehicles no track stands for.
    pinned.breakdown = await page.getByTestId('custody-breakdown').textContent({ timeout: 1000 }).catch(() => null);
    pinned.labels = await labelFacts(page);
  }

  const map = scenes.filter((s) => s.mode !== '3d');
  const gaps = scenes.map((s) => s.minGapPx).filter((g): g is number => g !== null);
  const summary = {
    scenes: scenes.length,
    overlaps: scenes.reduce((a, s) => a + s.overlaps, 0),
    outside: scenes.reduce((a, s) => a + s.outside, 0),
    underChrome: scenes.reduce((a, s) => a + s.underChrome, 0),
    minGapPx: Math.min(...gaps),
    closePairs: scenes.reduce((a, s) => a + s.closePairs, 0),
    hiddenHigh: scenes.reduce((a, s) => a + s.hiddenHigh, 0),
    smallestFontPx: Math.min(...scenes.map((s) => s.minFontPx)),
    fewestFriendlyPx: Math.min(...map.map((s) => s.friendlyPx ?? Infinity)),
    // The drones the friendly measure set aside, under the furniture or the docked list (L19): recorded, never gated.
    friendlyCoveredScenes: scenes.flatMap((s) => s.friendlyCovered.map((c) => `${sceneName(s)}: D${c.drone} under ${c.piece}${c.pick ? ' (the pick)' : ''}`)),
    // How many, by what covers them, and how many of those would have been the pick.
    friendlyCoveredBy: Object.fromEntries(
      [...new Set(scenes.flatMap((s) => s.friendlyCovered.map((c) => c.piece)))].sort().map((piece) => {
        const all = scenes.flatMap((s) => s.friendlyCovered.filter((c) => c.piece === piece));
        return [piece, { drones: all.length, picks: all.filter((c) => c.pick).length }];
      }),
    ),
    fewestLabels: Math.min(...scenes.map((s) => s.labels)),
  };
  const measuredAt = new Date().toISOString();
  record({ summary, pinned, decoder, scenes, scenesMeasuredAt: measuredAt });
  console.log(JSON.stringify({ summary, pinned, decoder }));

  expect(decoder!.node, 'decodePng reads the pixels the browser decodes').toBe(decoder!.browser);
  expect(scenes).toHaveLength(TICKS.length * VIEWPORTS.length * MODES.length);
  // Not vacuous: every scene shows labels, and every map scene has a drone to measure.
  expect(scenes.filter((s) => s.labels === 0).map(sceneName)).toEqual([]);
  expect(map.filter((s) => s.friendlyPx === null).map(sceneName)).toEqual([]);
  // Rule 4: no two labels overlap in any reference scene, nor touch: every pair keeps at least
  // `LABEL_GAP_PX` of ground between them. And (D4) no alert is left without a place, after the
  // cover fallback. The one-unheld scene too.
  expect(scenes.filter((s) => s.overlaps > 0).map(sceneName)).toEqual([]);
  const close = scenes.filter((s) => s.closePairs > 0);
  expect(close.map((s) => `${sceneName(s)}: ${s.closePairs} closer than ${LABEL_GAP_PX} px, least ${s.minGapPx}`)).toEqual([]);
  expect(summary.minGapPx).toBeGreaterThanOrEqual(LABEL_GAP_PX);
  expect(scenes.filter((s) => s.hiddenHigh > 0).map(sceneName)).toEqual([]);
  // Every label inside the visible stage and clear of the stage furniture (design §3.1; build notes §9, item 4).
  expect(scenes.filter((s) => s.outside + s.underChrome > 0).map((s) => `${sceneName(s)}: ${s.outside} outside, ${s.underChrome} under the furniture (${s.offStage.join('; ')})`)).toEqual([]);
  expect(pinned?.labels?.closePairs, 'labels closer than the gap in the one-unheld scene').toBe(0);
  expect(pinned?.labels?.hiddenHigh, 'hidden alerts in the one-unheld scene').toBe(0);
  // Rule 7: nothing under 12 px.
  expect(summary.smallestFontPx).toBeGreaterThanOrEqual(12);
  // Rule 2: a drone's symbol stays visible at every map zoom.
  expect(map.filter((s) => s.friendlyPx! < MIN_FRIENDLY_PX).map(sceneName)).toEqual([]);
  expect(pinned, `exactly one unheld track at tick ${ONE_UNHELD_TICK}`).not.toBeNull();
  expect(pinned!.track).toBe('T1.22');
});

test("@readability a jump's named drones at the far tier: their forced labels and every other clear of one another, of the visible stage's edges and of its furniture, at every viewport (F34, R13)", async ({ page }) => {
  // An opt-in check: five viewports, a load and three seeks each.
  test.setTimeout(600_000);
  const jumps: (Awaited<ReturnType<typeof labelFacts>> & { viewport: string })[] = [];
  for (const vp of VIEWPORTS) {
    await open(page, vp.width, vp.height);
    // Simulated to T+05:10, so the handoff is in the log; then the far tier, where only the jump's naming labels a drone.
    await seek(page, 3100);
    const release = await holdNotices(page);
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await expect.poll(() => mpp(page), { timeout: 20_000 }).toBeGreaterThan(16);
    // `]` from the marked tick before seed 1's handoff of T004 from D7 to D38 at 1,012 (the jumps smoke test's premise).
    await seek(page, 969);
    await page.keyboard.press(']');
    for (const d of [38, 7]) await expect(page.locator(`.label:not([hidden])[data-key="${KEY.drone + d}"]`)).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(SETTLE_MS);
    await page.screenshot({ path: join(OUT, `valley-watch-jump-${vp.width}x${vp.height}.png`) });
    jumps.push({ viewport: `${vp.width}x${vp.height}`, ...(await labelFacts(page)) });
    await release();
  }
  record({ jumps });
  console.log(JSON.stringify({ jumps: jumps.map((j) => ({ viewport: j.viewport, labels: j.labels, tier: j.tier, minGapPx: j.minGapPx })) }));
  expect(jumps.filter((j) => j.tier !== 'far').map((j) => j.viewport), 'every jump scene at the far tier').toEqual([]);
  // Rule 4 and design §3.1, as the reference scenes gate them.
  expect(jumps.filter((j) => j.overlaps > 0 || j.closePairs > 0).map((j) => `${j.viewport}: ${j.overlaps} overlapping, ${j.closePairs} closer than ${LABEL_GAP_PX} px`)).toEqual([]);
  expect(jumps.filter((j) => j.hiddenHigh > 0).map((j) => j.viewport)).toEqual([]);
  expect(jumps.filter((j) => j.outside + j.underChrome > 0).map((j) => `${j.viewport}: ${j.offStage.join('; ')}`)).toEqual([]);
});

/**
 * In Truth (design §4.5): the vehicles no operator track holds (the display frame's holder −1), the labels reading
 * `NOT IN PICTURE`, the number the lens bar's count reads (0 when empty), and the lens bar's width.
 */
async function untrackedFacts(page: Page) {
  return page.evaluate(
    ({ stride, holder }) => {
      const vehicles = (window as unknown as Win).__skeinStore.getState().curr!.vehicles;
      let untracked = 0;
      for (let o = 0; o + stride <= vehicles.length; o += stride) if (vehicles[o + holder] < 0) untracked++;
      const labeled = Array.from(document.querySelectorAll<HTMLElement>('.label:not([hidden])')).filter((el) => el.querySelector('.l2')?.textContent === 'NOT IN PICTURE').length;
      const text = document.querySelector('[data-untracked-count]')?.textContent ?? '';
      const counted = text === '' ? 0 : Number(/^(\d+) not in picture$/.exec(text)?.[1] ?? NaN);
      const bar = document.querySelector('[data-testid="lens-bar"]')!.getBoundingClientRect().width;
      return { untracked, labeled, counted, text, bar };
    },
    { stride: VEHICLE_STRIDE, holder: VEHICLE.holderOrigin },
  );
}

/** How far from an untracked ghost's anchor its parts reach along each axis, px (design §4.5; `symbolGeometry`'s quatrefoil). */
const GHOST_READ = {
  /** The middle of the band inside the stroke, which the halo and the 30 % fill cover: lobe reach 9 − stroke 1.25 − 1. */
  band: 6.75,
  /** The stroke's center line: a lobe's center 4.6 + its radius 4.4. */
  stroke: 9,
  /** The middle of the halo outside the stroke: 9 + 1.25 + 1. */
  halo: 11.25,
  /** The ground beyond the halo (it ends at 12.25). */
  ground: 16,
};
/** A ghost read for its sides stands this far from any other mark and inside the visible stage, px. */
const GHOST_CLEAR_PX = 32;
/** Most ghosts read over the Truth pass: enough grounds, a bounded cost. */
const MAX_GHOSTS_READ = 40;

/**
 * The untracked ghosts' two sides as drawn, read off the canvas (Task 3's adjudication: in-shader mixes are linear,
 * framebuffer blends 8-bit sRGB, so the pixels are the measure): along each axis from each isolated untracked ghost, the
 * stroke against the halo outside it (its boundary against its surroundings, gated at 3:1 by the contrast-scope ruling),
 * against the band inside it (the 30 % fill over the halo: reported, not gated), and against the ground past the halo
 * (reported). An axis whose readings meet a label, a piece of the furniture or the visible stage's edge is left out.
 */
async function ghostSides(page: Page, limit: number) {
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const ghosts = await page.evaluate(
    ({ kind, bit, clear, reach }) => {
      const [m, v] = [(window as unknown as Win).__skeinMarks, (window as unknown as Win).__skeinStage];
      const s = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
      const boxes = [...document.querySelectorAll<HTMLElement>('.label:not([hidden]), [data-chrome]')]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => ({ l: r.left - s.left, t: r.top - s.top, r: r.right - s.left, b: r.bottom - s.top }));
      const out: { x: number; y: number; vehicle: number; axes: [number, number][] }[] = [];
      for (let i = 0; i < m.count; i++) {
        if (m.kind[i] !== kind || (m.state[i] & bit) === 0 || !m.visible[i]) continue;
        const [x, y] = [m.x[i], m.y[i]];
        if (x < v.left + clear || x > v.right - clear || y < v.top + clear || y > v.bottom - clear) continue;
        let near = false;
        for (let j = 0; j < m.count && !near; j++) near = j !== i && m.visible[j] === 1 && Math.hypot(m.x[j] - x, m.y[j] - y) < clear;
        if (near) continue;
        const axes = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]).filter(([ux, uy]) => {
          // The reach of the readings along this axis, a pixel either side.
          const [x0, x1] = [Math.min(x, x + ux * reach) - 1, Math.max(x, x + ux * reach) + 1];
          const [y0, y1] = [Math.min(y, y + uy * reach) - 1, Math.max(y, y + uy * reach) + 1];
          return !boxes.some((b) => x0 < b.r && x1 > b.l && y0 < b.b && y1 > b.t);
        });
        out.push({ x, y, vehicle: m.a[i], axes });
      }
      return out;
    },
    { kind: MARK.ghost, bit: GHOST_UNTRACKED, clear: GHOST_CLEAR_PX, reach: GHOST_READ.ground },
  );
  const readings: { vehicle: number; outer: number; band: number; ground: number; offInk: boolean }[] = [];
  const read = ghosts.filter((g) => g.axes.length > 0).slice(0, limit);
  for (const g of read) {
    const R = Math.ceil(GHOST_READ.ground) + 2;
    const [ox, oy] = [Math.floor(stage.x + g.x) - R, Math.floor(stage.y + g.y) - R];
    const img = decodePng(await page.screenshot({ clip: { x: ox, y: oy, width: 2 * R + 1, height: 2 * R + 1 } }));
    // The pixel holding the point `r` px from the anchor along (ux, uy): its whole width lies inside the part it reads.
    const at = (ux: number, uy: number, r: number): Rgb => {
      const i = ((Math.floor(stage.y + g.y + uy * r) - oy) * img.width + (Math.floor(stage.x + g.x + ux * r) - ox)) * 4;
      return { r: img.data[i] / 255, g: img.data[i + 1] / 255, b: img.data[i + 2] / 255 };
    };
    for (const [ux, uy] of g.axes) {
      const stroke = at(ux, uy, GHOST_READ.stroke);
      readings.push({
        vehicle: g.vehicle,
        outer: contrast(stroke, at(ux, uy, GHOST_READ.halo)),
        band: contrast(stroke, at(ux, uy, GHOST_READ.band)),
        ground: contrast(stroke, at(ux, uy, GHOST_READ.ground)),
        // Whether the stroke failed to read as the truth ink itself: then the readings are of something else.
        offInk: Math.abs(luminance(stroke) - luminance(parseHex(COLORS.truth))) > 0.02,
      });
    }
  }
  return { ghosts: read.length, readings };
}

test('@readability hidden alerts over the whole run, with the cover fallback and without', async ({ page }) => {
  // Three sweeps of the run: 7.0 min at M1.5c's close-out, in a suite of 15.2 min with other sessions on the machine. The
  // suite has taken up to 41.6 min on a machine loaded to about 99 % (M1.5c Task 11), 2.74× as long, so a loaded run keeps
  // the margin the other budgets keep: 7.0 min × 2.74 × 1.6 = 30.7 min, rounded up.
  test.setTimeout(1_900_000);
  /** Every `SWEEP_STEP` ticks from the first to the end, on a fresh page at 1600 × 900 on the default map, in `lens`. */
  const sweep = async (cover: boolean, lens: 'picture' | 'truth' = 'picture') => {
    await open(page, 1600, 900);
    await page.evaluate((on) => ((window as unknown as Win).__skeinLabelSwitches.cover = on), cover);
    if (lens === 'truth') {
      // The lens bar's count is Truth's alone.
      await expect(page.locator('[data-untracked-count]')).toHaveCount(0);
      await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().setLens('truth'));
      await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'truth');
    }
    const duration = await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().session!.durationTicks);
    const hiddenAt: Record<string, number> = {};
    const tiers = new Set<string>();
    let ticks = 0;
    let overlaps = 0;
    let closePairs = 0;
    let minGapPx: number | null = null;
    // Truth's: the ticks where the untracked vehicles are not all labeled or counted, the largest counts seen, the lens
    // bar's widths, and the ghosts' sides read off the canvas.
    const unaccounted: Record<string, string> = {};
    let maxUntracked = 0;
    let maxCounted = 0;
    const barWidths = new Set<number>();
    const sides: Awaited<ReturnType<typeof ghostSides>>['readings'] = [];
    let ghostsRead = 0;
    for (let t = SWEEP_STEP; t <= duration; t += SWEEP_STEP) {
      await seek(page, t);
      await page.waitForTimeout(SETTLE_MS);
      const f = await labelFacts(page);
      ticks++;
      overlaps += f.overlaps;
      closePairs += f.closePairs;
      if (f.minGapPx !== null) minGapPx = minGapPx === null ? f.minGapPx : Math.min(minGapPx, f.minGapPx);
      tiers.add(f.tier);
      if (f.hiddenHigh > 0) hiddenAt[t] = f.hiddenHigh;
      if (lens !== 'truth') continue;
      const u = await untrackedFacts(page);
      if (u.untracked !== u.labeled + u.counted) unaccounted[t] = `${u.untracked} untracked, ${u.labeled} labeled, '${u.text}'`;
      maxUntracked = Math.max(maxUntracked, u.untracked);
      maxCounted = Math.max(maxCounted, u.counted);
      barWidths.add(u.bar);
      if (u.untracked > 0 && ghostsRead < MAX_GHOSTS_READ) {
        const read = await ghostSides(page, MAX_GHOSTS_READ - ghostsRead);
        ghostsRead += read.ghosts;
        sides.push(...read.readings);
      }
    }
    const counts = Object.values(hiddenAt);
    const range = (xs: number[]) => (xs.length ? [Math.min(...xs), Math.max(...xs)].map((x) => Math.round(x * 100) / 100) : null);
    return {
      cover,
      lens,
      from: SWEEP_STEP,
      to: duration,
      ticks,
      ticksWithHidden: counts.length,
      totalHidden: counts.reduce((a, b) => a + b, 0),
      hiddenAt,
      overlaps,
      closePairs,
      minGapPx,
      tiers: [...tiers],
      ...(lens === 'truth' && {
        unaccounted,
        maxUntracked,
        maxCounted,
        barWidths: [...barWidths],
        ghostSides: {
          ghosts: ghostsRead,
          vehicles: new Set(sides.map((r) => r.vehicle)).size,
          axes: sides.length,
          offInk: sides.filter((r) => r.offInk).length,
          // The stroke against the halo outside it (gated), the band inside it and the ground past the halo (reported).
          outer: range(sides.filter((r) => !r.offInk).map((r) => r.outer)),
          band: range(sides.filter((r) => !r.offInk).map((r) => r.band)),
          ground: range(sides.filter((r) => !r.offInk).map((r) => r.ground)),
        },
      }),
    };
  };
  // Truth first, checked at once: a vehicle neither labeled nor counted fails in minutes, not after both picture sweeps.
  const truth = await sweep(true, 'truth');
  record({ truthSweep: { viewport: '1600x900', mode: 'map', step: SWEEP_STEP, ...truth, measuredAt: new Date().toISOString() } });
  console.log(JSON.stringify({ truth }));
  // In Truth (design §4.5; build notes §9 item 4): at every sampled tick each untracked vehicle is labeled NOT IN PICTURE or
  // counted in the lens bar, and an untracked ghost is never a hidden alert (`countsHidden`): no alert hides there either.
  expect(truth.ticks).toBe(Math.floor(truth.to / SWEEP_STEP));
  expect(truth.unaccounted).toEqual({});
  expect(truth.hiddenAt, 'hidden alerts in Truth').toEqual({});
  expect(truth.overlaps, 'overlapping labels in Truth').toBe(0);
  expect(truth.closePairs, `labels closer than ${LABEL_GAP_PX} px in Truth`).toBe(0);
  // Not vacuous: untracked vehicles were on the run, and some were counted rather than labeled (out of the visible stage).
  expect(truth.maxUntracked).toBeGreaterThan(0);
  expect(truth.maxCounted).toBeGreaterThan(0);
  // The count's box keeps the width of its longest text, so the lens bar never resizes with its words (Review Focus 3).
  expect(truth.barWidths).toHaveLength(1);
  // The untracked ghost's boundary: its stroke reaches 3:1 against the halo outside it, on every ground it was read over
  // (the contrast-scope ruling). The band inside and the ground beyond are recorded, not gated.
  const sides = truth.ghostSides!;
  expect(sides.axes, 'untracked ghost axes read').toBeGreaterThanOrEqual(8);
  expect(sides.offInk, 'axes whose stroke did not read as the truth ink').toBe(0);
  expect(sides.outer![0]).toBeGreaterThanOrEqual(3);

  const on = await sweep(true);
  const off = await sweep(false);
  record({ sweep: { viewport: '1600x900', mode: 'map', step: SWEEP_STEP, on, off, measuredAt: new Date().toISOString() } });
  console.log(JSON.stringify({ on, off }));

  expect(on.ticks).toBe(Math.floor(on.to / SWEEP_STEP));
  expect(off.ticks).toBe(on.ticks);
  expect(on.overlaps, 'overlapping labels in the sweep').toBe(0);
  expect(on.closePairs, `labels closer than ${LABEL_GAP_PX} px in the sweep`).toBe(0);
  // The switch works: without the fallback, alerts hide on this seed (10 at 9 ticks when measured).
  // That is what makes the zero below mean something: the same sweep finds hidden alerts when there
  // are any to find.
  expect(off.totalHidden, 'hidden alerts with the fallback switched off').toBeGreaterThan(0);
  // Measured: with the fallback no alert hides at any tick of the sweep.
  expect(on.hiddenAt).toEqual({});
});

/**
 * Play at 16× for `RATE_WINDOW_MS` and count every change of text: the HUD's clock and the
 * timeline's, the HUD's other figures, and each label by its key. Read whenever the page's text, a
 * label's key or whether it shows changes (a mutation observer), not once a display frame: a
 * page drawing few frames would otherwise see fewer changes than it shows.
 */
async function countChanges(page: Page) {
  return page.evaluate(async (windowMs) => {
    const store = (window as unknown as Win).__skeinStore;
    const counts: Record<string, number> = {};
    const last = new Map<string, string>();
    const figures: [string, string][] = [
      ['clock:hud', '[data-testid="clock"]'],
      ['clock:timeline', '.timeline .clock'],
      ['figure:custody', '[data-testid="custody"]'],
      ['figure:custody-breakdown', '[data-testid="custody-breakdown"]'],
      ['figure:fleet', '[data-testid="fleet"]'],
      ['figure:message-rate', '[data-testid="message-rate"]'],
    ];
    let reads = 0;
    const sample = () => {
      reads++;
      const seen: [string, string][] = [];
      for (const [k, sel] of figures) {
        const el = document.querySelector(sel);
        if (el) seen.push([k, el.textContent ?? '']);
      }
      document.querySelectorAll<HTMLElement>('.label:not([hidden])').forEach((el) => seen.push([`label:${el.dataset.key}`, el.textContent ?? '']));
      for (const [k, text] of seen) {
        if (last.has(k) && last.get(k) !== text) counts[k] = (counts[k] ?? 0) + 1;
        last.set(k, text);
      }
    };
    const s = store.getState();
    const startTick = s.curr!.tick;
    sample();
    const observer = new MutationObserver(sample);
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-key', 'hidden'] });
    let frames = 0;
    const counting = () => {
      frames++;
      frame = requestAnimationFrame(counting);
    };
    let frame = requestAnimationFrame(counting);
    s.setRate(160);
    s.play();
    await new Promise((resolve) => setTimeout(resolve, windowMs));
    cancelAnimationFrame(frame);
    observer.disconnect();
    s.pause();
    const labels = Array.from(last.keys()).filter((k) => k.startsWith('label:')).length;
    return { startTick, endTick: store.getState().curr!.tick, frames, reads, labelsSeen: labels, counts };
  }, RATE_WINDOW_MS);
}

test('@readability changing figures update at a limited rate', async ({ page, headless }) => {
  test.setTimeout(180_000);
  await open(page, 1600, 900);
  await seek(page, 3000);
  await page.waitForTimeout(SETTLE_MS);
  const layer = page.getByTestId('labels');
  // The default framing is the middle tier, where drones not holding custody are badged ("6 SEARCHING").
  await expect(layer).toHaveAttribute('data-tier', 'mid');
  const midMpp = await mpp(page);
  const mid = await countChanges(page);

  // The near tier, where every drone label carries its altitude: wheel in about the first custodian.
  const at = await page.evaluate(
    ({ drone, link }) => {
      const s = (window as unknown as Win).__skeinStore.getState();
      const m = (window as unknown as Win).__skeinMarks;
      const id = s.curr!.links[link];
      for (let i = 0; i < m.count; i++) if (m.kind[i] === drone && m.a[i] === id) return { x: m.x[i], y: m.y[i] };
      return null;
    },
    { drone: MARK.drone, link: LINK.drone },
  );
  const stage = (await page.getByTestId('stage').boundingBox())!;
  await page.mouse.move(stage.x + (at?.x ?? stage.width / 2), stage.y + (at?.y ?? stage.height / 2));
  for (let i = 0; i < 60 && (await layer.getAttribute('data-tier')) !== 'near'; i++) {
    await page.mouse.wheel(0, -200);
    await page.waitForTimeout(50);
  }
  await page.waitForTimeout(SETTLE_MS);
  await expect(layer).toHaveAttribute('data-tier', 'near');
  const nearMpp = await mpp(page);
  const near = await countChanges(page);

  /** Each tier's counts by kind: the most changes of any one, and how many changed at all. */
  const kinds = (counts: Record<string, number>) => {
    const of = (test: (k: string) => boolean) => {
      const n = Object.entries(counts).filter(([k]) => test(k));
      return { changed: n.length, most: Math.max(0, ...n.map(([, c]) => c)) };
    };
    const badge = (k: string) => k.startsWith('label:') && Number(k.slice(6)) >= KEY.badge && Number(k.slice(6)) < KEY.area;
    return {
      clocks: of((k) => k.startsWith('clock:')),
      figures: of((k) => k.startsWith('figure:')),
      labels: of((k) => k.startsWith('label:') && !badge(k)),
      badges: of(badge),
    };
  };
  const limits = { windowMs: RATE_WINDOW_MS, clocks: CLOCK_HZ * (RATE_WINDOW_MS / 1000) + 1, others: FIGURE_HZ * (RATE_WINDOW_MS / 1000) + 1 };
  const tiers = [
    { tier: 'mid', mpp: midMpp, ...mid, byKind: kinds(mid.counts) },
    { tier: 'near', mpp: nearMpp, ...near, byKind: kinds(near.counts) },
  ];
  // Headless Chromium draws in software, a few frames a second at 16×; headed, at the display's
  // rate. Each run keeps its own file.
  mkdirSync(OUT, { recursive: true });
  const out = join(OUT, headless ? 'rates.json' : 'rates-headed.json');
  writeFileSync(out, JSON.stringify({ headless, limits, tiers, measuredAt: new Date().toISOString() }, null, 2));
  console.log(JSON.stringify({ limits, tiers: tiers.map((t) => ({ tier: t.tier, ticks: t.endTick - t.startTick, frames: t.frames, reads: t.reads, byKind: t.byKind })) }));

  // Not vacuous: a HUD figure other than the clocks changed in one window at least (whether the
  // counts or the message rate, to a tenth, change within 5 s depends on the run), and at each
  // tier the clocks and a label or a badge changed.
  expect(tiers.some((t) => t.byKind.figures.changed > 0), 'a HUD figure other than the clocks changed').toBe(true);
  for (const t of tiers) {
    expect(t.byKind.clocks.changed, `${t.tier}: the clocks changed`).toBeGreaterThan(0);
    expect(t.byKind.labels.changed + t.byKind.badges.changed, `${t.tier}: a label or badge changed`).toBeGreaterThan(0);
    // Spec §9 rule 7 (D4): the clocks at most 4 Hz; every other HUD figure, label and badge at most
    // FIGURE_HZ, once a second (over the window, with one change of slack).
    for (const [k, n] of Object.entries(t.counts)) {
      expect(n, `${t.tier} ${k}`).toBeLessThanOrEqual(k.startsWith('clock:') ? limits.clocks : limits.others);
    }
  }
});

/** Every font file the page has fetched so far: its bytes on the wire and its body, from resource timing. */
async function fontsFetched(page: Page): Promise<{ files: string[]; transferBytes: number; bodyBytes: number }> {
  return page.evaluate(() => {
    const fonts = (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter((r) => r.name.endsWith('.woff2'));
    return {
      files: fonts.map((r) => r.name.slice(r.name.lastIndexOf('/') + 1)),
      transferBytes: fonts.reduce((n, r) => n + r.transferSize, 0),
      bodyBytes: fonts.reduce((n, r) => n + r.encodedBodySize, 0),
    };
  });
}

test('@readability the banner at both edges, never covered, and every text drawn in IBM Plex (OD10; design §4.2)', async ({ page }) => {
  // About 19 s here: two viewports, three states each, a CDP call per text node. Opt-in, so no CI factor.
  test.setTimeout(300_000);
  type State = { banner: string[]; nodes: number; outside: string[] };
  const results: Record<string, Record<string, State>> = {};
  let fonts: Awaited<ReturnType<typeof fontsFetched>> | null = null;
  for (const vp of [
    { width: 1600, height: 900 },
    { width: 1366, height: 630 },
  ]) {
    await open(page, vp.width, vp.height);
    await seek(page, 3100);
    await page.waitForTimeout(SETTLE_MS);
    const check = async (): Promise<State> => {
      // The marking's words, colours, height and tooltip at each edge (build notes §9, item 2), then where it is covered.
      const banner = await page.evaluate(() =>
        ['top', 'bottom'].flatMap((edge) => {
          const el = document.querySelector<HTMLElement>(`[data-testid="banner-${edge}"]`)!;
          const [r, style] = [el.getBoundingClientRect(), getComputedStyle(el)];
          const faults = el.textContent === 'UNCLASSIFIED // EXERCISE — SIMULATED DATA' ? [] : [`${edge}: text`];
          if (style.backgroundColor !== 'rgb(0, 122, 51)' || style.color !== 'rgb(255, 255, 255)' || r.height !== 20) faults.push(`${edge}: style`);
          if (el.title !== 'Simulation on public data · no classified information · independent project') faults.push(`${edge}: tooltip`);
          return faults;
        }),
      );
      banner.push(...(await bannerCovered(page)));
      // Every element that holds text, and the faces the browser drew it in (build notes §6: the runtime check).
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      type DomNode = { nodeId: number; nodeType: number; nodeValue?: string; children?: DomNode[] };
      const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
      const parents = new Set<number>();
      const walk = (n: DomNode, parent: number): void => {
        if (n.nodeType === 3 && (n.nodeValue ?? '').trim() !== '') parents.add(parent);
        for (const c of n.children ?? []) walk(c, n.nodeId);
      };
      walk(root as DomNode, root.nodeId);
      const outside: string[] = [];
      for (const nodeId of parents) {
        for (const f of (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts) if (!f.familyName.startsWith('IBM Plex')) outside.push(`${nodeId}: ${f.familyName}`);
      }
      await cdp.detach();
      return { banner, nodes: parents.size, outside };
    };
    const states: Record<string, State> = { map: await check() };
    const id = await page.evaluate(() => {
      const s = (window as unknown as { __skeinStore: { getState(): { curr: { links: Float32Array } | null; select(x: { kind: 'drone'; id: number }): void } } }).__skeinStore.getState();
      const d = s.curr!.links[0];
      s.select({ kind: 'drone', id: d });
      return d;
    });
    await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', `drone:${id}`);
    await page.waitForTimeout(SETTLE_MS);
    states.card = await check();
    await page.keyboard.press('?');
    await expect(page.getByTestId('keys')).toBeVisible();
    states.keys = await check();
    await page.keyboard.press('?');
    results[`${vp.width}x${vp.height}`] = states;
    // The font bytes a session fetches, a card and the keys list shown (design §7: about 120 KB, est.; ≤ 250 KB), read
    // before the page is opened again: this test's browser context is new, so the first page met a cold cache
    // (pre-flight M10). The bytes on the wire, and the files' bodies.
    fonts ??= await fontsFetched(page);
  }
  record({ bannerAndFonts: results, fontsFetched: fonts, fontsFetchedBytes: fonts!.transferBytes });
  console.log(JSON.stringify({ fontsFetchedBytes: fonts!.transferBytes, fonts }));
  for (const [vp, states] of Object.entries(results)) {
    for (const [state, r] of Object.entries(states)) expect({ banner: r.banner, outside: r.outside, read: r.nodes > 20 }, `${vp} ${state}`).toEqual({ banner: [], outside: [], read: true });
  }
  // Fetched over the network, not from a cache (each file's bytes on the wire at least its body), and within the budget.
  expect(fonts!.bodyBytes).toBeGreaterThan(0);
  expect(fonts!.transferBytes).toBeGreaterThanOrEqual(fonts!.bodyBytes);
  expect(fonts!.transferBytes).toBeLessThanOrEqual(250_000);
});

test('@readability a card holds at least three facts per 100 px of its facts grid; its labels keep clear; no symbol stands under an opaque instrument (notes §9 items 4, 9; CD2)', async ({ page }) => {
  // (est.) 30 s here: two viewports, a drone and a track card each, each settled. Opt-in, so no CI factor.
  test.setTimeout(300_000);
  const poll = { timeout: 20_000 };
  const [density, underOpaque, underControls]: Record<string, number>[] = [{}, {}, {}];
  // Symbols under a yielding instrument drawn at full opacity: CD2 says none (gated); the zoom pair and the chevron
  // never fade, so theirs are recorded only (L19).
  const opaque = async () => {
    let n = 0;
    for (const el of await page.locator('[data-yield]').all()) if ((await el.getAttribute('data-over')) === '0') n += await symbolsUnder(page, el);
    return n;
  };
  for (const vp of [
    { width: 1600, height: 900 },
    { width: 1366, height: 768 },
  ]) {
    await open(page, vp.width, vp.height);
    await seek(page, 3100);
    for (const kind of ['drone', 'track'] as const) {
      const scene = `${vp.width}x${vp.height} ${kind}`;
      await page.evaluate(
        ({ k, link }) => {
          const s = (window as unknown as Win).__skeinStore.getState();
          const l = s.curr!.links;
          s.select(k === 'drone' ? { kind: 'drone', id: l[link.drone] } : { kind: 'track', origin: l[link.origin], seq: l[link.seq] });
        },
        { k: kind, link: LINK },
      );
      await expect(page.getByTestId('panel').locator('[data-fact]').first()).toBeVisible(poll);
      await framesSettled(page);
      // Density over the facts grid's height (notes §9 item 9; departure R18): over the whole card it would count the
      // sections too, which no layout of the facts could pass; over the grid it fails a one-column layout.
      const { facts, height } = await page.evaluate(() => {
        const grid = document.querySelector('[data-testid="panel"] [data-testid="facts"]')!;
        return { facts: grid.querySelectorAll('[data-fact]').length, height: grid.getBoundingClientRect().height };
      });
      density[scene] = (100 * facts) / height;
      await expect.poll(async () => ((f) => f.outside + f.underChrome)(await labelFacts(page)), poll).toBe(0);
      await expect.poll(opaque, poll).toBe(0);
      underOpaque[scene] = await opaque();
      const chevron = page.getByTestId('offscreen-chevron');
      underControls[scene] = (await symbolsUnder(page, page.locator('.zoom'))) + ((await chevron.isVisible()) ? await symbolsUnder(page, chevron) : 0);
    }
  }
  record({ cardFactsPer100px: density, symbolsUnderOpaqueChrome: underOpaque, symbolsUnderControls: underControls });
  console.log(JSON.stringify({ cardFactsPer100px: density, symbolsUnderOpaqueChrome: underOpaque, symbolsUnderControls: underControls }));
  for (const [scene, d] of Object.entries(density)) expect(d, scene).toBeGreaterThanOrEqual(3);
});

test('@readability the slot maps as drawn: each live condition changes its sprite inside its slot and nowhere else (notes §9 item 1)', async ({ page }) => {
  // 0.3 s here (timed: 305, 287 and 296 ms, three local runs): one load, the atlas built once in the page. Opt-in, so no CI
  // factor.
  test.setTimeout(120_000);
  await open(page, 1600, 900);
  const sprites = await page.evaluate(() => (window as unknown as { __skeinSlotSprites: () => Promise<{ name: string; inside: number; outside: number }[]> }).__skeinSlotSprites());
  record({ slotSprites: sprites });
  // Every live atlas condition with a base: the drone's custody, idle and handover; the track's held, needs attention and
  // high; the untracked ghost. Exact, so a condition the maps lose fails here.
  expect(sprites.map((s) => s.name)).toHaveLength(7);
  for (const s of sprites) {
    expect(s.inside, s.name).toBeGreaterThan(8);
    expect(s.outside, s.name).toBe(0);
  }
});
