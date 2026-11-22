import { type Page, expect, test } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lensTagGrounds, mapGrounds } from '../src/mapGrounds';
import { LINE_PX } from '../src/scene/lineWidths';
import { GHOST_UNTRACKED, MARK, TRACK_HELD } from '../src/scene/marks';
import { COLORS, HALO_ALPHA } from '../src/scene/palette';
import { BOX_PX, EXTENTS, archPoints } from '../src/scene/symbolGeometry';
import { ACTIVITY_CODE, LINK, VEHICLE, VEHICLE_STRIDE } from '../src/transport/frame';
import { type Rgb, contrast, luminance, over, parseHex } from '../src/ui/contrast';
import { REFERENCE_DISPLAYS, capHeightPx, charHeightPx, luvDifference, pitchMm, visualAngleArcmin, yuvDifference } from '../src/ui/hfe';
import { unheldTracks } from '../src/ui/hudMath';
import { KEY, KEY_SPAN } from '../src/ui/labelKeys';
import { LABEL_GAP_PX } from '../src/ui/labelSolver';
import { CLOCK_HZ, FIGURE_HZ, FIGURE_MS } from '../src/ui/rates';
import { bannerCovered, framesSettled, labelsOutside, symbolsUnder } from './frame';
import { holdNotices } from './notices';
import { decodePng } from './png';

/*
 * The readability checks of spec §9 that need the running app (opt-in; the readability auditor
 * runs them):  READABILITY=1 npx playwright test --grep @readability
 * Valley Watch, seed 1, unless a check names another world.
 * - The reference scenes: five ticks × five viewports (1366 × 768 and 1366 × 630: a laptop, design
 *   §3.2) × three camera setups, and five contested scenes (`CONTESTED`: Cut Off at its cut in
 *   Picture and in Truth with the Comms layer, Far Valleys before its mast rises, and M2b's Valley Watch Contested at
 *   its jamming window in Picture and in Truth with the Comms layer) at the same viewports and setups. In each, the least space between any two labels and the pairs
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
 * - The Imagery scenes (M1.5d Task 5; notes §9 item 7): three ticks × three viewports × three camera setups over the
 *   drape with the MGRS grid on, gated as the reference scenes are, and every isolated drone's edge read off the canvas
 *   (`symbolSides`, the untracked ghost's reader generalized).
 * - MIL-STD-1472H, measured (M1.5c's carry): a conformance table in results.json (`mil1472h`), reported; one pair gated, the
 *   attention words on a label's pill at 6:1 (Q21 item 4).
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
 * The contested reference scenes (M2a Task 13; M2b adds the last two), each opened by a query of `open`'s form at the same fixed session start and
 * gated as the 75 are, at each viewport and camera setup, in Relief: Cut Off at T+06:00, a minute into its cut, in Picture
 * and in Truth with the Comms layer on (the drone ghosts' labels judged against the group's by the one solver); and Far
 * Valleys 10 s before its mast rises (`beforeRaiseS`, the tick read from the scenario's `mast.up_at_s`, as the smoke test reads
 * it: Task 13 review m-5), its whole team silent near the launch island. Far Valleys' zoomed setup zooms about that team
 * (`zoomOn`), which a zoom about the stage centre would leave off the stage. Valley Watch Contested is read at T+07:00
 * (tick 4,200), in Picture and in Truth with the Comms layer, where the measured interference region is not drawn.
 */
const CONTESTED: readonly { world: string; query: string; tick?: number; beforeRaiseS?: number; zoomOn: 'centre' | 'silent' }[] = [
  { world: 'cut-off-picture', query: 'scenario=/cut-off.json&seed=1', tick: 3600, zoomOn: 'centre' },
  { world: 'cut-off-truth-comms', query: 'scenario=/cut-off.json&seed=1&lens=truth&comms=1', tick: 3600, zoomOn: 'centre' },
  { world: 'far-valleys', query: 'scenario=/far-valleys.json&seed=1', beforeRaiseS: 10, zoomOn: 'silent' },
  { world: 'vw-contested-picture', query: 'scenario=/valley-watch-contested.json&seed=1', tick: 4200, zoomOn: 'centre' },
  { world: 'vw-contested-truth-comms', query: 'scenario=/valley-watch-contested.json&seed=1&lens=truth&comms=1', tick: 4200, zoomOn: 'centre' },
];
/**
 * One wheel event of this delta about the stage centre: three's controls zoom by 1 / 0.95 for each
 * 100, so about 3×. Each scene records the scale it reached.
 */
const ZOOM_3X_WHEEL = -2150;
/**
 * The one-unheld scene's tick: T1.13, T006 on screen, is unheld at 760, the tick it is confirmed,
 * before the station hears its custodians: the first sampled tick with exactly one unheld track
 * (re-pinned for the station's links, U6; docs/perf/m2a-ui/unheld-scan.md).
 */
const ONE_UNHELD_TICK = 760;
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
    session: { durationTicks: number; tickHz: number; scenario: { mast?: { up_at_s: number } } } | null;
    curr: { tick: number; tracks: Float32Array; links: Float32Array; vehicles: Float32Array; contact: Float32Array } | null;
    lens: 'picture' | 'truth' | 'view';
    setLens(lens: 'picture' | 'truth' | 'view'): void;
    pause(): void;
    play(): void;
    setRate(ticksPerSecond: number): void;
    seek(tick: number): Promise<void>;
    select(s: { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number } | null): void;
    /** The basemap asked for (design §4.4 F14): Imagery loads the drape on the first switch. */
    setBasemap(b: 'relief' | 'imagery'): void;
    /** The drape, once loaded; null before and on a terrain with none. */
    imagery: object | null;
    layers: Record<string, boolean>;
    toggleLayer(id: string): void;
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
  /** The atlas cell drawn, which indexes `EXTENTS`. */
  cell: Uint8Array;
}
type Win = {
  __skeinStore: Store;
  __skeinMarks: Marks;
  __skeinLabelSwitches: { cover: boolean };
  /** The visible stage, px from the stage's top left (design §3.1). */
  __skeinStage: { left: number; top: number; right: number; bottom: number };
  /** What the scene drew last: 1 while the terrain draws the drape; the MGRS grid's segments (M1.5d Tasks 3 and 4). */
  __skeinSceneStats: { imageryOn: number; gridSegments: number };
};

interface Scene {
  /** M2a's contested scenes name their world and lens (`CONTESTED`); Valley Watch's 75 name none. */
  world?: string;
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

const sceneName = (s: { world?: string; tick: number; viewport: string; mode: string }) => `${s.world ? `${s.world} ` : ''}${s.tick} ${s.viewport} ${s.mode}`;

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
 * Open Valley Watch, seed 1 (or the world `query` names: M2a's contested scenes), at `width × height`, framed by default and
 * paused, at a fixed session start (M1.5c Task 5's `?epoch=`): the strip's Zulu DTG then reads the same in every run, so two
 * sweeps' screenshots and figures compare (M1.5c Task 7a's concern 6).
 */
async function open(page: Page, width: number, height: number, query = 'seed=1'): Promise<void> {
  await page.setViewportSize({ width, height });
  // No look-ahead: these scenes do not need it, and it would take a core.
  await page.goto(`/?${query}&lookahead=0&epoch=2026-09-30T13:59:50Z`);
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().session !== null);
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().pause());
}

/** Where the silent drones' marks stand on the stage, their middle, px from its top left; null with none drawn. */
async function silentCentre(page: Page): Promise<{ x: number; y: number } | null> {
  return page.evaluate((kind) => {
    const w = window as unknown as Win;
    const [m, c] = [w.__skeinMarks, w.__skeinStore.getState().curr!.contact];
    const silent = new Set<number>();
    for (let o = 0; o < c.length; o += 7) if (c[o + 1] === 1) silent.add(c[o]);
    let [x, y, n] = [0, 0, 0];
    for (let i = 0; i < m.count; i++) {
      if (m.kind[i] !== kind || !m.visible[i] || !silent.has(m.a[i])) continue;
      [x, y, n] = [x + m.x[i], y + m.y[i], n + 1];
    }
    return n > 0 ? { x: x / n, y: y / n } : null;
  }, MARK.drone);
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
  // An opt-in suite: five viewports, 75 scenes, and the 75 contested ones (M2a's 45 and M2b's 30), 150 in all. 6.2 min for
  // the 75 at M1.5c's close-out with other sessions on the machine; 9.3 min for the 120 at M2a Task 13, the machine otherwise
  // quiet (15 more page loads, Cut Off's seeking 3600 ticks each); 12.2 min for the 150 in the M2b web review lane's run at
  // 2ddce4c, the machine quiet (30 more page loads, Valley Watch Contested's seeking 4,200 ticks each), of the 27.0 min its
  // eleven tests took, from the run's start to this test's `scenesMeasuredAt`. Loaded as the hidden-alerts sweep's budget
  // assumes (2.74×), 12.2 min × 2.74 × 1.6 = 53.5 min: past the 41 min the 120 were given, so 54 min is kept here.
  test.setTimeout(3_240_000);
  mkdirSync(OUT, { recursive: true });
  const scenes: Scene[] = [];
  let decoder: { node: string; browser: string } | null = null;
  /**
   * A fresh page's three setups at `tick`: the default map, the map zoomed 3× about the stage centre (or, for a contested
   * scene that asks, about its silent drones), then 3D from that zoomed view, each measured and recorded.
   */
  const setups = async (vp: { width: number; height: number }, tick: number, contested?: (typeof CONTESTED)[number]) => {
    const framed = await mpp(page);
    for (const mode of MODES) {
      if (mode === 'map-3x') {
        const stage = (await page.getByTestId('stage').boundingBox())!;
        const at = contested?.zoomOn === 'silent' ? await silentCentre(page) : null;
        await page.mouse.move(stage.x + (at?.x ?? stage.width / 2), stage.y + (at?.y ?? stage.height / 2));
        await page.mouse.wheel(0, ZOOM_3X_WHEEL);
      } else if (mode === '3d') {
        await page.keyboard.press('p');
      }
      await page.waitForTimeout(SETTLE_MS);
      const name = `${contested?.world ?? 'valley-watch'}-${tick}-${vp.width}x${vp.height}-${mode}`;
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
        test.info().annotations.push({ type: 'friendly-covered', description: `${contested ? `${contested.world} ` : ''}${tick} ${vp.width}x${vp.height} ${mode}: ${listed}` });
      }
      scenes.push({
        ...(contested ? { world: contested.world } : {}),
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
  };
  for (const vp of VIEWPORTS) {
    for (const tick of TICKS) {
      // A fresh page frames the whole tile; each tick's three setups follow from there.
      await open(page, vp.width, vp.height);
      await seek(page, tick);
      await setups(vp, tick);
    }
  }
  // M2a's contested scenes (Task 13): each world at its tick, landed, its URL flags applied (Truth, the Comms layer), then the
  // same three setups at each viewport.
  for (const vp of VIEWPORTS) {
    for (const contested of CONTESTED) {
      await open(page, vp.width, vp.height, contested.query);
      if (contested.query.includes('lens=truth')) {
        await page.waitForFunction(() => {
          const s = (window as unknown as Win).__skeinStore.getState();
          return s.lens === 'truth' && s.layers.comms;
        });
      }
      // Its tick: stated, or the scenario's raise less `beforeRaiseS`.
      const tick =
        contested.tick ??
        (await page.evaluate((before) => {
          const session = (window as unknown as Win).__skeinStore.getState().session!;
          return Math.round((session.scenario.mast!.up_at_s - before) * session.tickHz);
        }, contested.beforeRaiseS!));
      await seek(page, tick);
      await page.waitForFunction((t) => (window as unknown as Win).__skeinStore.getState().curr?.tick === t, tick, { timeout: 120_000 });
      await setups(vp, tick, contested);
    }
  }

  // The one-unheld scene: exactly one unheld operator track, counted as the HUD counts it. Since
  // custodians keep station with their vehicles (M2a, OD17a), every operator track is held at the
  // five-second test's ticks, and an unheld track is rare and brief: this is tick 760, where T1.13
  // (T006 on screen) is unheld the tick it is confirmed, the first sampled tick with one unheld track
  // (re-pinned for the station's links, U6; docs/perf/m2a-ui/unheld-scan.md).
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
  expect(scenes).toHaveLength((TICKS.length + CONTESTED.length) * VIEWPORTS.length * MODES.length);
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
  expect(pinned!.track).toBe('T1.13');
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
    // A step out, or none at 1366 × 630, whose fit stands at the farthest zoom (D5): there the button is spent
    // (`aria-disabled`, M1.5d Task 8), and a press would fly nothing. Elsewhere a click with Playwright's checks.
    const zoomOut = page.getByRole('button', { name: 'Zoom out' });
    if ((await zoomOut.getAttribute('aria-disabled')) !== 'true') await zoomOut.click();
    await expect.poll(() => mpp(page), { timeout: 20_000 }).toBeGreaterThan(16);
    // `]` from the marked tick before seed 1's handoff of T004 from D7 to D38 at 1,013 (the jumps smoke test's premise; both
    // a tick later since M2a Task 15, 969 and 1,012 before: each take is logged when the taker's heartbeat reaches the station).
    await seek(page, 970);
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

/**
 * One axis a symbol's sides are read along: its direction on the stage (y down), and how far from the anchor, px, the
 * middle of the band inside the stroke (null where none is reported), the stroke's center line, the middle of the halo
 * outside it and the ground past the halo.
 */
interface SideAxis {
  dir: [number, number];
  band: number | null;
  stroke: number;
  halo: number;
  ground: number;
}

/** What `symbolSides` reads: the visible marks of `kind`, those whose state carries `bit` when one is given, drawn in `ink`. */
interface SideSpec {
  kind: number;
  bit: number | null;
  ink: string;
  axes: SideAxis[];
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
/** The untracked ghost (design §4.5): its four axes, each at `GHOST_READ`'s distances, the band inside reported too. */
const GHOST_SIDES: SideSpec = {
  kind: MARK.ghost,
  bit: GHOST_UNTRACKED,
  ink: COLORS.truth,
  axes: ([[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]).map((dir) => ({ dir, ...GHOST_READ })),
};

/** The friend-air arch as `symbolGeometry` draws it, about its cell's center. */
const ARCH = archPoints();
/** The arch's stroke straight up from the anchor, its arc's top: the arc's center 1.5 px above the anchor, radius 7, so 8.5 px. */
const ARCH_UP_PX = BOX_PX / 2 - Math.min(...ARCH.map(([, y]) => y));
/** The arch's stroke to either side of the anchor, a leg: the legs stand at C ∓ 7, so 7 px. */
const ARCH_SIDE_PX = Math.max(...ARCH.map(([x]) => x)) - BOX_PX / 2;
/**
 * One axis of a drone's arch whose stroke's center line stands `stroke` px from the anchor: the halo's middle one stroke-half
 * and one halo-half further (8.5 + 1 + 1 = 10.5 up, 7 + 1 + 1 = 9 to a side), and the ground a halo's width past the halo's
 * outer edge, to the next whole pixel (⌈8.5 + 1 + 2 + 2⌉ = 14 up, ⌈7 + 1 + 2 + 2⌉ = 12 to a side). No band: a drone is backed.
 */
const archAxis = (dir: [number, number], stroke: number): SideAxis => ({
  dir,
  band: null,
  stroke,
  halo: stroke + LINE_PX.symbolStroke / 2 + LINE_PX.symbolHalo / 2,
  ground: Math.ceil(stroke + LINE_PX.symbolStroke / 2 + 2 * LINE_PX.symbolHalo),
});
/** A drone (friend air, its arch open at the base, so no downward axis): up, left and right. */
const DRONE_SIDES: SideSpec = {
  kind: MARK.drone,
  bit: null,
  ink: COLORS.friendly,
  axes: [archAxis([0, -1], ARCH_UP_PX), archAxis([-1, 0], ARCH_SIDE_PX), archAxis([1, 0], ARCH_SIDE_PX)],
};

/** A mark read for its sides stands this far from any other mark and inside the visible stage, px. */
const SIDES_CLEAR_PX = 32;
/** Most ghosts read over the Truth pass: enough grounds, a bounded cost. */
const MAX_GHOSTS_READ = 40;

/** One axis read off the canvas: the mark's id (`marks.a`), the axis, and the stroke against each part beyond it. */
interface SideReading {
  id: number;
  dir: [number, number];
  outer: number;
  band: number | null;
  ground: number;
  offInk: boolean;
}

/**
 * A symbol's sides as drawn, read off the canvas (Task 3's adjudication: in-shader mixes are linear, framebuffer blends
 * 8-bit sRGB, so the pixels are the measure): along each of `spec`'s axes from each isolated mark it names, the stroke
 * against the halo outside it (its boundary against its surroundings, gated at 3:1 by the contrast-scope ruling), against
 * the band inside it where the spec reports one (an untracked ghost's 30 % fill over the halo: reported, not gated), and
 * against the ground past the halo (reported). An isolated mark stands inside the visible stage and `SIDES_CLEAR_PX` from
 * every other; an axis whose readings meet a label, a piece of the furniture or the visible stage's edge is left out. At
 * most `limit` marks, in mark order. The marks are in stage coordinates, so each pixel is read at `stage + mark`.
 */
async function symbolSides(page: Page, spec: SideSpec, limit: number): Promise<{ marks: number; readings: SideReading[] }> {
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const found = await page.evaluate(
    ({ kind, bit, clear, axes }) => {
      const [m, v] = [(window as unknown as Win).__skeinMarks, (window as unknown as Win).__skeinStage];
      const s = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
      const boxes = [...document.querySelectorAll<HTMLElement>('.label:not([hidden]), [data-chrome]')]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => ({ l: r.left - s.left, t: r.top - s.top, r: r.right - s.left, b: r.bottom - s.top }));
      const out: { x: number; y: number; id: number; axes: number[] }[] = [];
      for (let i = 0; i < m.count; i++) {
        if (m.kind[i] !== kind || (bit !== null && (m.state[i] & bit) === 0) || !m.visible[i]) continue;
        const [x, y] = [m.x[i], m.y[i]];
        if (x < v.left + clear || x > v.right - clear || y < v.top + clear || y > v.bottom - clear) continue;
        let near = false;
        for (let j = 0; j < m.count && !near; j++) near = j !== i && m.visible[j] === 1 && Math.hypot(m.x[j] - x, m.y[j] - y) < clear;
        if (near) continue;
        const clearAxes = axes.flatMap(({ dir: [ux, uy], ground: reach }, k) => {
          // The reach of the readings along this axis, a pixel either side.
          const [x0, x1] = [Math.min(x, x + ux * reach) - 1, Math.max(x, x + ux * reach) + 1];
          const [y0, y1] = [Math.min(y, y + uy * reach) - 1, Math.max(y, y + uy * reach) + 1];
          return boxes.some((b) => x0 < b.r && x1 > b.l && y0 < b.b && y1 > b.t) ? [] : [k];
        });
        out.push({ x, y, id: m.a[i], axes: clearAxes });
      }
      return out;
    },
    { kind: spec.kind, bit: spec.bit, clear: SIDES_CLEAR_PX, axes: spec.axes },
  );
  const readings: SideReading[] = [];
  const read = found.filter((g) => g.axes.length > 0).slice(0, limit);
  const R = Math.ceil(Math.max(...spec.axes.map((a) => a.ground))) + 2;
  const ink = luminance(parseHex(spec.ink));
  for (const g of read) {
    const [ox, oy] = [Math.floor(stage.x + g.x) - R, Math.floor(stage.y + g.y) - R];
    const img = decodePng(await page.screenshot({ clip: { x: ox, y: oy, width: 2 * R + 1, height: 2 * R + 1 } }));
    // The pixel holding the point `r` px from the anchor along (ux, uy): its whole width lies inside the part it reads.
    const at = (ux: number, uy: number, r: number): Rgb => {
      const i = ((Math.floor(stage.y + g.y + uy * r) - oy) * img.width + (Math.floor(stage.x + g.x + ux * r) - ox)) * 4;
      return { r: img.data[i] / 255, g: img.data[i + 1] / 255, b: img.data[i + 2] / 255 };
    };
    for (const k of g.axes) {
      const { dir, band, stroke: s, halo, ground } = spec.axes[k];
      const [ux, uy] = dir;
      const stroke = at(ux, uy, s);
      readings.push({
        id: g.id,
        dir,
        outer: contrast(stroke, at(ux, uy, halo)),
        band: band === null ? null : contrast(stroke, at(ux, uy, band)),
        ground: contrast(stroke, at(ux, uy, ground)),
        // Whether the stroke failed to read as the mark's ink itself: then the readings are of something else.
        offInk: Math.abs(luminance(stroke) - ink) > 0.02,
      });
    }
  }
  return { marks: read.length, readings };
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
    const sides: SideReading[] = [];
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
        const read = await symbolSides(page, GHOST_SIDES, MAX_GHOSTS_READ - ghostsRead);
        ghostsRead += read.marks;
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
          vehicles: new Set(sides.map((r) => r.id)).size,
          axes: sides.length,
          offInk: sides.filter((r) => r.offInk).length,
          // The stroke against the halo outside it (gated), the band inside it and the ground past the halo (reported).
          outer: range(sides.filter((r) => !r.offInk).map((r) => r.outer)),
          band: range(sides.filter((r) => !r.offInk).flatMap((r) => (r.band === null ? [] : [r.band]))),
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
  // Every live atlas condition with a base: the drone's custody, idle, handover, no contact (M2a: the NE broken ring, in
  // the mark channel) and degraded (M2b: jammed or deaf); the track's held, needs attention and high; the untracked ghost; the station's mast up (M2a Task 8:
  // the mast in its NE slot, in the frame's ink). Exact, so a condition the maps lose fails here.
  expect(sprites.map((s) => s.name)).toHaveLength(11);
  expect(sprites.map((s) => s.name)).toContain('drone: no contact');
  // The climbed chevron (heal console): its pixels in its own slot, above the frame, and nowhere else.
  expect(sprites.map((s) => s.name)).toContain('drone: climbed');
  expect(sprites.map((s) => s.name)).toContain('drone: degraded');
  expect(sprites.map((s) => s.name)).toContain('station: mast up');
  for (const s of sprites) {
    expect(s.inside, s.name).toBeGreaterThan(8);
    expect(s.outside, s.name).toBe(0);
  }
});

/** The Imagery scenes (notes §9 item 7): the ticks and viewports that bound the reference set, the grid on in each. */
const IMAGERY_TICKS = [600, 3100, 6000];
const IMAGERY_VIEWPORTS = [
  { width: 1366, height: 630 },
  { width: 1366, height: 768 },
  { width: 1600, height: 900 },
];
/**
 * Floors against a collapse of the grid's figures (Task 12c review I1): a figure whose place is taken stands at its pair's
 * other edge rather than hide. Centred on its own line (Q18), a figure where the two axes meet at the fit (a line nearest a
 * corner of the tile, which runs through the other axis's row) can hide in every scene, so these guard against collapse,
 * not against every figure. The least each viewport shows over its nine scenes, two under its lowest measured run since
 * the frames before the seek move placement; and the least any fit scene (`map`) shows.
 */
const GRID_COLLAPSE_TOTAL: Readonly<Record<string, number>> = { '1366x630': 76, '1366x768': 81, '1600x900': 84 };
const GRID_COLLAPSE_AT_FIT = 13;
/**
 * Each Imagery test's budget, ms: its slowest loaded run × 1.6 (the Timeouts constraint). Loaded, the QoS fix on (the headless
 * browser freed of Windows' efficiency-core throttling), while another worktree's full suites ran (44–99 % CPU): three runs
 * of the three took 48.3–88.9 s a test, so 88.9 s × 1.6 = 143 s (M1.5d Task 5 fix round). Before: the first session's loaded
 * runs, taken before the QoS fix, 44.8–48.6 s and about 70 s each (× 1.6 = 112 s). Quiet, QoS fix on; for Task 11's re-time:
 * 42.5–44.9 s a test in three runs.
 */
const IMAGERY_TIMEOUT_MS = 143_000;
/** Drones read for their sides in each Imagery map scene. */
const IMAGERY_SIDES_LIMIT = 8;

/** An Imagery scene: a reference scene's figures, the drape and the grid as drawn, and every drone's edge read. */
interface ImageryScene extends Scene {
  /** 1 while the terrain draws the drape (`sceneStats.imageryOn`): the scene's basemap. */
  imageryOn: number;
  /** The MGRS grid's segments drawn, and its figures shown (labels keyed in `KEY.grid`'s span). */
  gridSegments: number;
  gridFigures: number;
  /** Grid figures shown that rank with or above another label shown (`data-priority`): the solver places them last (D3). */
  gridOutranking: number;
  /** Each drone axis read: the stroke against the halo outside it (gated at 3:1). */
  sides: number[];
  sideReadings: SideReading[];
}

/**
 * The drawn basemap and grid: the scene stats; the grid's figures shown, by their key's exact span (never a prefix); and
 * how many of them rank with or above any other label shown, by the priority the solver placed each by (`data-priority`).
 */
async function drawnLayers(page: Page): Promise<{ imageryOn: number; gridSegments: number; gridFigures: number; gridOutranking: number }> {
  return page.evaluate(
    ({ start, span }) => {
      const stats = (window as unknown as Win).__skeinSceneStats;
      const shown = [...document.querySelectorAll<HTMLElement>('.label:not([hidden])')].map((el) => ({ key: Number(el.dataset.key), priority: Number(el.dataset.priority) }));
      const grid = shown.filter(({ key }) => key >= start && key < start + span).map((l) => l.priority);
      const others = shown.filter(({ key }) => !(key >= start && key < start + span)).map((l) => l.priority);
      const least = Math.min(...others);
      return { imageryOn: stats.imageryOn, gridSegments: stats.gridSegments, gridFigures: grid.length, gridOutranking: grid.filter((p) => p >= least).length };
    },
    { start: KEY.grid, span: KEY_SPAN },
  );
}

/** Imagery asked for and the MGRS grid on, as an operator turns them on (`B` and the Layers row), then the drape loaded. */
async function imageryAndGrid(page: Page): Promise<void> {
  await page.evaluate(() => {
    const s = (window as unknown as Win).__skeinStore.getState();
    s.setBasemap('imagery');
    if (!s.layers.grid) s.toggleLayer('grid');
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__skeinStore.getState().imagery !== null), { timeout: 20_000 }).toBe(true);
}

async function imageryScenes(page: Page, vp: { width: number; height: number }): Promise<ImageryScene[]> {
  const scenes: ImageryScene[] = [];
  for (const tick of IMAGERY_TICKS) {
    await open(page, vp.width, vp.height);
    await imageryAndGrid(page);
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
      await page.screenshot({ path: join(OUT, `imagery-${tick}-${vp.width}x${vp.height}-${mode}.png`) });
      const facts = await labelFacts(page);
      const scale = await mpp(page);
      const friendly = mode === '3d' ? null : await friendlyPixels(page);
      const sideReadings = mode === '3d' ? [] : (await symbolSides(page, DRONE_SIDES, IMAGERY_SIDES_LIMIT)).readings;
      scenes.push({
        tick,
        viewport: `${vp.width}x${vp.height}`,
        mode,
        mpp: scale,
        zoom: mode === 'map-3x' ? framed / scale : null,
        ...facts,
        friendlyPx: friendly?.pick?.px ?? null,
        friendlyDrone: friendly?.pick?.drone ?? null,
        friendlyCovered: friendly?.covered ?? [],
        ...(await drawnLayers(page)),
        sides: sideReadings.map((r) => r.outer),
        sideReadings,
      });
    }
  }
  return scenes;
}

for (const vp of IMAGERY_VIEWPORTS) {
  test(`@readability Imagery and the grid at ${vp.width} × ${vp.height}: labels clear, symbols visible, every drone's edge read off the canvas (notes §9 item 7; design §4.4 F14; D3)`, async ({ page }) => {
    // Nine scenes, three page loads (`IMAGERY_TIMEOUT_MS` gives its timing).
    test.setTimeout(IMAGERY_TIMEOUT_MS);
    const scenes = await imageryScenes(page, vp);
    const map = scenes.filter((s) => s.mode !== '3d');
    const range = (xs: number[]) => (xs.length ? [Math.min(...xs), Math.max(...xs)].map((x) => Math.round(x * 100) / 100) : null);
    const readings = map.flatMap((s) => s.sideReadings);
    // The axes whose stroke read as the friendly ink: an axis whose stroke did not is a reading of something else
    // (`symbolSides`), so it is left out of the gate and the ranges and counted, as the Truth pass does (Task 5 review I-2).
    const onInk = readings.filter((r) => !r.offInk);
    const allSides = onInk.map((r) => r.outer);
    const summary = {
      scenes: scenes.length,
      overlaps: scenes.reduce((a, s) => a + s.overlaps, 0),
      closePairs: scenes.reduce((a, s) => a + s.closePairs, 0),
      hiddenHigh: scenes.reduce((a, s) => a + s.hiddenHigh, 0),
      outsideOrUnder: scenes.reduce((a, s) => a + s.outside + s.underChrome, 0),
      smallestFontPx: Math.min(...scenes.map((s) => s.minFontPx)),
      fewestFriendlyPx: Math.min(...map.map((s) => s.friendlyPx ?? Infinity)),
      sidesRead: allSides.length,
      leastSide: Math.min(...allSides),
      // Reported: the drones read, the axes whose stroke did not read as the friendly ink, each part's range by axis, and
      // the grid's figures shown over the nine scenes.
      dronesRead: new Set(map.flatMap((s) => s.sideReadings.map((r) => `${sceneName(s)} D${r.id}`))).size,
      sidesOffInk: readings.filter((r) => r.offInk).length,
      outerUp: range(onInk.filter((r) => r.dir[1] < 0).map((r) => r.outer)),
      outerSide: range(onInk.filter((r) => r.dir[0] !== 0).map((r) => r.outer)),
      ground: range(onInk.map((r) => r.ground)),
      gridFigures: scenes.reduce((a, s) => a + s.gridFigures, 0),
      gridOutranking: scenes.reduce((a, s) => a + s.gridOutranking, 0),
    };
    record({ [`imagery-${vp.width}x${vp.height}`]: { summary, scenes, measuredAt: new Date().toISOString() } });
    console.log(JSON.stringify({ imagery: vp, summary }));
    expect(scenes).toHaveLength(IMAGERY_TICKS.length * MODES.length);
    // The scenes are of Imagery and the grid: the drape drawn in each, the grid's lines on every map and its figures shown.
    expect(scenes.filter((s) => s.imageryOn !== 1).map(sceneName), 'scenes not drawn over the drape').toEqual([]);
    expect(map.filter((s) => s.gridSegments === 0).map(sceneName), 'map scenes without the grid drawn').toEqual([]);
    // The grid's coverage has not collapsed: over the nine scenes, and in each fit scene.
    const least = GRID_COLLAPSE_TOTAL[`${vp.width}x${vp.height}`];
    const collapsed = [
      ...(summary.gridFigures < least ? [`${summary.gridFigures} over the nine scenes, under ${least}`] : []),
      ...scenes.filter((s) => s.mode === 'map' && s.gridFigures < GRID_COLLAPSE_AT_FIT).map((s) => `${sceneName(s)}: ${s.gridFigures}, under ${GRID_COLLAPSE_AT_FIT}`),
    ];
    expect(collapsed, `grid figures by scene: ${scenes.map((s) => `${sceneName(s)} ${s.gridFigures}`).join(', ')}`).toEqual([]);
    // The grid's figures give way first (D3; Review Focus 3): the solver places them after every other label, so none
    // displaces one. These scenes hold no alert beside a figure for `hiddenHigh` to count, so the rank is read itself.
    expect(scenes.filter((s) => s.gridOutranking > 0).map((s) => `${sceneName(s)}: ${s.gridOutranking}`), 'grid figures ranked with or above another label').toEqual([]);
    expect(scenes.filter((s) => s.overlaps + s.closePairs + s.hiddenHigh > 0).map(sceneName)).toEqual([]);
    expect(scenes.filter((s) => s.outside + s.underChrome > 0).map((s) => `${sceneName(s)}: ${s.offStage.join('; ')}`)).toEqual([]);
    expect(summary.smallestFontPx).toBeGreaterThanOrEqual(12);
    expect(map.filter((s) => s.friendlyPx === null || s.friendlyPx < MIN_FRIENDLY_PX).map(sceneName)).toEqual([]);
    expect(summary.sidesRead).toBeGreaterThan(0);
    // Every axis read is of the drone's own stroke: one read as another ink means the reader met something else there.
    expect(summary.sidesOffInk, 'axes whose stroke did not read as the friendly ink').toBe(0);
    // The contrast-scope ruling: each drone's stroke 3:1 against the halo just outside it, over the drape. Its first run, a
    // report (M1.5d Task 5): 344 axes over the 27 scenes, the least 5.74:1.
    expect(summary.leastSide).toBeGreaterThanOrEqual(3);
  });
}

/*
 * MIL-STD-1472H, measured (M1.5c's carry): a conformance table, reported in results.json (`mil1472h`) and the study note,
 * saying where Skein falls short. Each figure is a measure against the limit it cites, reported; one pair alone is gated, the
 * attention words on a label's pill at §5.2.2.7's 6:1 (Q21 item 4; M1.5d Task 12c).
 */

/** The individual-display reading distance the table assumes (1472H §5.2.2.11.2), mm. */
const VIEW_MM = 700;
/** The type sizes the view sets (app.css): its least, its body and its headings. */
const TYPE_SIZES = [
  { px: 12, role: 'the least: labels, captions, list asides, the lens tag' },
  { px: 13, role: 'the body: card facts, buttons, the DTG' },
  { px: 15, role: 'card headings and the strip clock' },
];
/** The coded symbol inks: each one's hue or luminance is a code an operator reads (spec §9 rule 1). */
const CODED_INKS = ['friendly', 'trackFresh', 'trackStale', 'attention', 'alert', 'truth', 'intent', 'selection'] as const;
/** MIL-STD-2525D's light friend, M7's lighter-friendly candidate (the 1472H gap's way out): measured beside the inks. */
const LIGHT_FRIEND_2525D = '#80e0ff';
/** Where the §8.2 probe's desktop figures are: Task 11's `d-desktop.json` once written, else M1.5c's `c-desktop.json`. */
const PERF = fileURLToPath(new URL('../../docs/perf/m1-5/', import.meta.url));
/** The stylesheet whose `:root` holds the text tokens. */
const STYLESHEET = fileURLToPath(new URL('../src/ui/app.css', import.meta.url));
/**
 * The block's budget, ms: its slowest of three loaded runs × 1.6 (the Timeouts constraint). The first session's, taken before
 * the QoS fix (the headless browser freed of Windows' efficiency-core throttling), so generous: 24.2, 24.5 and 66.0 s, the
 * last at 91 % CPU, so 66.0 s × 1.6 = 106 s. Loaded again with the QoS fix on, while another worktree's full suites ran
 * (44–99 % CPU): 41.6, 31.3 and 52.5 s (× 1.6 = 84 s), under it (M1.5d Task 5 fix round). Quiet, QoS fix on; for Task 11's
 * re-time: 22.3, 22.4 and 22.4 s in three runs (M1.5d Task 5).
 */
const MIL1472H_TIMEOUT_MS = 106_000;

/** `xs`' least, median and most, to `places` decimal places; null when empty. */
function spread(xs: number[], places = 2): { n: number; least: number; median: number; most: number } | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const r = (x: number) => Math.round(x * 10 ** places) / 10 ** places;
  return { n: s.length, least: r(s[0]), median: r(s[Math.floor(s.length / 2)]), most: r(s[s.length - 1]) };
}

/** `xs`' median. */
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/**
 * The pixel at the anchor of each drone and track inside the visible stage by half a cell (`BOX_PX / 2`), read off one
 * screenshot: what a held symbol's fill shows against a hollow one's backing. `clean` where no other mark's ink box
 * (`EXTENTS`, its halo included) and no label or piece of the furniture is over the anchor's pixel: only those measure it.
 */
async function symbolCentres(page: Page): Promise<{ kind: number; id: number; state: number; clean: boolean; luminance: number }[]> {
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const found = await page.evaluate(
    ({ kinds, clear, ext }) => {
      const [m, v] = [(window as unknown as Win).__skeinMarks, (window as unknown as Win).__skeinStage];
      const s = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
      const boxes = [...document.querySelectorAll<HTMLElement>('.label:not([hidden]), [data-chrome]')]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => ({ l: r.left - s.left, t: r.top - s.top, r: r.right - s.left, b: r.bottom - s.top }));
      // One box a mark, in mark order (a hidden mark's is empty: NaN meets nothing).
      for (let j = 0; j < m.count; j++) {
        const e = m.cell[j] * 4;
        boxes.push(m.visible[j] ? { l: m.x[j] + ext[e], t: m.y[j] + ext[e + 1], r: m.x[j] + ext[e + 2], b: m.y[j] + ext[e + 3] } : { l: NaN, t: NaN, r: NaN, b: NaN });
      }
      const out: { kind: number; id: number; state: number; clean: boolean; x: number; y: number }[] = [];
      for (let i = 0; i < m.count; i++) {
        if (!kinds.includes(m.kind[i]) || !m.visible[i]) continue;
        const [x, y] = [m.x[i], m.y[i]];
        if (x < v.left + clear || x > v.right - clear || y < v.top + clear || y > v.bottom - clear) continue;
        // Every box but its own (the label boxes first, then the marks' in mark order) clear of the anchor's pixel.
        const own = boxes.length - m.count + i;
        const clean = !boxes.some((b, k) => k !== own && x - 1 < b.r && x + 1 > b.l && y - 1 < b.b && y + 1 > b.t);
        out.push({ kind: m.kind[i], id: m.a[i], state: m.state[i], clean, x, y });
      }
      return out;
    },
    { kinds: [MARK.drone, MARK.track] as number[], clear: BOX_PX / 2, ext: Array.from(EXTENTS) },
  );
  const img = decodePng(await page.screenshot());
  return found.map(({ kind, id, state, clean, x, y }) => {
    const i = (Math.floor(stage.y + y) * img.width + Math.floor(stage.x + x)) * 4;
    return { kind, id, state, clean, luminance: luminance({ r: img.data[i] / 255, g: img.data[i + 1] / 255, b: img.data[i + 2] / 255 }) };
  });
}

/** Held against hollow: each class's anchor luminance, and the contrast between their medians and over every pair. */
function heldAgainstHollow(held: number[], hollow: number[]) {
  const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  return {
    held: spread(held, 4),
    hollow: spread(hollow, 4),
    medianContrast: held.length && hollow.length ? Math.round(ratio(median(held), median(hollow)) * 100) / 100 : null,
    pairContrast: spread(held.flatMap((a) => hollow.map((b) => ratio(a, b)))),
  };
}

test('@readability MIL-STD-1472H, measured (reported, the attention words on a pill gated at 6:1; M1.5c carry)', async ({ page }) => {
  // Two page loads at 1600 × 900, Relief then Imagery, each seeking to T+05:10 and to the one-unheld tick
  // (`MIL1472H_TIMEOUT_MS` gives its timing).
  test.setTimeout(MIL1472H_TIMEOUT_MS);
  const r2 = (x: number) => Math.round(x * 100) / 100;

  // A character's visual angle (§5.17.18.2), its height two ways: as §3.2.28 measures one, the capitals' top to the
  // descenders' foot (`arcmin`); and at its cap height (`capArcmin`), what the map's labels subtend, Plex Mono capitals and
  // digits with no descender (Task 5 review m-1). Each with both verdicts.
  const visualAngle = {
    section: '§5.17.18.2; §3.2.28',
    limit: 'a character "shall subtend not less than 2.9 milliradians (10 minutes) … and should subtend not less than 4.5 milliradians (15 minutes)"',
    measures: { arcmin: "§3.2.28's character: the capitals' top to the descenders' foot", capArcmin: "a capital's height: what an all-capital label subtends" },
    distanceMm: VIEW_MM,
    sizes: TYPE_SIZES.map(({ px, role }) => ({
      fontPx: px,
      role,
      charHeightPx: r2(charHeightPx(px)),
      capHeightPx: r2(capHeightPx(px)),
      displays: REFERENCE_DISPLAYS.map((d) => {
        const arcmin = visualAngleArcmin(charHeightPx(px), pitchMm(d), VIEW_MM);
        const capArcmin = visualAngleArcmin(capHeightPx(px), pitchMm(d), VIEW_MM);
        return {
          display: d.name,
          pitchMm: Math.round(pitchMm(d) * 1e4) / 1e4,
          arcmin: r2(arcmin),
          mrad: r2((arcmin / 60) * (Math.PI / 180) * 1000),
          shall: arcmin >= 10,
          should: arcmin >= 15,
          capArcmin: r2(capArcmin),
          capShall: capArcmin >= 10,
          capShould: capArcmin >= 15,
        };
      }),
    })),
  };

  // The text and ground pairs `readability.test.ts`'s contrast checks inventory, on the committed tokens (app.css's
  // `:root`; the build minifies them, so they are read as written).
  const root = /:root\s*{([^}]*)}/.exec(readFileSync(STYLESHEET, 'utf8'))![1];
  const tokens = Object.fromEntries([...root.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
  const pillMatch = /rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/.exec(tokens.pill)!;
  const pill = { c: { r: +pillMatch[1] / 255, g: +pillMatch[2] / 255, b: +pillMatch[3] / 255 }, a: +pillMatch[4] };
  const t = (name: string) => parseHex(tokens[name]);
  const verdict = (ratio: number) => (ratio >= 10 ? 'preferred' : ratio >= 6 ? 'conforms' : 'short');
  type TextPair = { ink: string; ground: string; ratio: number; verdict: string; least?: { ratio: number; over: string; verdict: string } };
  /** Words in `a` on the ground `b`. */
  const solid = (ink: string, ground: string, a: Rgb, b: Rgb): TextPair => {
    const ratio = contrast(a, b);
    return { ink, ground, ratio: r2(ratio), verdict: verdict(ratio) };
  };
  /**
   * Words on a pill over each of `grounds` (`words` gives them on the pill they stand on): `ratio` over the lit terrain, the
   * brightest terrain, and beside it `least`, over the hardest of the grounds and naming it. A line the map draws under the
   * pill is a harder ground than the lit terrain itself (Task 5 review I-1).
   */
  const onPill = (ink: string, ground: string, grounds: Record<string, Rgb>, words: (pill: Rgb) => Rgb): TextPair => {
    const ratios = Object.entries(grounds).map(([name, g]) => {
      const behind = over(pill.c, pill.a, g);
      return [name, contrast(words(behind), behind)] as const;
    });
    const atLit = ratios.find(([name]) => name === 'lit')![1];
    const [hardest, least] = ratios.reduce((m, p) => (p[1] < m[1] ? p : m));
    return { ink, ground, ratio: r2(atLit), verdict: verdict(atLit), least: { ratio: r2(least), over: hardest, verdict: verdict(least) } };
  };
  const textPairs: TextPair[] = [
    ...['text', 'muted', 'friendly', 'attention', 'intent', 'truth'].flatMap((ink) => [solid(`--${ink}`, '--panel', t(ink), t('panel')), solid(`--${ink}`, '--bg', t(ink), t('bg'))]),
    ...['text', 'muted', 'control'].map((ink) => solid(`--${ink}`, '--panel-raised (chips, notices)', t(ink), t('panel-raised'))),
    solid('--bg', '--attention (the falling custody figure)', t('bg'), t('attention')),
    solid('--bg', '--intent (the filled button)', t('bg'), t('intent')),
    solid('--bg', '--text (the filled button, hovered)', t('bg'), t('text')),
    solid('--banner-ink', '--banner (the classification marking)', t('banner-ink'), t('banner')),
    // The label inks `readability.test.ts` inventories, over its grounds (`mapGrounds`). No word on the map is in the alert
    // ink, which marks icons only (Task 5 review m-3).
    ...['text', 'attention', 'intent', 'truth', 'selection'].map((ink) => onPill(`--${ink}`, 'a label pill over lit terrain', mapGrounds(), () => t(ink))),
    onPill('--text at --label-dim-words', 'a label pill over lit terrain (a dimmed label)', mapGrounds(), (behind) => over(t('text'), Number(tokens['label-dim-words']), behind)),
    // The lens tag over the grounds its own test reads (`lensTagGrounds`).
    ...['muted', 'truth', 'friendly'].map((ink) => onPill(`--${ink}`, 'the lens tag pill over lit terrain', lensTagGrounds(), () => t(ink))),
  ];
  const textContrast = {
    section: '§5.2.2.7',
    limit: 'character-to-background contrast "shall be 6:1 or greater (10:1 or greater is preferred)"',
    grounds: { labelPill: Object.keys(mapGrounds()), lensTag: Object.keys(lensTagGrounds()) },
    pairs: textPairs,
  };

  // Color differences: each coded ink against lit terrain and the halo (§5.17.25.16.1), every pair of them (§5.17.25.16.2).
  // The halo as drawn, its ink at HALO_ALPHA over the lit terrain (`againstHalo`, Task 5 review m-5), beside its ink at full
  // strength (`againstHaloInk`).
  const drawnHalo = over(parseHex(COLORS.background), HALO_ALPHA, parseHex(COLORS.terrainLit));
  const yuv = {
    section: '§5.17.25.16.1',
    limit: 'ΔE(Yu′v′) ≥ 100 between a symbol and its ground (Ymax 1)',
    halo: `the background ink at HALO_ALPHA ${HALO_ALPHA} over lit terrain, as drawn`,
    inks: [...CODED_INKS.map((name) => ({ name, hex: COLORS[name] as string })), { name: "2525D's light friend (M7's lighter-friendly decision)", hex: LIGHT_FRIEND_2525D }].map(({ name, hex }) => {
      const [lit, halo, haloInk] = [yuvDifference(hex, COLORS.terrainLit), yuvDifference(hex, drawnHalo), yuvDifference(hex, COLORS.background)];
      return { ink: name, hex, againstLit: Math.round(lit * 10) / 10, againstHalo: Math.round(halo * 10) / 10, againstHaloInk: Math.round(haloInk * 10) / 10, conforms: lit >= 100 && halo >= 100 };
    }),
  };
  const luvPairs = CODED_INKS.flatMap((a, i) => CODED_INKS.slice(i + 1).map((b) => ({ pair: `${a} · ${b}`, deltaE: Math.round(luvDifference(COLORS[a], COLORS[b]) * 10) / 10 })));
  const least = luvPairs.reduce((m, p) => (p.deltaE < m.deltaE ? p : m));
  const luv = {
    section: '§5.17.25.16.2',
    limit: 'CIE 1976 ΔE L*u*v* ≥ 20 between coded colors (D65 white)',
    least,
    conforms: least.deltaE >= 20,
    pairs: luvPairs,
    // The neutrals are no codes: the control accent and the muted ink beside the truth gray, for the record.
    neutrals: [['truth', 'control'], ['truth', 'boundary'], ['control', 'boundary']].map(([a, b]) => ({ pair: `${a} · ${b}`, deltaE: Math.round(luvDifference(COLORS[a as 'truth'], COLORS[b as 'truth']) * 10) / 10 })),
  };

  // Held against hollow (M1.5c's contrast-scope ruling), the two brightness levels of §5.17.26.2 (Task 5 review m-4): a held
  // symbol's 35 % fill against a hollow one's backing, at each symbol's anchor, on Relief and over the drape at 1600 × 900.
  // Drones at T+05:10; tracks at the one-unheld tick, since every operator track is held at T+05:10 (OD26). Only the anchors
  // no other mark, label or furniture covers are read, so the samples are thin (`held.n`, `hollow.n`). The drones' sides on
  // each basemap beside them, the axes read as the friendly ink.
  /** Held against hollow over `marks`: the clean anchors' luminances, how many of each class stood in the stage, a verdict. */
  const compare = (marks: Awaited<ReturnType<typeof symbolCentres>>, held: (state: number) => boolean, hollow: (state: number) => boolean) => {
    const measured = heldAgainstHollow(
      marks.filter((c) => c.clean && held(c.state)).map((c) => c.luminance),
      marks.filter((c) => c.clean && hollow(c.state)).map((c) => c.luminance),
    );
    return {
      inStage: { held: marks.filter((c) => held(c.state)).length, hollow: marks.filter((c) => hollow(c.state)).length },
      ...measured,
      verdict: measured.medianContrast === null ? null : measured.medianContrast >= 2 ? 'conforms' : 'short',
    };
  };
  type Basemap = { drones: { tick: number } & ReturnType<typeof compare>; tracks: { tick: number } & ReturnType<typeof compare>; droneSides: { axes: number; offInk: number; outer: ReturnType<typeof spread> } };
  const heldHollow: { section: string; limit: string; relief?: Basemap; imagery?: Basemap } = {
    section: '§5.17.26.2',
    limit: '"No more than two levels of brightness shall be used, and each level shall be separated from the nearest other level by not less than a 2:1 ratio"',
  };
  const holding = (code: number) => code === ACTIVITY_CODE.Custody || code === ACTIVITY_CODE.Handover;
  const searching = (code: number) => code === ACTIVITY_CODE.Search || code === ACTIVITY_CODE.Patrol;
  for (const basemap of ['relief', 'imagery'] as const) {
    await open(page, 1600, 900);
    // The drape as the Imagery scenes load it, the grid then off: the basemap alone differs from Relief's pass.
    if (basemap === 'imagery') {
      await imageryAndGrid(page);
      await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().toggleLayer('grid'));
    }
    await seek(page, 3100);
    await page.waitForTimeout(SETTLE_MS);
    const drones = (await symbolCentres(page)).filter((c) => c.kind === MARK.drone);
    const sides = (await symbolSides(page, DRONE_SIDES, 16)).readings;
    await seek(page, ONE_UNHELD_TICK);
    await page.waitForTimeout(SETTLE_MS);
    const tracks = (await symbolCentres(page)).filter((c) => c.kind === MARK.track);
    heldHollow[basemap] = {
      drones: { tick: 3100, ...compare(drones, holding, searching) },
      tracks: { tick: ONE_UNHELD_TICK, ...compare(tracks, (s) => (s & TRACK_HELD) !== 0, (s) => (s & TRACK_HELD) === 0) },
      droneSides: { axes: sides.length, offInk: sides.filter((s) => s.offInk).length, outer: spread(sides.filter((s) => !s.offInk).map((s) => s.outer)) },
    };
  }

  // Table V (§5.1.2.1.6.4), against the §8.2 probe's desktop figures: each row's worst sample of those that answer it.
  const perfFile = ['d-desktop.json', 'c-desktop.json'].find((f) => existsSync(join(PERF, f)))!;
  type Summary = { max: number };
  const probe = JSON.parse(readFileSync(join(PERF, perfFile), 'utf8')) as {
    buildCommit: string;
    interaction: Record<string, Summary & { visible?: Summary; landed?: Summary }>;
    seeks: { simulated: boolean; ms: number }[];
  };
  const io = probe.interaction;
  type Figure = [string, number | null | undefined];
  const asked: { row: string; limitS: number; figures: Figure[] }[] = [
    { row: 'key response', limitS: 0.1, figures: [['a key press to the high-priority button’s words (command)', io.command?.max], ['a lens key to the lens tag’s words (lens)', io.lens?.max]] },
    { row: 'pointing', limitS: 0.2, figures: [['a press on a drone to its card (select)', io.select?.max], ['a pointer onto a list row to its ring on the map (listHover)', io.listHover?.max]] },
    { row: 'local update', limitS: 0.5, figures: [['a list row clicked to its card (cardOpen)', io.cardOpen?.max], ['a scrub to its first frame (scrub visible)', io.scrub?.visible?.max]] },
    {
      row: 'host update',
      limitS: 2.0,
      figures: [['a scrub landed (scrub landed)', io.scrub?.landed?.max], ['a seek within the simulated run landed (seeks)', Math.max(...probe.seeks.filter((s) => s.simulated).map((s) => s.ms))], ['a jump landed (jump landed)', io.jump?.landed?.max]],
    },
    { row: 'error feedback', limitS: 0.2, figures: [['an input refused to its message: the probe times none', null]] },
  ];
  const rows = asked.map((r) => ({ ...r, figures: r.figures.map(([name, ms]): [string, number | null] => [name, ms === undefined || ms === null || !Number.isFinite(ms) ? null : r2(ms)]) }));
  const tableV = {
    section: '§5.1.2.1.6.4, Table V ("command and control systems")',
    source: `docs/perf/m1-5/${perfFile} (probe at ${probe.buildCommit}; the desktop)`,
    rows: rows.map((r) => {
      const measured = r.figures.map(([, ms]) => ms).filter((ms): ms is number => ms !== null);
      const worst = measured.length ? Math.max(...measured) : null;
      return { ...r, worstMs: worst, margin: worst === null ? null : Math.round((r.limitS * 1000) / worst), conforms: worst === null ? null : worst <= r.limitS * 1000 };
    }),
    gaps: [
      { section: '§5.1.2.1.6.8.2', limit: 'for delays exceeding 10 seconds, a countdown display', state: 'a far seek past the simulated run shows progress, not time left', routed: 'M3 (OD41 D6)' },
      { section: '§5.2.2.7 c', limit: 'a contrast control', state: 'no basemap brightness or contrast control', routed: 'M7 (OD41 D9)' },
    ],
  };

  // Figure rates against the once-a-second guidance (FAA HFDS §8.5.1.3, after MIL-HDBK-761A), from the rate test's file.
  const ratesFile = join(OUT, 'rates.json');
  const rates = existsSync(ratesFile)
    ? (() => {
        const r = JSON.parse(readFileSync(ratesFile, 'utf8')) as { limits: { windowMs: number; others: number }; tiers: { tier: string; byKind: Record<string, { changed: number; most: number }> }[]; measuredAt: string };
        const most = Math.max(...r.tiers.flatMap((tier) => ['figures', 'labels', 'badges'].map((k) => tier.byKind[k]?.most ?? 0)));
        return { source: 'web/captures/readability/rates.json', measuredAt: r.measuredAt, windowMs: r.limits.windowMs, mostAllowed: r.limits.others, mostChanges: most, conforms: most <= r.limits.others, tiers: r.tiers.map((tier) => ({ tier: tier.tier, byKind: tier.byKind })) };
      })()
    : { source: 'web/captures/readability/rates.json', missing: 'run the rate test first' };
  const figureRates = { section: 'FAA HFDS §8.5.1.3 (after MIL-HDBK-761A)', limit: 'text figures change at most once a second (FIGURE_HZ; the clocks at CLOCK_HZ)', ...rates };

  const mil1472h = { measuredAt: new Date().toISOString(), visualAngle, textContrast, yuv, luv, heldHollow, redundantCues: ['the custody link', "the label's line 2", 'the list group'], tableV, figureRates };
  record({ mil1472h });
  /** A held-against-hollow reading: the median contrast, the clean anchors read of those in the stage, the verdict. */
  const sample = (c: ReturnType<typeof compare>) => `${c.medianContrast}:1, ${c.held?.n ?? 0} held / ${c.hollow?.n ?? 0} hollow read of ${c.inStage.held} / ${c.inStage.hollow}, ${c.verdict}`;
  console.log(
    JSON.stringify({
      visualAngle: visualAngle.sizes.map((s) => `${s.fontPx} px: ${s.displays.map((d) => `${d.arcmin}′ (cap ${d.capArcmin}′)`).join(' / ')}`),
      textShort: textContrast.pairs.filter((p) => p.verdict === 'short').map((p) => `${p.ink} on ${p.ground} ${p.ratio}:1`),
      textShortOverAGround: textContrast.pairs.filter((p) => p.least?.verdict === 'short').map((p) => `${p.ink} on ${p.ground}: least ${p.least!.ratio}:1 over ${p.least!.over}`),
      yuv: yuv.inks.map((i) => `${i.ink} ${i.againstLit}/${i.againstHalo}`),
      luvLeast: least,
      heldHollow: (['relief', 'imagery'] as const).map((b) => heldHollow[b] && `${b}: drones ${sample(heldHollow[b].drones)}; tracks ${sample(heldHollow[b].tracks)}`),
      tableV: tableV.rows.map((r) => `${r.row} ${r.worstMs} ms of ${r.limitS * 1000}`),
      figureRates: 'mostChanges' in rates ? `${rates.mostChanges} of ${rates.mostAllowed}` : rates.missing,
    }),
  );
  // Reported, never gated on a measured value but the one pair at the end: no other figure here must meet a limit. The
  // block's structure is checked (Task 5 review m-2): every group and row recorded, every number finite, every figure
  // present, so a regression that measures nothing (no anchor read clean, no axis read, no probe figure) fails here rather
  // than printing nulls into the study note's table.
  expect(Object.keys(mil1472h), 'the groups recorded').toEqual(['measuredAt', 'visualAngle', 'textContrast', 'yuv', 'luv', 'heldHollow', 'redundantCues', 'tableV', 'figureRates']);
  expect(Object.keys(heldHollow), 'held against hollow on both basemaps').toEqual(['section', 'limit', 'relief', 'imagery']);
  expect(
    [visualAngle.sizes.length, ...visualAngle.sizes.map((s) => s.displays.length), yuv.inks.length, luv.pairs.length, tableV.rows.length],
    'the rows recorded',
  ).toEqual([TYPE_SIZES.length, ...TYPE_SIZES.map(() => REFERENCE_DISPLAYS.length), CODED_INKS.length + 1, (CODED_INKS.length * (CODED_INKS.length - 1)) / 2, asked.length]);
  expect(textContrast.pairs.filter((p) => p.ground.includes('pill') && p.least === undefined).map((p) => p.ink), 'pill pairs without their least').toEqual([]);
  /** Every null and every number not finite under `v`, by its path. */
  const unmeasured: string[] = [];
  const walk = (v: unknown, path: string): void => {
    if (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) unmeasured.push(`${path}: ${v}`);
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  // Table V's rows hold null for a figure the probe file lacks, and its error-feedback row is null by design (the probe times
  // none): each measured row needs its worst figure.
  walk(Object.fromEntries(Object.entries(mil1472h).filter(([group]) => group !== 'tableV')), 'mil1472h');
  for (const r of tableV.rows) if (r.row !== 'error feedback') walk({ worstMs: r.worstMs, margin: r.margin, conforms: r.conforms }, `mil1472h.tableV.${r.row}`);
  // The drones' sides are read as the friendly ink, as the Imagery scenes' are: an axis read as another ink is of something else.
  for (const b of ['relief', 'imagery'] as const) if (heldHollow[b] && heldHollow[b].droneSides.offInk !== 0) unmeasured.push(`mil1472h.heldHollow.${b}.droneSides.offInk: ${heldHollow[b].droneSides.offInk}`);
  expect(unmeasured, 'figures the block did not measure').toEqual([]);
  // One pair gated (Q21 item 4; M1.5d Task 12c), after the table is written: the attention words on a label's pill reach
  // §5.2.2.7's 6:1 over every ground the block reads, the fresh track's ellipse outline the hardest, under 6:1 on a pill
  // of 0.85. The dimmed label stays under it, governed by D3's 4.5:1; every other figure here stays reported.
  const attentionOnPill = textContrast.pairs.find((p) => p.ink === '--attention' && p.ground === 'a label pill over lit terrain')!;
  expect(attentionOnPill.least!.ratio, `the attention words on a label's pill over ${attentionOnPill.least!.over}`).toBeGreaterThanOrEqual(6);
});
