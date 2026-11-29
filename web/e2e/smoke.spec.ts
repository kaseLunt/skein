import AxeBuilder from '@axe-core/playwright';
import { type BrowserContext, type Locator, type Page, expect, test } from '@playwright/test';
import { FIT_INSET, TILT_3D, distanceForMpp } from '../src/scene/cameraMath';
import { MIN_MPP } from '../src/scene/controls';
import { ringSquare } from '../src/scene/contextRing';
import { FLY_MS } from '../src/scene/flight';
import { GRID_FINE_MPP, GRID_SAMPLE_M, gridLines } from '../src/scene/grid';
import { IMAGERY_CAPTION, IMAGERY_FETCH_MS } from '../src/scene/imagery';
import { COLORS } from '../src/scene/palette';
import { MARK, PICK_PX } from '../src/scene/marks';
import { EXTENTS } from '../src/scene/symbolGeometry';
import { LINK, LINK_STRIDE, TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE } from '../src/transport/frame';
import { trackPriorityInput, watchAreaInput } from '../src/transport/inputs';
import type { SimEvent, StationDroneInfo, TerrainHeader } from '../src/transport/types';
import { HELD_SINCE_TITLE } from '../src/ui/cardText';
import { dtg, dtgTitle } from '../src/ui/dtg';
import { formatClock } from '../src/ui/format';
import { NAME_PROBLEM } from '../src/ui/glyphs';
import { type StripForms, type StripWidths, stripLayout } from '../src/ui/stripLayout';
import { STRICT_PX } from '../src/ui/areaPlaces';
import { GRID_NORTHING, KEY, KEY_SPAN, TRACK_ORIGIN, trackOfKey } from '../src/ui/labelKeys';
import { FAR_GAP_PX, FAR_SLOT, LABEL_GAP_PX, MAX_LABEL_ALTS, NEAR_GAP_PX, SLOTS } from '../src/ui/labelSolver';
import type { LabelRead } from '../src/ui/LabelLayer';
import { PRIORITY } from '../src/ui/labels';
import { TRACK_AGE_TITLE } from '../src/ui/lists';
import { FRAME } from '../src/ui/layout';
import { gridText, utmFrameOf } from '../src/ui/mgrs';
import { FIGURE_HZ, FIGURE_MS, PULSE_MS } from '../src/ui/rates';
import { TOAST_MS } from '../src/ui/alerts';
import { LANES, LANE_GAP_PX, LANE_NAMES, LANE_OF, LANE_PX, THUMB_PX, jumpNotice, laneAt, laneBox, markOf, prevEvent, stripHeightPx, stripX, tipLeft } from '../src/ui/timelineMath';
import { numberName, ownName } from '../src/ui/trackNames';
import { SNAPSHOT_INTERVAL } from '../src/worker/session';
import { LOOP_MS } from '../src/worker/timeline';
import { bannerCovered, ciTimeout, droneAt, framesSettled, furnitureProblems, labelKeys, labelScene, labelsOutside, mutedText, openGround, symbolsUnder } from './frame';
import { holdNotices } from './notices';
import { decodePng } from './png';

type Vec2 = { e: number; n: number };
type PatrolInput = { SetPatrolArea: { center: Vec2; radius: number } };
type WatchInput = { AddWatchArea: { name: string; priority: number; polygon: Vec2[] } };
type PriorityInput = { SetTrackPriority: { track: { origin: number; seq: number }; high: boolean } };

interface TestDroneInfo {
  record: { activity: string; slot: unknown; alternatives: unknown[]; claims: unknown[]; reason: unknown };
}

interface TestStore {
  setState(partial: Partial<ReturnType<TestStore['getState']>>): void;
  subscribe(cb: (state: ReturnType<TestStore['getState']>, prev: ReturnType<TestStore['getState']>) => void): () => void;
  getState(): {
    curr: {
      tick: number;
      drones: Float32Array;
      vehicles: Float32Array;
      tracks: Float32Array;
      links: Float32Array;
      fleet: Float32Array;
      /** The station's knowledge of each drone it has heard (M2a Task 4): `CONTACT_STRIDE` codes a row, `contact` 1 when silent. */
      contact: Float32Array;
      /** The Mesh readout's row (M2a Task 4): heard, fleet, groups out, longest silent (s), the station's antenna (m). */
      mesh: Float32Array;
      stats: { preview: boolean; ticksStepped: number };
    } | null;
    session: {
      durationTicks: number;
      tickHz: number;
      drones: number;
      vehicles: number;
      /** The scenario as loaded; a contested world's mast, when it has one (M2a: Far Valleys raises its 90 m mast at 481 s). */
      scenario: { name: string; mast?: { height_m: number; up_at_s: number } };
      terrain: { header: TerrainHeader };
      frameStrides: Record<string, number>;
      stale_after_s: number;
    } | null;
    transport: {
      send(input: PatrolInput | WatchInput | PriorityInput): Promise<number>;
      query(kind: 'digest', id: number): Promise<string>;
      query(
        kind: 'memory',
        id: number,
      ): Promise<{ tick: number; horizon: number; reach: number; snapshots: number; snapshotBytes: number; budgetBytes: number; wasmBytes: number }>;
      query(kind: 'drone', id: number): Promise<TestDroneInfo | null>;
      query(
        kind: 'view',
        id: number,
      ): Promise<{
        view: {
          id: number;
          tracks: { id: { origin: number; seq: number }; confirmed: boolean }[];
          intent_version: number;
          intent: { areas: { name: string }[] };
        };
        coverage: Uint16Array;
      } | null>;
    } | null;
    events: { tick: number; kind: Record<string, unknown> }[];
    /** The latest trail layer a frame brought (build notes §2.3; L17). */
    trails: { tick: number; rows: number; data: Float32Array } | null;
    selection: { kind: string; id?: number; origin?: number; seq?: number } | null;
    /** What a list row's hover or focus rings on the map (R8). */
    hover: object | null;
    /** The drones the last jump named, and when (F34, R13; L17). */
    named: { drones: number[]; at: number } | null;
    pending: { tick: number | null; input: Record<string, unknown> }[];
    sendInput(input: PatrolInput | WatchInput | PriorityInput): Promise<void>;
    viewResult: { view: { tick: number } } | null;
    droneInfo: { id: number; tick: number } | null;
    setDroneInfo(info: { id: number; tick: number } | null): void;
    /** The station's answer about the selected drone, Picture and Truth (M2a Task 9), and the setter its poller calls. */
    stationInfo: { id: number; tick: number } | null;
    setStationInfo(info: { id: number; tick: number } | null): void;
    select(selection: { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number } | null): void;
    playing: boolean;
    /** Whether a watch area is being drawn (`W`; the rail's Watch area). */
    drawing: boolean;
    horizon: number;
    /** Start and seek landings (`receiveFrame`). */
    seeks: number;
    toast: string | null;
    showToast(text: string | null): void;
    jumpNote: string | null;
    rate: number;
    viewMode: 'map' | '3d';
    /** The display-only context ring, once loaded (design §4.4 TR6). */
    context: object | null;
    receiveFrame(frame: object, now: number): void;
    seek(tick: number): Promise<void>;
    setRate(ticksPerSecond: number): void;
    play(): void;
    pause(): void;
    /** Whether the selected drone's footprint is drawn (`DronePanel`'s Footprint). */
    showFootprint: boolean;
    toggleFootprint(): void;
    /**
     * The Layers panel's toggles (M1.5c Task 13; C13): what each layer that may hide shows; the MGRS grid's off at the start
     * (M1.5d Task 4), as is the Comms layer, Truth's true radio links (M2a Task 11; `C`).
     */
    layers: Record<'contours' | 'roads' | 'context' | 'trails' | 'links' | 'errorLines' | 'grid' | 'comms', boolean>;
    toggleLayer(id: 'contours' | 'roads' | 'context' | 'trails' | 'links' | 'errorLines' | 'grid' | 'comms'): void;
    /** The basemap asked for, its loaded drape, its load's state, and the switch (M1.5d Task 3; design §4.4 F14). */
    basemap: 'relief' | 'imagery';
    imagery: object | null;
    imageryState: 'idle' | 'loading' | 'failed';
    /** Counts the notices shown, and their clears. */
    toastSeq: number;
    setBasemap(b: 'relief' | 'imagery'): void;
    /** The acknowledged annunciations, each `ackKey` with the tick it names (M1.5c Task 6). */
    acks: Map<string, number>;
    ackAlert(key: string): void;
    /** The entry the Alerts panel brings into view and focuses, and the request for it (M1.5c Task 7). */
    alertFocus: string | null;
    focusAlert(key: string | null): void;
    /** Whether that request takes the keyboard's focus, and the order card the Orders panel brings into view (Task 10 fix round). */
    alertFocusTakes: boolean;
    orderReveal: number | null;
    setListPanel(panel: string | null): void;
    /** The tick of the latest frame that was no seek's preview (`receiveFrame`). */
    landed: number | null;
    /** The list slot's panel (M1.5b Task 4; M1.5c Task 7's Alerts among them), null collapsed. */
    listPanel: string | null;
    /** The session's UTC start, ms (M1.5c Task 5). */
    epochMs: number;
    /** The lens (spec §7.3), and the switch to one (View as takes the selected drone). */
    lens: 'picture' | 'truth' | 'view';
    setLens(lens: 'picture' | 'truth' | 'view'): void;
    /** The red toast and its count of raises (M1.5c Task 8), and the call that raises or closes it. */
    alertToast: { entries: { key: string; ackKey: string; number: number }[]; onset: number; seq: number } | null;
    showAlertToast(t: unknown): void;
  };
}

interface TestMarks {
  count: number;
  kind: Uint8Array;
  a: Float64Array;
  b: Float64Array;
  x: Float32Array;
  y: Float32Array;
  visible: Uint8Array;
  cell: Uint8Array;
  /** Behind the 3D camera, its projection mirrored (review I-3). */
  behind: Uint8Array;
  /** A drone's height above the ground under it, m. */
  value: Float32Array;
  /** A track's station number (F38), 0 for none. */
  num: Float64Array;
}

/** The mission areas drawn (`scene/Areas.tsx`): their labels, and how many outlines are dashed as pending. */
interface TestAreas {
  anchors: { text: string; pending: boolean; along: Float32Array | Float64Array | number[] }[];
  dashed: number;
}

/**
 * The MGRS grid's figures shown (D3): each label in `KEY.grid`'s span, read by its number (a track's prefix, `1`, starts
 * the grid's `11` too), with its line's axis (a northing's key adds `GRID_NORTHING`), its words, and its left edge on the
 * stage, px.
 */
function gridFigures(page: Page): Promise<{ axis: 'e' | 'n'; text: string; x: number }[]> {
  return page.evaluate(
    ({ start, span, northing }) => {
      const stage = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
      return [...document.querySelectorAll<HTMLElement>('.label:not([hidden])')].flatMap((el) => {
        const id = Number(el.dataset.key) - start;
        const x = el.getBoundingClientRect().left - stage.left;
        return id >= 0 && id < span ? [{ axis: id >= northing ? ('n' as const) : ('e' as const), text: el.textContent ?? '', x }] : [];
      });
    },
    { start: KEY.grid, span: KEY_SPAN, northing: GRID_NORTHING },
  );
}

/** How many pairs of shown labels overlap (spec §9 rule 4): none should. */
function labelOverlaps(page: Page): Promise<number> {
  return page.evaluate(() => {
    const boxes = [...document.querySelectorAll('.label:not([hidden])')].map((el) => el.getBoundingClientRect());
    let n = 0;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) n++;
      }
    }
    return n;
  });
}

/**
 * A test's budget on CI. Each test states its own: its time here × 5.5 (frames drawn in software on CI) × 1.6. GitHub's
 * runners also vary about 2× from one run to the next (PR #6: the same shard took 5.8 min, then 11.1 min), so on CI
 * the budget doubles. A budget only bounds a hang; no test measures speed with it.
 */
const onCi = (ms: number) => (process.env.CI ? 2 * ms : ms);

/** The platform fonts that drew the text of the element `selector` (CDP `CSS.getPlatformFontsForNode`). */
async function platformFonts(page: Page, selector: string): Promise<string[]> {
  // `CSS.getPlatformFontsForNode` reads the layout as it stands and does not run one. Text set or a
  // label un-hidden since the last layout has no glyph runs yet and reads as no fonts at all, which
  // a CI runner drawing in software, its frames far apart, can catch. So lay the page out first.
  await page.locator(selector).first().evaluate((el) => el.getBoundingClientRect());
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument');
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  await cdp.detach();
  return fonts.map((f) => f.familyName);
}

/** Valley Watch, seed 1, at `width × height` (1600 × 900 by default), paused at T+05:10, drawn. */
async function atFiveTen(page: Page, width = 1600, height = 900): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/?lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3100);
  });
  await framesSettled(page);
}

/** What the scene drew last (`scene/sceneStats.ts`): the six layers the Layers panel toggles among it (M1.5c Task 13), the basemap, and M2a's Comms layer and outlines. */
interface TestSceneStats {
  trailSegments: number;
  drSegments: number;
  trailBuilds: number;
  footprintLoops: number;
  footprintClipped: number;
  footprintBuilds: number;
  pulsesDrawn: number;
  linkSegments: number;
  roadSegments: number;
  contextShown: number;
  contourAlpha: number;
  errorLineSegments: number;
  /** 1 while the terrain draws the Imagery drape, else 0 (M1.5d Task 3). */
  imageryOn: number;
  /** The MGRS grid's segments drawn, 0 while it is off or in 3D (M1.5d Task 4), only those in view (M1.5d Task 10). */
  gridSegments: number;
  /** Their step, 100 or 1000 m; 0 while none is drawn (M1.5d Task 10). */
  gridStep: number;
  /** Truth's true radio links drawn, what the Comms layer's five sets drew; 0 while it is off or outside Truth (M2a Task 11). */
  commsSegments: number;
  /** Of those, the cut links' halves, drawn broken only at the selected drone (Task 13 review I-1). */
  commsBroken: number;
  /** The out-of-contact groups' outlines drawn, both their sets; 0 in Truth with the Comms layer on, and under View as (M2a Task 11). */
  outlineSegments: number;
}

declare global {
  interface Window {
    __skeinStore: TestStore;
    __skeinMarks: TestMarks;
    __skeinAreas: TestAreas;
    __skeinStage: { left: number; top: number; right: number; bottom: number; epoch: number };
    /** What the camera shows (`scene/CameraRig.tsx` `view`): the canvas's footprint on the map, at two levels. */
    __skeinView: { footprint: Float64Array; width: number; height: number; azimuth: number; polar: number; mpp: number; maxMpp: number; mode: 'map' | '3d'; moving: boolean };
    /** The camera's moves (`scene/CameraRig.tsx` `flight`, F35): the one asked for, the one running, and when the latest ended. */
    __skeinFlight: { asked: object | null; goal: object | null; doneAt: number };
    /** The frames the canvas has drawn, on demand, and how to ask it for one (`scene/demand.ts`, Task 8b). */
    __skeinRender: { frames: number; request(): void };
    /** What the scene drew last (`scene/sceneStats.ts`, M1.5b): the trail segments in the latest frame among them, solid and dotted. */
    __skeinSceneStats: TestSceneStats;
    /** The Imagery loader's per-file bound, ms, which a test shortens to time out a stalled file (M1.5d Task 3 fix round, m-4). */
    __skeinImagery: { fetchMs: number };
    /**
     * The label layer's figure clock (`ui/figureClock.ts`; PR #10's CI fix): its period, ms, `FIGURE_MS` unless a test lengthens
     * it or holds it (`Infinity`), and the ticks it has struck.
     */
    __skeinFigureClock: { ms: number; ticks: number };
  }
}

// The tests open the app with `lookahead=0`, but for the look-ahead's own and this first one, which
// loads the app as it ships: the look-ahead keeps the worker busy about 70 % of a core, and CI has two.
// Those three state their timeouts from their slowest of ten runs here pinned to two cores
// (`start /affinity`, one worker). CI runs about 3.6× slower than this machine, 1.36× of it from
// having two cores (this suite pinned: 185.4 s of tests against 136.6 s), so about 2.65× on top.
// A test that mostly clicks and queries a paused scene runs slower still there: each input and query
// waits out a frame, which headless Chromium draws in software (SwiftShader), about 140 ms here. The
// symbol-click test ran 5.5× slower in CI run 36644280534: 11 s here, and its 60 s ran out at its last check.

test('loads the test world, renders and simulates without errors', async ({ page }) => {
  // 0.99 s at most pinned, so about 2.6 s on CI, and a cold first load: 15 s.
  test.setTimeout(15_000);
  // Each wait's own limit: 10 s, about 4× the 2.6 s (expect's default 5 s is under 2×). The test's
  // 15 s covers the waits together, so after a slow first wait it can bind before a later one's 10 s.
  const within = { timeout: 10_000 };
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?scenario=/test-ridges.json&seed=1');
  await expect(page.locator('.scene canvas')).toBeVisible(within);
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) > 20, undefined, within);
  await expect(page.getByTestId('clock')).not.toHaveText('T+00:00', within);
  expect(errors).toEqual([]);
});

test('the HUD sums up custody and the timeline marks and steps through events', async ({ page }) => {
  // About 30.9 s here at its slowest, over two or more runs on one worker with the machine quiet (Task 8's suite
  // timing, pre-flight M4): it seeks Valley Watch 3,100 ticks at 1500 × 720, then steps the timeline through frames
  // drawn in software. Re-timed with M1.5c Task 10's lanes, their buttons, nine hovers and its fix round's seek to 3,400
  // and lane click: 14.5–16.0 s alone over three runs. Re-timed with M2a Task 15's seek back to 3,329, its planted order
  // and its review's click on the Orders lane: 18–21 s (18.1–18.6 s alone over three runs; 21.3 s once in the full suite,
  // before the Orders click), under that figure, which stays the budget's. The larger canvas and the context ring make every Valley Watch frame
  // costlier, and frames drawn in software run ~5.5× slower on CI, so 30.9 s × 5.5 × 1.6 = 272 s.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(30_900 * 5.5 * 1.6))));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  // The rates as buttons (design §3.2), at the narrowest size that is not the laptop's: its canvas 18 % larger than at the
  // default 1280 × 720, not the 66 % of 1600 × 900 (pre-flight M3).
  await page.setViewportSize({ width: 1500, height: 720 });
  await page.goto('/?lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  // To tick 5,300, not T+05:10's 3,100: the first head at which seed 1's log holds a confirmation with no other mark
  // within 8 px of it on the strip, which the hover check below stands on (T019's at 5,243, the marks nearest it at 3,939
  // and 5,766). Since a claim is read by position (v0.3.2) the log to 3,100 has none: T013's at 1,602 has a handoff 116
  // ticks before it, about 7 px here.
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(5300);
  });
  // "N/12 held": the vehicles the scenario declares.
  await expect(page.getByTestId('custody')).toHaveText(/^\d+\/12( held| · duplicates)$/);
  await expect(page.getByTestId('custody')).toHaveAttribute('title', /12 declared in the exercise/);
  await expect(page.getByTestId('fleet')).toHaveText(/^\d+ custody · \d+ search$/);
  // Nothing played since the seek: the rate waits for a simulated second rather than span the jump
  // (C7), a dash where its figure goes, and the tooltip says when it is measured (#8).
  await expect(page.getByTestId('message-rate')).toHaveText('— msg/s·drone');
  await expect(page.getByTestId('message-rate')).toHaveAttribute('title', /^Measured once 1 s has played since the start or the latest seek: /);
  // Truth: the evaluator's count, labelled as such.
  await page.keyboard.press('2');
  await expect(page.getByTestId('custody')).toHaveText(/^\d+\/12 in custody · evaluator$/);
  await page.keyboard.press('1');
  await expect(page.getByTestId('custody')).toHaveText(/^\d+\/12( held| · duplicates)$/);
  // At 720 px the strip keeps all lanes (F32; C10 folds them at 630), including M2b's Exercise lane.
  // Each stays 8 px tall and 2 px apart, and the slider stays 2 px below the derived strip height.
  const laneCount = LANES.length, laneHeight = stripHeightPx(laneCount);
  const lanesCanvas = page.getByTestId('event-strip');
  await expect(lanesCanvas).toHaveAttribute('data-lanes', String(LANES.length));
  const stripBox = (await page.locator('.event-strip').boundingBox())!;
  const sliderBox = (await page.getByRole('slider', { name: 'Simulation time' }).boundingBox())!;
  expect([(await lanesCanvas.boundingBox())!.height, stripBox.height, sliderBox.y - (stripBox.y + stripBox.height)]).toEqual([laneHeight, laneHeight, 2]);
  const log = await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    return { events: s.events as SimEvent[], duration: s.session!.durationTicks, hz: s.session!.tickHz };
  });
  const markedEvents = log.events.filter((e) => markOf(e) !== null);
  // Each mark's button stands over its tick's first mark in that mark's lane, so its focus ring rings the mark.
  const buttons = await page
    .getByRole('toolbar', { name: 'Events' })
    .getByRole('button')
    .evaluateAll((els) => els.map((el) => ({ tick: Number((el as HTMLElement).dataset.tick), top: (el as HTMLElement).offsetTop, height: (el as HTMLElement).offsetHeight })));
  const laneOfTick = (tick: number) => laneBox(markOf(markedEvents.find((e) => e.tick === tick)!)!, laneCount, laneHeight);
  expect(buttons.map((b) => [b.tick, b.top, b.height])).toEqual(buttons.map((b) => [b.tick, laneOfTick(b.tick).top, laneOfTick(b.tick).height]));
  // The premise: buttons in the Tracks and the Custody lanes both.
  expect(new Set(buttons.map((b) => laneAt(b.top + b.height / 2, laneCount, laneHeight)))).toEqual(new Set(['tracks', 'custody']));
  // Hovering a lane where it holds no mark names the lane in the notice line (design §4.3): the first tick past the first
  // mark with no mark within 8 px in any lane, the Orders lane 24 px down the strip.
  const xs = markedEvents.map((e) => stripX(e.tick, log.duration, stripBox.width, THUMB_PX));
  let clear = markedEvents[0].tick + 1;
  while (xs.some((x) => Math.abs(x - stripX(clear, log.duration, stripBox.width, THUMB_PX)) <= 8)) clear++;
  const clearX = stripBox.x + stripX(clear, log.duration, stripBox.width, THUMB_PX);
  const laneTip = page.getByRole('tooltip');
  await page.mouse.move(clearX, stripBox.y + 24);
  await expect(laneTip).toHaveText('Orders lane: operator inputs the station applied');
  // In the notice line, under the slider; nothing to click, so no pointer.
  const [laneTipBox, noteBox] = [(await laneTip.boundingBox())!, (await page.getByTestId('jump-notice').boundingBox())!];
  expect(Math.abs(laneTipBox.y - noteBox.y)).toBeLessThanOrEqual(0.5);
  await expect(page.locator('.event-strip')).not.toHaveClass(/over-mark/);
  // The other lanes by name at the same tick, top to bottom; the 2 px gap between two lanes names none.
  for (const [index, lane] of LANES.entries()) {
    const top = stripBox.y + index * (LANE_PX + LANE_GAP_PX);
    await page.mouse.move(clearX, top + LANE_PX / 2);
    await expect(laneTip).toHaveText(LANE_NAMES[lane]);
    if (index < LANES.length - 1) {
      await page.mouse.move(clearX, top + LANE_PX + LANE_GAP_PX / 2);
      await expect(laneTip).toHaveCount(0);
    }
  }
  // A hover takes only its own lane's marks: over a confirmation alone at its tick (no other mark within 8 px), the
  // Orders lane is still named, and the Tracks lane names the confirmation.
  const lone = markedEvents.find((e, i) => 'TrackConfirmed' in e.kind && xs.every((x, j) => j === i || Math.abs(x - xs[i]) > 8))!;
  expect(lone, 'premise: a confirmation with no other mark within 8 px').toBeDefined();
  const loneX = stripBox.x + stripX(lone.tick, log.duration, stripBox.width, THUMB_PX);
  await page.mouse.move(loneX, stripBox.y + 24);
  await expect(laneTip).toHaveText(LANE_NAMES.orders);
  await page.mouse.move(loneX, stripBox.y + 4);
  await expect(laneTip).toHaveText(new RegExp(`^${formatClock(lone.tick, log.hz).replace('+', '\\+')} · \\S+ confirmed$`));
  await expect(page.locator('.event-strip')).toHaveClass(/over-mark/);
  // The 2 px gaps between the lanes name nothing, even right over a mark (Task 10 review R4).
  await page.mouse.move(loneX, stripBox.y + 9);
  await expect(laneTip).toHaveCount(0);
  await page.mouse.move(loneX, stripBox.y + 19);
  await expect(laneTip).toHaveCount(0);
  await page.mouse.move(stripBox.x + stripBox.width / 2, stripBox.y - 40);
  await expect(laneTip).toHaveCount(0);
  // Next event: from 3 s before a track's first detection, the next mark is no later than it.
  const detection = await page.evaluate(() => {
    const e = window.__skeinStore.getState().events.find((x) => x.tick > 100 && 'TrackConfirmed' in x.kind);
    return e!.tick;
  });
  await page.evaluate((t) => window.__skeinStore.getState().seek(t - 30), detection);
  // Where the stage, the event strip, the slider and the jump line stand, before and after a jump.
  const boxes = async () => {
    const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
    const slider = (await page.getByRole('slider', { name: 'Simulation time' }).boundingBox())!;
    return { stage: await box('stage'), strip: await box('event-strip'), slider, note: await box('jump-notice') };
  };
  const before = await boxes();
  // Behind the head, its mark stands on the slider, under the lanes (`--lanes-h`).
  await expect(page.getByTestId('head-mark')).toBeVisible();
  expect((await page.getByTestId('head-mark').boundingBox())!.y).toBe(before.slider.y);
  // Held (`holdNotices`), so the boxes after are measured with the notice showing, and a notice the
  // jump put over the stage would still be there to count, on a machine of any pace.
  const release = await holdNotices(page);
  await page.keyboard.press(']');
  // The jump says what it landed on (C6), in the timeline's own line: outside the stage, where it can
  // hide no label, and in space kept for it, so nothing moves when it shows (review Minor 2).
  const note = page.getByTestId('jump-notice');
  await expect(note).toHaveText(/^Jumped to T\+\d\d:\d\d · \S/);
  const said = (await note.textContent())!;
  await expect(note).toHaveAttribute('role', 'status');
  const after = await boxes();
  await expect(note).toHaveText(said);
  expect(after.note.y, 'the notice lies below the stage').toBeGreaterThanOrEqual(after.stage.y + after.stage.height);
  expect(after).toEqual(before);
  expect(await page.getByTestId('toast').count(), 'no notice over the stage').toBe(0);
  await release();
  await page.waitForFunction((t) => (window.__skeinStore.getState().curr?.tick ?? 0) > t - 30, detection);
  const next = await page.evaluate(() => window.__skeinStore.getState().curr!.tick);
  expect(next).toBeLessThanOrEqual(detection);
  // Previous event: more than a second back.
  await page.keyboard.press('[');
  await page.waitForFunction((t) => (window.__skeinStore.getState().curr?.tick ?? t) < t - 10, next);
  // Rates step with , and . between 1× and 16×.
  const speed = page.getByRole('group', { name: 'Playback speed' });
  await page.keyboard.press('.');
  await expect(speed.getByRole('button', { name: '8×' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press(',');
  await page.keyboard.press(',');
  await expect(speed.getByRole('button', { name: '2×' })).toHaveAttribute('aria-pressed', 'true');
  // Still nothing played since the jumps: waiting. A simulated second played: the number again (C7).
  await expect(page.getByTestId('message-rate')).toHaveText('— msg/s·drone');
  await page.evaluate(() => window.__skeinStore.getState().play());
  await expect(page.getByTestId('message-rate')).toHaveText(/^\d+\.\d msg\/s·drone$/);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  // A click on a lane's mark jumps to that lane's mark at its tick, the one its hover names, not the tick's first mark in
  // any lane (Task 10 review m-3). Seed 1 has no tick with marks in two lanes since M2a Task 15, which logs each custody
  // take when the taker's heartbeat reaches the station. So an order makes the shared tick: a patrol area sent paused at
  // 6,818 is applied at 6,819, its mark in the Orders lane on the tick of the first handoff past the head with no other
  // within a pixel of it in the Custody lane (D12's T020 to D2; the four from 5,766 to 5,774 stand on one pixel, and a
  // click there names the first). A seek simulates past it; the click on the handoff, in the Custody lane, names it first
  // and selects its track. (The handoff was at 3,330, the order sent at 3,329, before v0.3.2.)
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(6818);
  });
  await page.waitForFunction(() => window.__skeinStore.getState().landed === 6818, undefined, { timeout: 20_000 });
  const order: PatrolInput = { SetPatrolArea: { center: { e: 1800, n: 1800 }, radius: 500 } };
  await page.evaluate((input) => window.__skeinStore.getState().sendInput(input), order);
  await page.evaluate(() => window.__skeinStore.getState().seek(6890));
  await page.waitForFunction(() => window.__skeinStore.getState().landed === 6890, undefined, { timeout: 20_000 });
  const twoLanes = await page.evaluate(() => window.__skeinStore.getState().events as SimEvent[]);
  const lanesAt = (tick: number) => twoLanes.filter((e) => e.tick === tick && markOf(e) !== null).map((e) => LANE_OF[markOf(e)!]);
  const sharedTick = twoLanes.find((e) => markOf(e) !== null && new Set(lanesAt(e.tick)).size > 1)?.tick;
  expect([sharedTick, sharedTick === undefined ? [] : lanesAt(sharedTick)], 'premise: the order and a handoff share 6,819').toEqual([6819, ['orders', 'custody']]);
  const handoff = twoLanes.find((e) => e.tick === sharedTick && markOf(e) === 'handoff')!.kind as { Custody: { drone: number; from: number; number: number; track: { origin: number; seq: number } } };
  const releaseShared = await holdNotices(page);
  await page.mouse.click(stripBox.x + stripX(sharedTick!, log.duration, stripBox.width, THUMB_PX), stripBox.y + 14);
  await expect(page.getByTestId('jump-notice')).toHaveText(`Jumped to ${formatClock(sharedTick!, log.hz)} · D${handoff.Custody.from} → D${handoff.Custody.drone} · ${numberName(handoff.Custody.number)} (and 1 more)`);
  // Selected by the station number the handoff names, which the selection keeps (F38; Task 17's ruling).
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().selection)).toEqual({ kind: 'track', ...handoff.Custody.track, number: handoff.Custody.number });
  // And a click on the Orders lane's mark at the same tick acts on the order, not the handoff: the click follows the lane
  // under the pointer, not one lane wired in, nor the tick's last mark (Task 15 review m-3).
  await page.mouse.click(stripBox.x + stripX(sharedTick!, log.duration, stripBox.width, THUMB_PX), stripBox.y + 24);
  await expect(page.getByTestId('jump-notice')).toHaveText(`Jumped to ${formatClock(sharedTick!, log.hz)} · Patrol area (and 1 more)`);
  await releaseShared();
  await page.mouse.move(stripBox.x + stripBox.width / 2, stripBox.y - 40);
  // At the live edge nothing is simulated beyond: next is disabled and says why.
  await page.evaluate(() => window.__skeinStore.getState().seek(window.__skeinStore.getState().horizon));
  const nextButton = page.getByRole('button', { name: 'Next event' });
  await expect(nextButton).toBeDisabled();
  await expect(nextButton).toHaveAttribute('title', 'No event simulated yet');
  await page.keyboard.press('?');
  await expect(page.getByTestId('keys')).toContainText('Next event');
  await expect(page.getByTestId('keys')).toContainText('Play or pause');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('keys')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the strip's hover tip and the jump notice never show together in their shared line (rule 4)", async ({ page }) => {
  // About 11.4 s here at its slowest, over two or more runs on one worker with the machine quiet (Task 8's suite
  // timing, pre-flight M4): the tip checked at both ends of the strip after a seek to 1,800. Re-timed with each mark
  // hovered in its lane (M1.5c Task 10): 6.4–6.7 s alone over three runs, under that figure, which stays the budget's. The
  // larger canvas and the context ring make every Valley Watch frame costlier, and frames drawn in software run ~5.5×
  // slower on CI, so 11.4 s × 5.5 × 1.6 = 101 s.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(11_400 * 5.5 * 1.6))));
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  // A notice clears itself after 4 s, which CI's round trips below can outlast (each waits out a
  // frame drawn in software): held, so the test sees the tip hide it.
  await holdNotices(page);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(1800);
  });
  await page.keyboard.press('[');
  const note = page.getByTestId('jump-notice');
  await expect(note).toHaveText(/^Jumped to T\+\d\d:\d\d · /);
  const said = (await note.textContent())!;
  // The mark nearest the middle of the notice's words, from the event log, placed as the strip
  // places it: under the words when any mark is, where the tip would draw over them.
  const strip = (await page.getByTestId('event-strip').boundingBox())!;
  const seen = await page.evaluate(() => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('[data-testid="jump-notice"]')!);
    const words = range.getBoundingClientRect();
    const s = window.__skeinStore.getState();
    return { left: words.left, right: words.right, events: s.events, duration: s.session!.durationTicks };
  });
  const middle = (seen.left + seen.right) / 2;
  // Each mark where the strip draws it: along the strip as the thumb stands for its tick, and down it in its lane (F32).
  const lanes = Number(await page.getByTestId('event-strip').getAttribute('data-lanes'));
  const laneY = (e: SimEvent) => {
    const box = laneBox(markOf(e)!, lanes, stripHeightPx(lanes));
    return strip.y + box.top + box.height / 2;
  };
  const marks = seen.events.filter((e) => markOf(e as SimEvent) !== null).map((e) => ({ x: strip.x + stripX(e.tick, seen.duration, strip.width, THUMB_PX), y: laneY(e as SimEvent) }));
  const xs = marks.map((m) => m.x);
  expect(xs.length, 'marks on the strip').toBeGreaterThan(0);
  const mid = marks.reduce((best, m) => (Math.abs(m.x - middle) < Math.abs(best.x - middle) ? m : best));
  const x = mid.x;
  const tip = page.getByRole('tooltip');
  /**
   * Hovers the mark at `markX`, in its lane at `markY`, and reads the tip: where it stands on the strip, px from its left,
   * and the timeline's other controls it meets (design §4.3, pre-flight L5). It shares their height in the derived timeline band, so
   * only standing on the strip keeps it off them: M1's centred tip reached under the Next-event button's lower 7 px.
   */
  const tipAt = async (markX: number, markY: number) => {
    await page.mouse.move(markX, markY);
    await expect(tip).toBeVisible();
    return page.evaluate(() => {
      const t = document.querySelector('[role="tooltip"]')!.getBoundingClientRect();
      const s = document.querySelector('.event-strip')!.getBoundingClientRect();
      const meets = [...document.querySelectorAll<HTMLElement>('.timeline button, .timeline select, .timeline .clock')]
        .filter((el) => {
          const b = el.getBoundingClientRect();
          return t.left < b.right && t.right > b.left && t.top < b.bottom && t.bottom > b.top;
        })
        .map((el) => el.getAttribute('aria-label') ?? el.textContent);
      return { left: t.left - s.left, right: t.right - s.left, width: t.width, strip: s.width, meets };
    });
  };
  const middleTip = await tipAt(x, mid.y);
  // The tip names the mark as the strip does; the notice, still set, is hidden while it shows.
  await expect(tip).toHaveText(/^T\+\d\d:\d\d · /);
  await expect(note).toHaveText(said);
  await expect(note).toBeHidden();
  // Centred on its mark (the one nearest the pointer, within `HOVER_PX`), unless that would take it off the strip.
  expect(Math.abs(middleTip.left - tipLeft(x - strip.x, middleTip.width, strip.width))).toBeLessThanOrEqual(5);
  expect(middleTip.meets).toEqual([]);
  // Off the mark, the tip goes and the notice shows again, its words unchanged.
  await page.mouse.move(strip.x + strip.width / 2, strip.y - 40);
  await expect(tip).toHaveCount(0);
  await expect(note).toBeVisible();
  await expect(note).toHaveText(said);
  // The leftmost mark: the tip is held in at the strip's left end, clear of the event buttons.
  const leftmost = marks.reduce((best, m) => (m.x < best.x ? m : best));
  const first = await tipAt(leftmost.x, leftmost.y);
  expect(first.meets).toEqual([]);
  expect(Math.abs(first.left)).toBeLessThanOrEqual(1);
  // The rightmost: the log reaches only T+03:00 here, so a mark of the run's last tick is added to it. The tip is held in
  // at the strip's right end, clear of the clock and the rates.
  await page.mouse.move(strip.x + strip.width / 2, strip.y - 40);
  await expect(tip).toHaveCount(0);
  await page.evaluate(() => {
    const s = window.__skeinStore;
    const end = s.getState().session!.durationTicks;
    s.setState({ events: [...s.getState().events, { tick: end, kind: { TrackConfirmed: { track: { origin: 99, seq: 99 }, number: 99 } } }] });
  });
  const last = await tipAt(strip.x + stripX(seen.duration, seen.duration, strip.width, THUMB_PX), laneY({ tick: seen.duration, kind: { TrackConfirmed: { track: { origin: 99, seq: 99 }, number: 99 } } }));
  // Named by its station number (F38).
  await expect(tip).toHaveText(/ · T099 confirmed$/);
  expect(last.meets).toEqual([]);
  expect(Math.abs(last.right - last.strip)).toBeLessThanOrEqual(1);
});

test('the event strip neither re-renders nor redraws its marks on frames without new events', async ({ page }) => {
  // About 18.4 s here at its slowest, over two or more runs on one worker with the machine quiet (Task 8's suite
  // timing, pre-flight M4): it seeks Valley Watch 3,100 ticks and waits out the strip. Re-timed with M1.5c Task 10's
  // transition frame, the mark's pixels and its fix round's fold and duplicate's pixels: 17.6–18.9 s alone over three runs,
  // past that figure, so 18.9 s is the budget's. The larger canvas and the context ring make every Valley Watch frame
  // costlier, and frames drawn in software run ~5.5× slower on CI, so 18.9 s × 5.5 × 1.6 = 167 s.
  test.setTimeout(onCi(ciTimeout(18_900)));
  await page.goto('/?lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3100);
  });
  const strip = page.getByTestId('event-strip');
  await expect(strip).toHaveAttribute('data-draws', /^[1-9]\d*$/);
  await expect(strip).toHaveAttribute('data-renders', /^[1-9]\d*$/);
  await page.waitForTimeout(600);
  const draws = async () => Number(await strip.getAttribute('data-draws'));
  const renders = async () => Number(await strip.getAttribute('data-renders'));
  const [drawsBefore, rendersBefore] = [await draws(), await renders()];
  const band = page.getByTestId('simulated');
  const bandBefore = await band.getAttribute('data-horizon');
  // Paused, the worker posts no frame: feed the store frames of its own, as playback does, without
  // events, one per display frame so each has its own chance to render. The horizon moves on (the
  // simulated band follows it); the marks neither re-render nor redraw.
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    const c = s.curr!;
    for (let k = 1; k <= 30; k++) {
      s.receiveFrame({ ...c, tick: c.tick + k * 100, events: [], stats: { stepMs: 0, ticksStepped: 100, droneMessages: 0, preview: false, at: 0, horizon: c.tick + k * 100 } }, performance.now());
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
  await page.waitForTimeout(1200);
  expect(await renders()).toBe(rendersBefore);
  expect(await draws()).toBe(drawsBefore);
  expect(await band.getAttribute('data-horizon')).not.toBe(bandBefore);
  // A frame whose one new event is a transition, no mark: the log changed, so the strip renders once more, and it draws
  // nothing (the transitions arrive far more often than marks, and each would otherwise run a pass over nothing).
  await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    const c = s.curr!;
    const event = { tick: c.tick + 1, kind: { CustodyMet: { track: { origin: 99, seq: 99 }, number: 99 } } };
    s.receiveFrame({ ...c, tick: c.tick + 1, events: [event], stats: { stepMs: 0, ticksStepped: 1, droneMessages: 0, preview: false, at: 0, horizon: c.tick + 1 } }, performance.now());
  });
  await expect(strip).toHaveAttribute('data-renders', String(rendersBefore + 1));
  expect(await draws()).toBe(drawsBefore);
  // A frame with a new mark renders and draws once more: that mark, in the Tracks lane alone (F32).
  const confirmed = await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    const c = s.curr!;
    const event = { tick: c.tick + 1, kind: { TrackConfirmed: { track: { origin: 99, seq: 99 }, number: 99 } } };
    s.receiveFrame({ ...c, tick: c.tick + 1, events: [event], stats: { stepMs: 0, ticksStepped: 1, droneMessages: 0, preview: false, at: 0, horizon: c.tick + 1 } }, performance.now());
    return { tick: c.tick + 1, duration: s.session!.durationTicks };
  });
  await expect(strip).toHaveAttribute('data-draws', String(drawsBefore + 1));
  await expect(strip).toHaveAttribute('data-renders', String(rendersBefore + 2));
  // The canvas rows holding the confirmation's yellow within 3 device px of its tick: the Tracks lane's 8 px, and no more.
  const inked = await strip.evaluate((el, { tick, duration, thumb, yellow }) => {
    const c = el as HTMLCanvasElement;
    const dpr = window.devicePixelRatio || 1;
    const x = Math.round(thumb * dpr / 2 + Math.min(1, tick / duration) * (c.width - thumb * dpr));
    const px = c.getContext('2d')!.getImageData(x - 3, 0, 7, c.height).data;
    const rows: number[] = [];
    for (let y = 0; y < c.height; y++) for (let i = 0; i < 7; i++) {
      const k = (y * 7 + i) * 4;
      if (px[k] === yellow[0] && px[k + 1] === yellow[1] && px[k + 2] === yellow[2] && px[k + 3] === 255 && rows[rows.length - 1] !== y) rows.push(y);
    }
    return { rows, dpr };
  }, { ...confirmed, thumb: THUMB_PX, yellow: [0xe8, 0xc5, 0x47] });
  expect(inked.rows).toEqual(Array.from({ length: Math.round(8 * inked.dpr) }, (_, y) => y));
  // Folded (630 px tall, C10), a likely duplicate's drop shares the one lane with orders, in an ink close to theirs: its tick
  // is half the lane, centered, so its form tells it apart (spec §9 rule 1; Task 10 review m-2). Its rows, by the canvas's
  // pixels in the muted ink: the middle 4 of the folded lane's 8, and no others.
  await page.setViewportSize({ width: 1280, height: 630 });
  await expect(strip).toHaveAttribute('data-lanes', '1');
  const duplicate = await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    const c = s.curr!;
    const tick = c.tick + 1000;
    const event = { tick, kind: { TrackDropped: { track: { origin: 98, seq: 98 }, number: 97, last_measured: { e: 0, n: 0, tick: tick - 300 }, neighbor: { number: 96, distance_m: 30 } } } };
    s.receiveFrame({ ...c, tick, events: [event], stats: { stepMs: 0, ticksStepped: 1000, droneMessages: 0, preview: false, at: 0, horizon: tick } }, performance.now());
    return { tick, duration: s.session!.durationTicks };
  });
  const rowsOf = (mark: { tick: number; duration: number }, ink: number[]) =>
    strip.evaluate(
      (el, { tick, duration, thumb, ink }) => {
        const c = el as HTMLCanvasElement;
        const dpr = window.devicePixelRatio || 1;
        const x = Math.round((thumb * dpr) / 2 + Math.min(1, tick / duration) * (c.width - thumb * dpr));
        const px = c.getContext('2d')!.getImageData(x - 3, 0, 7, c.height).data;
        const rows: number[] = [];
        for (let y = 0; y < c.height; y++)
          for (let i = 0; i < 7; i++) {
            const k = (y * 7 + i) * 4;
            if (px[k] === ink[0] && px[k + 1] === ink[1] && px[k + 2] === ink[2] && px[k + 3] === 255 && rows[rows.length - 1] !== y) rows.push(y);
          }
        return { rows, dpr };
      },
      { ...mark, thumb: THUMB_PX, ink },
    );
  const muted = [0x95, 0xa4, 0xb3];
  await expect.poll(async () => (await rowsOf(duplicate, muted)).rows.length).toBeGreaterThan(0);
  const half = await rowsOf(duplicate, muted);
  // Literal geometry, not `laneBox`'s (which the unit test pins): the folded lane's 8 px start 2 px down the 12 px strip, so
  // the half tick spans 4 px from 4 px down.
  expect(half.rows).toEqual(Array.from({ length: Math.round(4 * half.dpr) }, (_, y) => Math.round(4 * half.dpr) + y));
  // The confirmation drawn before the fold, redrawn in the folded lane: its full 8 px.
  const full = await rowsOf(confirmed, [0xe8, 0xc5, 0x47]);
  expect(full.rows).toEqual(Array.from({ length: Math.round(8 * full.dpr) }, (_, y) => Math.round(2 * full.dpr) + y));
});

test('the branch notice shows on the notice line only when an input discards simulated ticks; at the end, next says so', async ({ page }) => {
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  // Held from the load (`holdNotices`): a notice clears itself after 4 s, so a check that none shows counts one shown at
  // any time since, and the branch notice still shows when the check reads it, on a machine of any pace.
  const release = await holdNotices(page);
  const input = watchAreaInput(
    'Test box',
    [
      { e: 1000, n: 1000 },
      { e: 1600, n: 1000 },
      { e: 1600, n: 1600 },
    ],
    2,
  );
  // A seek to 3,000 simulates up to it: an input there, at the horizon, discards nothing. The worker
  // posts any reset before it answers the input.
  await page.evaluate(async (i) => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3000);
    await s.transport!.send(i);
  }, input);
  expect(await page.evaluate(() => window.__skeinStore.getState().jumpNote)).toBeNull();
  expect(await page.getByTestId('toast').count()).toBe(0);
  // Back to 1,000: an input there discards what was simulated from 1,000 to 3,000.
  await page.evaluate(async (i) => {
    const s = window.__skeinStore.getState();
    await s.seek(1000);
    await s.transport!.send(i);
  }, input);
  await expect(page.getByTestId('jump-notice')).toHaveText('Timeline branched at T+01:40; the earlier future is discarded');
  expect(await page.getByTestId('toast').count(), 'the branch notice is chrome, not a notice over the stage').toBe(0);
  await release();
  // The whole run simulated: no later event, rather than none simulated yet.
  await page.evaluate(() => window.__skeinStore.getState().seek(window.__skeinStore.getState().session!.durationTicks));
  await expect(page.getByRole('button', { name: 'Next event' })).toHaveAttribute('title', 'No later event');
});

test('the notice line reads the same words again as a new notice: each in an element of its own in its live region (N-1)', async ({ page }) => {
  // About 0.2 s here at its slowest of three: a Test Ridges load, a seek to 0 and two key presses; frames drawn in
  // software run ~5.5× slower on CI, so 0.2 s × 5.5 × 1.6 = 2 s, under the 60 s floor.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(210 * 5.5 * 1.6))));
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const note = page.getByTestId('jump-notice');
  await expect(note).toHaveAttribute('role', 'status');
  await expect(note).toHaveText('');
  // Held (`holdNotices`), so the first notice is still there when the second comes, on a machine of any pace.
  const release = await holdNotices(page);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(0);
  });
  // At the start, [ twice: the same words, the second time in a new element, which the region announces again.
  await page.keyboard.press('[');
  await expect(note).toHaveText('No earlier event');
  await expect(note.locator('span')).toHaveCount(1);
  const first = await note.locator('span').elementHandle();
  await page.keyboard.press('[');
  await expect.poll(() => first!.evaluate((el) => el.isConnected)).toBe(false);
  await expect(note.locator('span')).toHaveText('No earlier event');
  await release();
});

test('the keys list is a modal dialog: focus moves in and stays, a close button, focus comes back', async ({ page }) => {
  // About 7.5 s here at its slowest of three (7.4–7.5 s; M1.5c Task 10's fix round added the lanes legend's order): a load
  // and a few keys; frames drawn in software run ~5.5× slower on CI, so 7.5 s × 5.5 × 1.6 = 66 s.
  test.setTimeout(onCi(ciTimeout(7_500)));
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const map = page.getByRole('button', { name: 'Map', exact: true });
  await map.focus();
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog).toBeFocused();
  // Its legend names the timeline's lanes top to bottom (notes §4.1; Task 10 review R3).
  await expect(dialog.getByTestId('lanes-legend').getByRole('listitem')).toHaveText(LANES.map(lane => LANE_NAMES[lane]));
  await expect(dialog.locator('dl > div').filter({has: page.locator('dt', {hasText: /^X$/})})).toHaveText('XExercise control (white cell)');
  // While it is open only ? and Esc act (F36): P leaves the view as it is. A key runs in its keydown, so a read after the
  // press sees what it did.
  await page.keyboard.press('p');
  expect(await page.evaluate(() => window.__skeinStore.getState().viewMode)).toBe('map');
  const close = dialog.getByRole('button', { name: 'Close' });
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await close.click();
  await expect(dialog).toHaveCount(0);
  await expect(map).toBeFocused();
  // Closed, P acts again.
  await page.keyboard.press('p');
  expect(await page.evaluate(() => window.__skeinStore.getState().viewMode)).toBe('3d');
});

test('runs the default scenario, Valley Watch, with 50 drones and 12 vehicles that move', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?lookahead=0');
  await expect(page.locator('.scene canvas')).toBeVisible();
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) > 0);
  const sample = () =>
    page.evaluate(() => {
      const s = window.__skeinStore.getState();
      const drones = Array.from(s.curr!.drones);
      return {
        name: s.session!.scenario.name,
        drones: s.session!.drones,
        vehicles: s.session!.vehicles,
        droneFloats: drones.length,
        vehicleFloats: s.curr!.vehicles.length,
        playing: s.playing,
        tick: s.curr!.tick,
        // e, n, u of every drone (DRONE_STRIDE 6: e, n, u, heading, speed, activity).
        positions: drones.filter((_, i) => i % 6 < 3),
      };
    });
  const first = await sample();
  expect(first.name).toContain('Valley Watch');
  expect({ drones: first.drones, vehicles: first.vehicles }).toEqual({ drones: 50, vehicles: 12 });
  // 50 × DRONE_STRIDE (6) and 12 × VEHICLE_STRIDE (6) floats per frame.
  expect({ droneFloats: first.droneFloats, vehicleFloats: first.vehicleFloats }).toEqual({
    droneFloats: 300,
    vehicleFloats: 72,
  });
  expect(first.playing).toBe(true);
  // A later frame, polled: a runner drawing a frame in about a second can post none in a fixed 1.2 s.
  await expect.poll(async () => (await sample()).tick, { timeout: 20_000 }).toBeGreaterThan(first.tick);
  const later = await sample();
  expect(later.tick).toBeGreaterThan(first.tick);
  expect(later.droneFloats).toBe(300);
  expect(later.vehicleFloats).toBe(72);
  expect(later.positions).not.toEqual(first.positions);
  expect(errors).toEqual([]);
});

test('Valley Watch shows operator tracks within ten simulated seconds', async ({ page }) => {
  // A headless run (skein run, seed 1) puts the first track in the operator picture at 0.3 s:
  // vehicle 5 starts inside the launching drones' field of regard. Ten seconds leaves a wide
  // margin and still fails if sensing, tracking, reporting or fusion breaks.
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?lookahead=0');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) >= 100);
  const seen = await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    return { floats: s.curr!.tracks.length, strides: s.session!.frameStrides };
  });
  // TRACK_STRIDE: origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s, high, slots, number.
  expect(seen.floats).toBeGreaterThan(0);
  expect(seen.floats % TRACK_STRIDE).toBe(0);
  expect(seen.strides).toEqual({ drone: 6, vehicle: 6, fleet: 5, track: 14, link: 4, trail: 121, contact: 8, radioLink: 5, mesh: 5 });
  await expect(page.getByTestId('custody')).toHaveText(/\/12/);
  expect(errors).toEqual([]);
});

test('Valley Watch draws custody links and explains a custodian', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?lookahead=0');
  // A headless run (skein run, seed 1) has its first custodian within the first two seconds.
  const linked = await page.waitForFunction(
    () => {
      const curr = window.__skeinStore.getState().curr;
      return curr !== null && curr.links.length > 0 ? curr.tick : 0;
    },
    undefined,
    { timeout: 30_000 },
  );
  const tick = (await linked.jsonValue()) as number;
  const result = await page.evaluate(async (t) => {
    const s = window.__skeinStore.getState();
    // The worker answers a query at its own tick. Playing on, that is later than the frame the
    // link came from, and a short first custody may have ended by then: land back on that tick,
    // replayed exactly, so the query explains the frame that drew the link.
    s.pause();
    await s.seek(t);
    const links = Array.from(window.__skeinStore.getState().curr!.links);
    // LINK_STRIDE (4): drone, origin, seq, kind.
    const info = await s.transport!.query('drone', links[0]);
    return { floats: links.length, info };
  }, tick);
  expect(result.floats % 4).toBe(0);
  expect(['Custody', 'Handover']).toContain(result.info!.record.activity);
  expect(result.info!.record.slot).not.toBeNull();
  expect(result.info!.record.alternatives.length).toBeGreaterThan(0);
  expect(result.info!.record.alternatives.length).toBeLessThanOrEqual(3);
  expect(errors).toEqual([]);
});

test('the event log, the drone view and operator inputs work through the worker', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?lookahead=0');
  // A headless run (skein run, seed 1) puts its first track in the operator picture at 0.3 s.
  await page.waitForFunction(() => window.__skeinStore.getState().events.some((e) => 'TrackConfirmed' in e.kind));
  const result = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    const t = s.transport!;
    const v = await t.query('view', 1);
    const refused = await t
      .send({ AddWatchArea: { name: 'line', priority: 2, polygon: [] } })
      .then(() => 'applied', (e: Error) => e.message);
    const tick = await t.send({
      AddWatchArea: {
        name: 'Smoke area',
        priority: 2,
        polygon: [
          { e: 5000, n: 5000 },
          { e: 5400, n: 5000 },
          { e: 5400, n: 5400 },
        ],
      },
    });
    return {
      viewId: v?.view.id,
      coverage: v?.coverage.length,
      refused,
      tick,
      current: window.__skeinStore.getState().curr!.tick,
    };
  });
  expect(result.viewId).toBe(1);
  // The coverage grid of the 10,230 m tile: 103 × 103 cells of 100 m.
  expect(result.coverage).toBe(103 * 103);
  expect(result.refused).toContain('AddWatchArea.polygon');
  expect(result.tick).toBe(result.current + 1);
  // Playing on, the input comes back in the event log at its tick.
  await page.evaluate(() => window.__skeinStore.getState().play());
  await page.waitForFunction(
    (tick) =>
      window.__skeinStore
        .getState()
        .events.some((e) => e.tick === tick && 'OperatorInput' in e.kind),
    result.tick,
  );
  expect(errors).toEqual([]);
});

test('symbols are drawn for the fleet and the picture, and a click selects a drone', async ({ page }) => {
  // About 15.8 s here at its slowest, over two or more runs on one worker with the machine quiet (Task 8's suite
  // timing, pre-flight M4): nearly all of it frames drawn in software, one per input and query. The larger canvas and
  // the context ring make every Valley Watch frame costlier, and frames drawn in software run ~5.5× slower on CI, so
  // 15.8 s × 5.5 × 1.6 = 140 s.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(15_800 * 5.5 * 1.6))));
  await page.goto('/?lookahead=0');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) >= 30);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  // Every drone has sent a heartbeat by 3 s, so all 50 are drawn where the ground station sees them.
  await page.waitForFunction(() => {
    const m = window.__skeinMarks;
    return Array.from(m.kind.subarray(0, m.count)).filter((k) => k === 1).length === 50;
  });
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const target = await page.evaluate(
    ({ width, height }) => {
      const [m, v] = [window.__skeinMarks, window.__skeinStage];
      // MARK.drone is 1; take the first drone at least 120 px inside every edge of the visible stage, clear
      // of the stage chrome (the Map · 3D switch stands in the top-right corner) and of the list open at its left.
      const margin = 120;
      for (let i = 0; i < m.count; i++) {
        const inside = m.x[i] >= v.left + margin && m.x[i] <= width - margin && m.y[i] >= margin && m.y[i] <= height - margin;
        if (m.kind[i] === 1 && m.visible[i] && inside) return { id: m.a[i], x: m.x[i], y: m.y[i] };
      }
      return null;
    },
    { width: stage.width, height: stage.height },
  );
  expect(target).not.toBeNull();
  await page.mouse.click(stage.x + target!.x, stage.y + target!.y);
  const selection = await page.evaluate(() => window.__skeinStore.getState().selection);
  expect(selection?.kind).toBe('drone');
  // A symbol overlapping the target may win the pick, but it is a drone within 14 px.
  const picked = await page.evaluate(
    ({ id, x, y }) => {
      const m = window.__skeinMarks;
      for (let i = 0; i < m.count; i++) {
        if (m.kind[i] === 1 && m.a[i] === id) return Math.hypot(m.x[i] - x, m.y[i] - y);
      }
      return Infinity;
    },
    { id: selection!.id!, x: target!.x, y: target!.y },
  );
  expect(picked).toBeLessThanOrEqual(14);
  // A press on the stage chrome is not a click on the map: the selection stays.
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toEqual(selection);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toBeNull();

  // A click on empty ground clears the selection: select again, then click in the visible stage, clear
  // of the card now docked over the canvas and of the stage chrome, no symbol within 40 px and no
  // label within 8 px (`openGround`).
  await page.mouse.click(stage.x + target!.x, stage.y + target!.y);
  expect(await page.evaluate(() => window.__skeinStore.getState().selection?.kind)).toBe('drone');
  const empty = await openGround(page);
  expect(empty).not.toBeNull();
  await page.mouse.click(stage.x + empty!.x, stage.y + empty!.y);
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toBeNull();

  // A drag that starts on a drone and comes back to where it started pans the map there and back
  // and selects nothing, though it ends where it began. The map pans with the pointer, so the drone
  // is under it again at the release: a drag taken for a click would select it.
  await page.mouse.move(stage.x + target!.x, stage.y + target!.y);
  await page.mouse.down();
  await page.mouse.move(stage.x + target!.x + 40, stage.y + target!.y + 30, { steps: 5 });
  await page.mouse.move(stage.x + target!.x, stage.y + target!.y, { steps: 5 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toBeNull();
  // Polled until the frame that draws the pan back: a fixed 100 ms is less than a frame drawn in software.
  const back = () =>
    page.evaluate(
      ({ id, x, y }) => {
        const m = window.__skeinMarks;
        for (let i = 0; i < m.count; i++) if (m.kind[i] === 1 && m.a[i] === id) return Math.hypot(m.x[i] - x, m.y[i] - y);
        return Infinity;
      },
      { id: target!.id, x: target!.x, y: target!.y },
    );
  await expect.poll(back, { timeout: 20_000 }).toBeLessThanOrEqual(14);
});

test('in the reference scenes no two labels overlap or touch, every alert keeps its label, and the selected drone shows its altitude', async ({
  page,
}) => {
  // About 25.1 s here at its slowest, over two or more runs on one worker with the machine quiet (Task 8's suite
  // timing, pre-flight M4): it seeks Valley Watch through three scenes in two lenses. The larger canvas and the context
  // ring make every Valley Watch frame costlier, and frames drawn in software run ~5.5× slower on CI, so 25.1 s × 5.5 ×
  // 1.6 = 221 s. PR #10's CI fix (round 4) reads each scene once its frames settle (`framesSettled`), not after a fixed
  // second: re-timed by the loaded rule this file keeps (two batches of three runs on one worker while a second browser
  // runs the smoke suite, the QoS watcher on), 37.1, 36.6, 35.4, 37.4, 37.5 and 32.0 s, so 37.5 s × 5.5 × 1.6 = 330 s.
  test.setTimeout(onCi(ciTimeout(37_500)));
  // 1600 × 900: the default framing shows the middle tier (13.6 m per px).
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const at = async (tick: number) => {
    await page.evaluate(async (t) => {
      const s = window.__skeinStore.getState();
      s.pause();
      await s.seek(t);
    }, tick);
    // The scene's labels once its frames settle (`framesSettled`: a quiet stretch of at least `FIGURE_MS`, longer on a runner
    // that draws slower), not after a fixed second, which a runner drawing a frame in about a second can read mid-change.
    await framesSettled(page);
  };
  const labels = () =>
    page.evaluate((minGap) => {
      const shown = Array.from(document.querySelectorAll<HTMLElement>('.label:not([hidden])'));
      const boxes = shown.map((el) => el.getBoundingClientRect());
      // Pairs overlapping, and pairs closer than the gap labels keep (touching pills read as one).
      let overlaps = 0;
      let close = 0;
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const [a, b] = [boxes[i], boxes[j]];
          if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) overlaps++;
          if (Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom) < minGap) close++;
        }
      }
      const layer = document.querySelector<HTMLElement>('[data-testid="labels"]')!;
      const texts = shown.map((el) => el.textContent ?? '');
      const selected = document.querySelector<HTMLElement>('.label.selected:not([hidden])');
      return {
        shown: boxes.length,
        overlaps,
        close,
        hiddenHigh: layer.dataset.hiddenHigh,
        tier: layer.dataset.tier,
        // Named by station number (F38): `T039`.
        tracks: texts.filter((t) => /^T\d{3,}/.test(t)).length,
        badges: texts.filter((t) => /SEARCHING|CUSTODY/.test(t)).length,
        ghosts: texts.filter((t) => /^V\d+(NOT IN PICTURE)?$/.test(t)).length,
        // Labels of alert priority (6) or more on screen.
        alerts: shown.filter((el) => Number(el.dataset.priority) >= 6).map((el) => el.textContent ?? ''),
        selected: selected ? [selected.querySelector('.l1')?.textContent, selected.querySelector('.l2')?.textContent] : null,
      };
    }, LABEL_GAP_PX);

  // Tick 310, with a drone handing over; 760, with an unheld track; 3,100, the capture scene
  // (Valley Watch, seed 1). Since custodians keep station with their vehicles (M2a, OD17a), both
  // alerts are brief, so each tick sits mid-episode, found by scanning the whole run every 10 ticks:
  // D21 hands over from 260 to 379, and T1.13 (T006 on screen) is unheld at 760, the tick it is
  // confirmed, before the station hears its custodians: the first sampled tick with one unheld track
  // (re-pinned for the station's links, U6; docs/perf/m2a-ui/unheld-scan.md). 4,200 and 6,000, the
  // scenes before keep-station, show neither alert.
  const alerts: string[] = [];
  for (const tick of [310, 760, 3100]) {
    await at(tick);
    const scene = await labels();
    expect(scene.tier, `tick ${tick}`).toBe('mid');
    expect(scene.shown, `tick ${tick}`).toBeGreaterThan(10);
    expect(scene.overlaps, `tick ${tick}`).toBe(0);
    expect(scene.close, `tick ${tick}`).toBe(0);
    expect(scene.hiddenHigh, `tick ${tick}`).toBe('0');
    expect(scene.tracks, `tick ${tick}`).toBeGreaterThan(0);
    expect(scene.badges, `tick ${tick}`).toBeGreaterThan(0);
    alerts.push(...scene.alerts);
    // The Truth lens adds a ghost for each of the 12 vehicles, an obstacle and a label each: still
    // no overlap, and every alert keeps its label.
    await page.keyboard.press('2');
    await framesSettled(page);
    const truth = await labels();
    expect(truth.overlaps, `truth, tick ${tick}`).toBe(0);
    expect(truth.close, `truth, tick ${tick}`).toBe(0);
    expect(truth.hiddenHigh, `truth, tick ${tick}`).toBe('0');
    expect(truth.tracks, `truth, tick ${tick}`).toBeGreaterThan(0);
    console.log(`truth at tick ${tick}: ${truth.shown} labels, ${truth.ghosts} ghost labels`);
    await page.keyboard.press('1');
  }
  // The alert check is not vacuous: these scenes put alerts on screen, each with its label.
  expect(alerts.some((t) => t.includes('UNHELD'))).toBe(true);
  expect(alerts.some((t) => t.includes('HANDOVER'))).toBe(true);

  // Select the first custodian at tick 3,100: at the middle tier its label carries the altitude figure.
  await at(3100);
  const id = await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    const drone = s.curr!.links[0];
    s.select({ kind: 'drone', id: drone });
    return drone;
  });
  await framesSettled(page);
  const selected = await labels();
  expect(selected.tier).toBe('mid');
  expect(selected.selected).toEqual([`D${id}`, expect.stringMatching(/^\d*0 M AGL$/)]);
  expect(selected.overlaps).toBe(0);
  expect(selected.close).toBe(0);
  expect(selected.hiddenHigh).toBe('0');
});

test('the panel explains a selected custodian and inspects the track it holds', async ({ page }) => {
  // About 16.5 s here at its slowest, over two or more runs on one worker with the machine quiet (Task 8's suite
  // timing, pre-flight M4): it seeks Valley Watch 3,100 ticks, then reads a drone's card and its track's. The larger
  // canvas and the context ring make every Valley Watch frame costlier, and frames drawn in software run ~5.5× slower
  // on CI, so 16.5 s × 5.5 × 1.6 = 146 s.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(16_500 * 5.5 * 1.6))));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const link = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3100);
    const l = window.__skeinStore.getState().curr!.links;
    // LINK_STRIDE (4): drone, origin, seq, kind.
    return { drone: l[0], origin: l[1], seq: l[2] };
  });
  const panel = page.getByTestId('panel');
  await expect(panel).toHaveAttribute('data-selected', 'none');
  await page.evaluate((id) => window.__skeinStore.getState().select({ kind: 'drone', id }), link.drone);
  await expect(panel).toHaveAttribute('data-selected', `drone:${link.drone}`);
  // The reason sentence, and the options: at most three, each with its factors, the chosen one marked.
  await expect(page.getByTestId('reason')).toContainText(/Took custody|Outbid|Handed|lapsed|Started|search|cell/);
  const rows = page.getByTestId('alternatives').locator('li');
  await expect(rows.first()).toBeVisible();
  const n = await rows.count();
  expect(n).toBeLessThanOrEqual(3);
  // Each option's math waits behind Show factors (F21), closed at first; opened, every option shows its factors.
  await expect(page.getByTestId('alternatives').locator('li .factors')).toHaveCount(0);
  await expect(page.getByTestId('show-factors')).toHaveAttribute('aria-expanded', 'false');
  await page.getByTestId('show-factors').click();
  await expect(page.getByTestId('show-factors')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('alternatives').locator('li .factors')).toHaveCount(n);
  await expect(page.getByTestId('alternatives').locator('li.chosen')).toHaveCount(1);
  // Assistive technology hears which row is the choice (M-8): the chosen mark is an icon hidden from it, so words say so.
  const heard = await page
    .getByTestId('alternatives')
    .locator('li.chosen')
    .evaluate((li) => {
      const walk = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
      let text = '';
      for (let n = walk.nextNode(); n; n = walk.nextNode()) if (!n.parentElement?.closest('[aria-hidden="true"]')) text += n.textContent;
      return text;
    });
  expect(heard).toMatch(/^Chosen( that round)?: /);
  await expect(page.getByTestId('activity')).toHaveText(/CUSTODY|HANDOVER/);
  // The NIS says what is healthy: its 95 % bound, shaded under the trace and in the tooltip (#12).
  await expect(page.getByTestId('nis-bound')).toContainText('below 5.99, where 95 % of values fall');
  await expect(page.getByTestId('nis')).toHaveAttribute('title', /95 % bound of 5\.99 \(χ², 2 degrees of freedom\)/);
  await expect(page.getByTestId('nis').locator('.spark-band')).toHaveCount(1);
  // Controls take the neutral control accent, not the friendly blue (rule 1, D2; design §4.7, F22): the card's actions
  // are quiet buttons, outlined and lettered in `--control`. The footprint, shown, is pressed: its outline stays the
  // control's while its words take the text's on the pressed ground.
  const token = (name: string) =>
    page.evaluate((name) => {
      const hex = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      return `rgb(${r}, ${g}, ${b})`;
    }, name);
  const control = await token('--control');
  expect(control).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
  const style = (id: string) => page.getByTestId(id).evaluate((el) => ({ color: getComputedStyle(el).color, border: getComputedStyle(el).borderTopColor }));
  expect(await style('view-as')).toEqual({ color: control, border: control });
  await expect(page.getByTestId('show-footprint')).toHaveAttribute('aria-pressed', 'true');
  expect(await style('show-footprint')).toEqual({ color: await token('--text'), border: control });

  await page.evaluate((t) => window.__skeinStore.getState().select({ kind: 'track', ...t }), { origin: link.origin, seq: link.seq });
  await expect(panel).toHaveAttribute('data-selected', `track:${link.origin}.${link.seq}`);
  // The card's summary names who holds it (F20), and its Custodians fact counts them against its slots.
  await expect(panel.getByTestId('summary')).toContainText(`D${link.drone}`);
  await expect(page.getByTestId('custody-count')).toHaveText(/^[0-9] of [12]$/);
  await expect(page.getByTestId('history').locator('li').first()).toBeVisible();
  // The custodian's NIS, asked of the custodian.
  await expect(page.getByTestId('track-nis')).toContainText(`at D${link.drone} · 95 % bound 5.99`);
  // The track's action sends an operator input, the card's one filled button (F22): the background's ink on the intent's.
  const filled = await page.getByRole('button', { name: /high priority/ }).evaluate((el) => ({ color: getComputedStyle(el).color, fill: getComputedStyle(el).backgroundColor }));
  expect(filled).toEqual({ color: await token('--bg'), fill: await token('--intent') });

  // Set the track to high priority (two custody slots): the count is against two.
  await page.evaluate(async (t) => {
    const s = window.__skeinStore.getState();
    await s.transport!.send({ SetTrackPriority: { track: t, high: true } });
    await s.seek(window.__skeinStore.getState().curr!.tick + 20);
  }, { origin: link.origin, seq: link.seq });
  await expect(page.getByTestId('custody-count')).toHaveText(/^[0-9] of 2$/);
  await expect(panel.locator('.chip.neutral')).toHaveText('HIGH');
  expect(errors).toEqual([]);
});

test("the three lenses: picture, truth with ghosts, and one drone's own knowledge; Layers, the legend, shows the Truth group in Truth alone, toggles a layer with one frame, the MGRS grid on and off again, and switches the basemap (F31; M1.5d Tasks 3 and 4)", async ({ page }) => {
  // About 24.7 s here at its slowest (M1.5c Task 13 and its fix round, which added the Layers checks: `L` in Picture and
  // Truth, each of the six toggles off and on, three focus checks, and under View as the footprint's checkbox and the
  // page-wide read, twice): 24.4, 24.1 and 24.7 s over three runs on one worker at ~90 % CPU from other sessions. It seeks
  // Valley Watch 100 ticks, then 3,100 and back to 1,000 through three lenses. The larger canvas and the context ring make
  // every Valley Watch frame costlier, and frames drawn in software run ~5.5× slower on CI, so 24.7 s × 5.5 × 1.6 = 217 s
  // (it was 169 s from Task 11's minor round's 19.1 s). M1.5d Task 2 adds Truth's count at 16× (a fit, a seek to 2,600, the
  // corner's zoom, its settling and the 5 s window): 38.8, 39.7 and 40.3 s over three runs on one worker at about 40 % CPU,
  // so 40.3 s × 5.5 × 1.6 = 355 s. Its fix round reads the count's accounting twice, each after the frames settle (about
  // 3 s more): 46 s estimated, the reviewer's single run under load, so 46 s × 5.5 × 1.6 = 405 s. Its own runs, 61.4, 64.8
  // and 106.9 s, were taken at 100 % CPU while another task's suites ran, before the QoS watcher, and set nothing. M1.5d
  // Task 3 adds the Basemap control's pass (a load of the drape, two switches): 46.7, 48.2 and 48.3 s with it before that
  // fix round, on a loaded machine, so 48.3 s and the round's 3 s: 51.3 s estimated, 51.3 s × 5.5 × 1.6 = 452 s. Its runs on
  // the fix round (163.5–175.6 s) came while a paused seek to 3,100 took 93–138 s on its base build too, and are no basis.
  // Task 3's own fix round adds one press of the pressed button (m-1), well under a second; its runs at about 90 % CPU from
  // other processes (65.4, 71.1 and 113.1 s) are no basis either. M1.5d Task 4 adds the MGRS grid's checkbox, on and off:
  // 51.9, 51.3 and 49.2 s over three runs on one worker at about 56 % CPU from other sessions, before Task 3's fix round;
  // on it, 48.1, 48.4 and 49.4 s at about 45 % CPU. The budget keeps the more loaded 51.9 s and the round's press: 52.9 s,
  // so 52.9 s × 5.5 × 1.6 = 466 s. Task 4's fix round shows the grid under View as and turns it off again, a frame
  // or two each: paired in one session, this version took 2.3 and 2.3 min and the one before it 2.4 and 2.4 min, so
  // nothing measurable. That session ran every seek-heavy test at 2–4× its basis, on either version, so its runs are no
  // basis and the budget stays. M1.5d Task 11 timed it by the loaded rule this file keeps (the slowest of three runs beside
  // a second browser running the smoke suite, × 5.5 × 1.6), so the estimates above are replaced, with the QoS watcher on (the
  // headless browser freed of Windows' efficiency-core throttling; `docs/perf/m1-5/d-measurements.md`): 57.2, 51.9 and
  // 59.999 s over three runs on one worker while a second browser ran the smoke suite throughout, the processor near
  // 100 %; 47.6, 47.9 and 46.9 s on a quiet machine. So the loaded 59.999 s, taken as 60 s: 60 s × 5.5 × 1.6 = 528 s,
  // which `onCi` doubles on CI.
  test.setTimeout(onCi(ciTimeout(60_000)));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  // 1600 × 900: the reference framing (the readability sweep's), where Truth's count at tick 100 below is known.
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  // Truth's `not in picture` count in the lens bar (design §4.5; M1.5c Task 11 review m-1): at tick 100 no track holds 11
  // vehicles, 9 of them labeled NOT IN PICTURE, so the count reads the 2 out of sight; none in the operator picture.
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(100);
  });
  const count = page.getByTestId('untracked-count');
  await expect(count).toHaveCount(0);
  await page.keyboard.press('2');
  await expect(count).toHaveText('2 not in picture', { timeout: 20_000 });
  const untracked = await page.evaluate(
    ({ stride, holder }) => {
      const v = window.__skeinStore.getState().curr!.vehicles;
      let n = 0;
      for (let o = 0; o + stride <= v.length; o += stride) if (v[o + holder] < 0) n++;
      const labeled = Array.from(document.querySelectorAll<HTMLElement>('.label:not([hidden])')).filter((el) => el.querySelector('.l2')?.textContent === 'NOT IN PICTURE').length;
      return { untracked: n, labeled };
    },
    { stride: VEHICLE_STRIDE, holder: VEHICLE.holderOrigin },
  );
  // Every untracked vehicle labeled or counted: the count is those no label shows, not all of them.
  expect(untracked).toEqual({ untracked: 11, labeled: 9 });
  // A lens round trip mounts a new count, which reads the same at once.
  await page.keyboard.press('1');
  await expect(count).toHaveCount(0);
  await page.keyboard.press('2');
  await expect(count).toHaveText('2 not in picture', { timeout: 20_000 });
  // Written only when its words change, never once a frame: playing, the count records no more writes than changes.
  await page.evaluate(() => {
    const el = document.querySelector('[data-untracked-count]')!;
    const w = window as unknown as { __countWrites: { writes: number; changes: number; last: string | null; frames: number } };
    w.__countWrites = { writes: 0, changes: 0, last: el.textContent, frames: window.__skeinRender.frames };
    new MutationObserver((records) => {
      w.__countWrites.writes += records.length;
      if (el.textContent !== w.__countWrites.last) {
        w.__countWrites.changes++;
        w.__countWrites.last = el.textContent;
      }
    }).observe(el, { childList: true, characterData: true, subtree: true });
    const s = window.__skeinStore.getState();
    s.setRate(20);
    s.play();
  });
  type CountWrites = { __countWrites: { writes: number; changes: number; frames: number } };
  await expect
    .poll(() => page.evaluate(() => window.__skeinRender.frames - (window as unknown as CountWrites).__countWrites.frames), { timeout: 30_000 })
    .toBeGreaterThanOrEqual(8);
  const writes = await page.evaluate(() => {
    window.__skeinStore.getState().pause();
    return (window as unknown as CountWrites).__countWrites;
  });
  expect(writes.writes, `count writes, for ${writes.changes} changes of its words`).toBeLessThanOrEqual(writes.changes);
  await page.keyboard.press('1');
  await expect(count).toHaveCount(0);
  const drone = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3100);
    // LINK_STRIDE (4): the first custodian.
    return window.__skeinStore.getState().curr!.links[0];
  });
  const tag = page.getByTestId('lens-tag');
  await expect(tag).toHaveText('OPERATOR PICTURE');
  // The coverage legend belongs to View as, whose shading it explains (#5).
  const legend = page.getByTestId('coverage-legend');
  await expect(legend).toHaveCount(0);
  const kinds = () =>
    page.evaluate(() => {
      const m = window.__skeinMarks;
      const count = (k: number) => Array.from(m.kind.subarray(0, m.count)).filter((x) => x === k).length;
      const tracks: string[] = [];
      for (let i = 0; i < m.count; i++) if (m.kind[i] === 2) tracks.push(`${m.a[i]}.${m.b[i]}`);
      // MARK: drone 1, track 2, station 3, ghost 4.
      return { drones: count(1), tracks: count(2), ghosts: count(4), ids: tracks.sort() };
    });
  await expect.poll(async () => (await kinds()).drones).toBe(50);
  expect((await kinds()).ghosts).toBe(0);
  // Layers, the legend (design §4.11, F31), checked before the drone is selected: `L` opens it in the list slot, with the
  // Basemap and Picture groups in the operator picture, and its glossary at its foot.
  const layers = page.getByTestId('layers-panel');
  const groups = layers.locator('.layer-group:not([data-group="glossary"]) > h3');
  await page.keyboard.press('l');
  await expect(groups).toHaveText(['Basemap', 'Picture', 'Comms']);
  await expect(layers.locator('[data-row="interference"]')).toBeVisible();
  await expect(layers.locator('[data-row="sources"], [data-row="sourceFootprint"]')).toHaveCount(0);
  await expect(layers.locator('[data-glossary] dt').first()).toHaveText('T039');
  await page.keyboard.press('2');
  await expect(tag).toHaveText('TRUTH · EVALUATOR');
  // One ghost per true vehicle.
  await expect.poll(async () => (await kinds()).ghosts).toBe(12);
  // Truth adds its group. Each of the six layer toggles hides its layer and brings it back (Task 13 review I-1): what the
  // layer drew in its latest frame (`sceneStats`, read from what it handed the GPU) goes to nothing with its box unchecked,
  // the store's record off, and returns with the box checked. Each change is a frame drawn; then the canvas settles (render
  // on demand).
  await expect(groups).toHaveText(['Basemap', 'Picture', 'Truth', 'Comms']);
  await expect(layers.locator('[data-row="sources"], [data-row="sourceFootprint"]')).toHaveCount(2);
  const toggled: [string, keyof TestSceneStats, 'contours' | 'roads' | 'context' | 'trails' | 'links' | 'errorLines'][] = [
    ['Show contours', 'contourAlpha', 'contours'],
    ['Show roads', 'roadSegments', 'roads'],
    ['Show terrain beyond the exercise area', 'contextShown', 'context'],
    ['Show pairing line (custody)', 'linkSegments', 'links'],
    ['Show trail: the last 60 s', 'trailSegments', 'trails'],
    ['Show error line: vehicle to its track', 'errorLineSegments', 'errorLines'],
  ];
  for (const [name, stat, key] of toggled) {
    const box = layers.getByRole('checkbox', { name });
    const drawn = () => page.evaluate((k) => window.__skeinSceneStats[k], stat);
    await expect.poll(drawn, { timeout: 20_000, message: `${stat} before` }).toBeGreaterThan(0);
    await box.uncheck();
    expect(await page.evaluate((k) => window.__skeinStore.getState().layers[k], key)).toBe(false);
    await expect.poll(drawn, { timeout: 20_000, message: `${stat} off` }).toBe(0);
    await box.check();
    await expect.poll(drawn, { timeout: 20_000, message: `${stat} on again` }).toBeGreaterThan(0);
  }
  // The MGRS grid's checkbox (M1.5d Task 4; D3), proved the same way in reverse, since the grid starts off: checked, its
  // lines draw and the store records it on; unchecked, they go.
  const gridBox = layers.getByRole('checkbox', { name: 'Show MGRS grid' });
  const gridDrawn = () => page.evaluate(() => window.__skeinSceneStats.gridSegments);
  await expect(gridBox).not.toBeChecked();
  expect(await gridDrawn(), 'gridSegments before').toBe(0);
  await gridBox.check();
  expect(await page.evaluate(() => window.__skeinStore.getState().layers.grid)).toBe(true);
  await expect.poll(gridDrawn, { timeout: 20_000, message: 'gridSegments on' }).toBeGreaterThan(0);
  await gridBox.uncheck();
  expect(await page.evaluate(() => window.__skeinStore.getState().layers.grid)).toBe(false);
  await expect.poll(gridDrawn, { timeout: 20_000, message: 'gridSegments off' }).toBe(0);
  // The Basemap row's control (M1.5d Task 3; design §4.11), proved by what the terrain drew, as the toggles are: Imagery
  // loads the drape and the shader draws it, Relief returns with its contours; each button pressed as the map is asked to
  // show, the row's caption saying what Imagery is, then its date once loaded (E4).
  const basemaps = layers.getByRole('group', { name: 'Basemap' });
  const [relief, imagery] = [basemaps.getByRole('button', { name: 'Relief', exact: true }), basemaps.getByRole('button', { name: 'Imagery', exact: true })];
  const imageryOn = () => page.evaluate(() => window.__skeinSceneStats.imageryOn);
  await expect(relief).toHaveAttribute('aria-pressed', 'true');
  await expect(basemaps).toHaveAccessibleDescription(IMAGERY_CAPTION);
  // The pressed button pressed again keeps its choice, a selection and no toggle (m-1): Relief still, nothing fetched.
  await relief.click();
  expect(await page.evaluate(() => [window.__skeinStore.getState().basemap, window.__skeinStore.getState().imageryState])).toEqual(['relief', 'idle']);
  expect(await drapeRequests(page)).toBe(0);
  await expect(relief).toHaveAttribute('aria-pressed', 'true');
  await imagery.click();
  await expect.poll(imageryOn, { timeout: 20_000 }).toBe(1);
  await expect(imagery).toHaveAttribute('aria-pressed', 'true');
  await expect(layers.locator('[data-row="basemap"] .layer-caption')).toHaveText('Imagery: USDA NAIP, 12 June 2022, gray at 2.5 m');
  await relief.click();
  await expect.poll(imageryOn, { timeout: 20_000 }).toBe(0);
  expect(await page.evaluate(() => window.__skeinStore.getState().layers.contours)).toBe(true);
  await framesSettled(page);
  // The focus never falls to the page (design §10.1): a checkbox the lens takes away (Truth's error lines) hands it to the
  // panel's heading, and `L` pressed in the panel hands it to the panel's rail button as the slot collapses.
  await layers.getByRole('checkbox', { name: 'Show error line: vehicle to its track' }).focus();
  await page.keyboard.press('1');
  await expect(layers.getByRole('heading', { name: 'Layers', exact: true })).toBeFocused();
  await expect(groups).toHaveText(['Basemap', 'Picture', 'Comms']);
  await page.keyboard.press('2');
  await expect(tag).toHaveText('TRUTH · EVALUATOR');
  // A press on the map ends the panel's memory of its focus (Task 13 review m-6): the lens key that then takes the checkbox
  // away leaves the focus where the press put it, and never pulls it into the panel's heading.
  await layers.getByRole('checkbox', { name: 'Show error line: vehicle to its track' }).focus();
  const ground = await openGround(page);
  expect(ground).not.toBeNull();
  await page.mouse.click(ground!.x, ground!.y);
  await page.keyboard.press('1');
  await expect(tag).toHaveText('OPERATOR PICTURE');
  await expect(layers.getByRole('heading', { name: 'Layers', exact: true })).not.toBeFocused();
  await page.keyboard.press('2');
  await expect(tag).toHaveText('TRUTH · EVALUATOR');
  await layers.getByRole('checkbox', { name: 'Show roads' }).focus();
  await page.keyboard.press('l');
  await expect(layers).toHaveCount(0);
  await expect(page.locator('.tool-rail button[data-panel="layers"]')).toBeFocused();
  // View as needs a selected drone: without one the key changes nothing, and a notice says why, held
  // (`holdNotices`) past the checks between, which CI's pace can make longer than its 4 s.
  const release = await holdNotices(page);
  await page.keyboard.press('3');
  await expect(tag).toHaveText('TRUTH · EVALUATOR');
  await expect(page.getByTestId('toast')).toHaveText('View as needs a selected drone: select one first');
  await release();
  await page.evaluate((id) => window.__skeinStore.getState().select({ kind: 'drone', id }), drone);
  // In Truth the drone's card gives the station's facts beside its record, and says so (review m-4).
  await expect(page.getByTestId('panel-lens')).toHaveText('Operator picture');
  await page.keyboard.press('3');
  await expect(tag).toHaveText(`VIEW AS D${drone} · LOCAL KNOWLEDGE`);
  // Truth's count is Truth's alone: no box for it, not even an empty one, in View as's lens bar.
  await expect(page.locator('.untracked-count')).toHaveCount(0);
  await expect(legend).toHaveText(`Lighter ground: cells D${drone} knows were observed, lightest within 5 s, fading out by 2 min`);
  // Only the viewed drone is drawn, no truth, and its own tracks once its view arrives.
  await expect.poll(async () => (await kinds()).drones).toBe(1);
  await expect.poll(async () => (await kinds()).tracks).toBeGreaterThan(0);
  const shown = await kinds();
  expect(shown.ghosts).toBe(0);
  // The tracks drawn are exactly the drone's own confirmed tracks: not one of the station's.
  const own = await page.evaluate(async (id) => {
    const v = await window.__skeinStore.getState().transport!.query('view', id);
    return v!.view.tracks.filter((t) => t.confirmed).map((t) => `${t.id.origin}.${t.id.seq}`).sort();
  }, drone);
  expect(shown.ids).toEqual(own);
  // The drone panel is the drone's own record, and says so; the footprint it toggles is not drawn.
  await expect(page.getByTestId('panel-lens')).toHaveText(`D${drone}'s own record`);
  await expect(page.getByTestId('show-footprint')).toBeDisabled();
  // Under View as `L` opens Layers in the list slot (at 1600 px the card stands at the right), and View as holds: its group
  // repeats the coverage legend's words, and the stage's own legend still shows (the controller's ruling on M14).
  await page.keyboard.press('l');
  await expect(layers).toBeVisible();
  await expect(tag).toHaveText(`VIEW AS D${drone} · LOCAL KNOWLEDGE`);
  await expect(groups).toHaveText(['Basemap', 'Picture', 'View as']);
  await expect(layers.locator('[data-row="interference"], [data-row="sources"], [data-row="sourceFootprint"]')).toHaveCount(0);
  await expect(layers.locator('[data-group="view"] .layer-label')).toHaveText(`Lighter ground: cells D${drone} knows were observed, lightest within 5 s, fading out by 2 min`);
  await expect(legend).toBeVisible();
  // The footprint's checkbox follows the card's Footprint control: off here, where no footprint is drawn, it says why in
  // words on screen that are its description, so a keyboard and a screen reader get the reason too (Task 13 review m-5),
  // keeps the focus, and a press changes nothing.
  const footprint = layers.getByRole('checkbox', { name: "Show the selected drone's footprint" });
  await expect(footprint).toHaveAttribute('aria-disabled', 'true');
  await expect(layers.locator('[data-row="footprint"] .layer-caption')).toHaveText(/^Not drawn under View as/);
  await expect(footprint).toHaveAttribute('aria-describedby', 'layer-caption-footprint');
  await expect(footprint).toHaveAccessibleDescription(/^Not drawn under View as/);
  const footprintShown = await page.evaluate(() => window.__skeinStore.getState().showFootprint);
  // A real press at the checkbox (forced: Playwright waits for an `aria-disabled` control to turn on, which this one must not).
  await footprint.click({ force: true });
  expect(await page.evaluate(() => window.__skeinStore.getState().showFootprint)).toBe(footprintShown);
  await expect(footprint).toBeFocused();
  await expect(footprint).toBeChecked({ checked: footprintShown });
  // The MGRS grid is lens-neutral (the Lenses constraint; Task 4 review m-2): on under View as, its figures stand on the map
  // as in the operator picture, bare digits, and the page-wide reads below take them in.
  await layers.getByRole('checkbox', { name: 'Show MGRS grid' }).check();
  await expect.poll(async () => (await gridFigures(page)).length, FRAME_WAIT).toBeGreaterThanOrEqual(6);
  // No station number on screen under View as (the Lenses constraint), read over every visible text on the page, live
  // regions included, and every visible element's placeholder, title and accessible name, which show as text too (Task 13
  // review I-2). The glossary's fixed examples (`T039`) are legend text, not a track's number, so its `[data-glossary]` is
  // left out of the read, and nothing else is: `noStationNumberShown`, the one rule M2a's contested test reads too.
  await noStationNumberShown(page);
  // The positive control: the glossary itself shows `T039`, so the read above left out what it had to.
  await expect(page.locator('[data-glossary]')).toContainText('T039');
  // Again with the Tracks list in the slot: its rows and its search's placeholder name tracks by identity alone.
  await page.locator('.tool-rail button[data-panel="tracks"]').click();
  const list = page.getByTestId('list-slot');
  await expect(list).toHaveAttribute('data-panel', 'tracks');
  await expect(page.getByTestId('list-search')).toHaveAttribute('placeholder', 'Find D12·#26');
  await expect(list.locator('button.list-row').first()).toBeVisible({ timeout: 20_000 });
  await noStationNumberShown(page);
  expect((await gridFigures(page)).length, 'the grid still on').toBeGreaterThanOrEqual(6);
  await page.evaluate(() => window.__skeinStore.getState().toggleLayer('grid'));
  await expect.poll(async () => (await gridFigures(page)).length, FRAME_WAIT).toBe(0);
  // A seek drops the drone's knowledge of the old tick, and the selected drone's query with it:
  // nothing of either is drawn until it is asked again, at once, at the tick the seek landed on.
  const afterSeek = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    await s.seek(1000);
    const t = window.__skeinStore.getState();
    return { view: t.viewResult === null, info: t.droneInfo === null };
  });
  expect(afterSeek).toEqual({ view: true, info: true });
  await expect.poll(async () => (await kinds()).drones).toBe(1);
  const refreshed = await page.evaluate(() => window.__skeinStore.getState().viewResult?.view.tick);
  expect(refreshed).toBe(1000);
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().droneInfo?.tick)).toBe(1000);
  await page.keyboard.press('1');
  await expect(tag).toHaveText('OPERATOR PICTURE');
  await expect.poll(async () => (await kinds()).drones).toBe(50);
  await expect(page.getByTestId('panel-lens')).toHaveText('Operator picture');
  await expect(page.getByTestId('show-footprint')).toBeEnabled();
  // At 16× the evaluator's custody rule flaps, and Truth's count with it (M1.5c Task 11 review m-3): from tick 2,600 V1 is
  // held about 50 ticks, then unheld about 60. The map zoomed into its south-east corner, the vehicles stand off the stage,
  // where no label shows them and the count counts them; written on every change there, the count's words flicker 175 to
  // 185 ms apart (measured). Written on the figures' tick alone (D7), they change at most once a second: at most 6 times
  // over a 5 s window, never two changes closer than `FIGURE_MS` (less 50 ms for the times taken), and none written unchanged.
  // The positive control, settled before the window and after it (the readability sweep's invariant, Task 2 review m1): every
  // untracked vehicle is labeled NOT IN PICTURE or counted, so a count frozen at its mount, or never written, fails here.
  const accounted = () =>
    page.evaluate(
      ({ stride, holder }) => {
        const v = window.__skeinStore.getState().curr!.vehicles;
        let untracked = 0;
        for (let o = 0; o + stride <= v.length; o += stride) if (v[o + holder] < 0) untracked++;
        const labeled = Array.from(document.querySelectorAll<HTMLElement>('.label:not([hidden])')).filter((el) => el.querySelector('.l2')?.textContent === 'NOT IN PICTURE').length;
        const text = document.querySelector('[data-untracked-count]')?.textContent ?? '';
        const counted = text === '' ? 0 : Number(/^(\d+) not in picture$/.exec(text)?.[1] ?? Number.NaN);
        return { untracked, accounted: labeled + counted, labeled, text, tick: window.__skeinStore.getState().curr!.tick };
      },
      { stride: VEHICLE_STRIDE, holder: VEHICLE.holderOrigin },
    );
  await page.evaluate(() => window.__skeinStore.getState().select(null));
  await page.locator('.tool-rail button[data-panel="tracks"]').click();
  await expect(list).toHaveCount(0);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.setLens('truth');
    await s.seek(2600);
  });
  await expect(count).toHaveCount(1);
  // From the exercise area fitted (`F` with nothing selected), whatever the flies above left: then the corner's zoom.
  await page.keyboard.press('f');
  await framesSettled(page);
  const box = (await page.getByTestId('stage').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.8);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -400);
  await framesSettled(page);
  const zoomed = await accounted();
  expect(zoomed.accounted, `untracked vehicles, zoomed at tick ${zoomed.tick}: ${zoomed.labeled} labeled, the count '${zoomed.text}'`).toBe(zoomed.untracked);
  expect(zoomed.text, 'the zoomed corner leaves vehicles off the stage, counted').not.toBe('');
  const windowMs = 5000;
  const fast = await page.evaluate(async (ms) => {
    const el = document.querySelector('[data-untracked-count]')!;
    const seen = { writes: 0, at: [] as number[], last: el.textContent };
    // Each change stamped with its frame's own time (the label driver writes the count in the frame's callback), not when
    // the observer runs after the frame's render: on CI a frame's render varies by more than the gap check's 50 ms (m7).
    const observer = new MutationObserver((records) => {
      seen.writes += records.length;
      if (el.textContent === seen.last) return;
      seen.at.push(Number(document.timeline.currentTime));
      seen.last = el.textContent;
    });
    observer.observe(el, { childList: true, characterData: true, subtree: true });
    const s = window.__skeinStore.getState();
    const from = s.curr!.tick;
    s.setRate(160);
    s.play();
    await new Promise((resolve) => setTimeout(resolve, ms));
    s.pause();
    observer.disconnect();
    return { changes: seen.at.length, writes: seen.writes, gaps: seen.at.slice(1).map((t, i) => Math.round(t - seen.at[i])), ticks: window.__skeinStore.getState().curr!.tick - from };
  }, windowMs);
  console.log(`three lenses: Truth's count over ${windowMs} ms at 16× (${fast.ticks} ticks): ${fast.changes} changes, gaps ${JSON.stringify(fast.gaps)} ms`);
  expect(fast.changes, `the count's changes over ${windowMs} ms at 16×`).toBeLessThanOrEqual(windowMs / FIGURE_MS + 1);
  expect(Math.min(Infinity, ...fast.gaps), `the closest two changes of the count, ms (${JSON.stringify(fast.gaps)})`).toBeGreaterThanOrEqual(FIGURE_MS - 50);
  expect(fast.writes, `count writes at 16×, for ${fast.changes} changes of its words`).toBeLessThanOrEqual(fast.changes);
  await framesSettled(page);
  const after = await accounted();
  expect(after.accounted, `untracked vehicles after the window, at tick ${after.tick}: ${after.labeled} labeled, the count '${after.text}'`).toBe(after.untracked);
  expect(errors).toEqual([]);
});

test('an operator draws a watch area and sets a track to high priority, each pending until the ground station applies it; each is an order card that reads SENT, then AT STATION (F30)', async ({ page }) => {
  // About 19.2 s here at its slowest of three runs on one worker (M1.5c Task 9: 19.2, 17.9 and 19.2 s; the test before
  // the Orders checks took 19.8, 15.5 and 16.5 s on the same build): the longest end-to-end test, it seeks 3,100 ticks,
  // then plays until each input applies, and reads each order's card at SENT and at AT STATION, and under View as. Frames
  // drawn in software run ~5.5× slower on CI, so 19.2 s × 5.5 × 1.6 = 169 s (it was 244 s from M1.5a's 27.7 s, before
  // the scene's canvas, M1.5c Task 7a, drew its frames faster). M1.5c Task 10's fix round adds the jump to the area's input
  // and its card: 20.1–22.1 s over three runs, so 22.1 s × 5.5 × 1.6 = 195 s. Task 12d B2's paused words and their fit: 18.8,
  // 19.2 and 19.6 s over three runs on one worker, within it.
  test.setTimeout(onCi(ciTimeout(22_100)));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3100);
  });
  await page.keyboard.press('w');
  await expect(page.getByTestId('draw-tool')).toBeVisible();
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const [cx, cy] = [stage.x + stage.width / 2, stage.y + stage.height / 2];
  for (const [dx, dy] of [
    [0, 0],
    [80, 0],
    [80, 60],
  ]) {
    await page.mouse.click(cx + dx, cy + dy);
  }
  // Drawing, a click adds a vertex rather than selecting what is under it.
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toBeNull();
  await page.keyboard.press('Enter');
  // P1 is the highest priority, as operations rank it (#11); a drawn area is P1 (high) unless lowered.
  const ranks = page.getByRole('group', { name: 'Priority' }).getByRole('button');
  await expect(ranks).toHaveText(['P1 (high)', 'P2 (normal)']);
  await expect(ranks.nth(0)).toHaveAttribute('aria-pressed', 'true');
  // A name the map cannot draw in its type is refused, the reason in a live region that is mounted, and
  // empty, before it is needed, so a screen reader announces it (build notes §6, N-1).
  const problem = page.getByTestId('name-problem');
  await expect(problem).toHaveAttribute('role', 'status');
  await expect(problem).toHaveText('');
  await page.getByLabel('Name').fill('Smoke ✓');
  await expect(problem).toHaveText(NAME_PROBLEM);
  await expect(page.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: 'Place' })).toBeDisabled();
  await page.getByLabel('Name').fill('Smoke watch');
  await expect(problem).toHaveText('');
  await page.getByRole('button', { name: 'Place' }).click();
  await expect(page.getByTestId('draw-tool')).toHaveCount(0);
  // Paused, the input waits at the ground station: dashed, and labelled pending. P1 is the engine's weight 2.
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().pending.length)).toBe(1);
  expect(await page.evaluate(() => window.__skeinStore.getState().pending[0].input)).toMatchObject({ AddWatchArea: { name: 'Smoke watch', priority: 2 } });
  const areas = () => page.evaluate(() => ({ texts: window.__skeinAreas.anchors.map((a) => a.text), dashed: window.__skeinAreas.dashed }));
  await expect.poll(async () => (await areas()).dashed).toBe(1);
  expect((await areas()).texts).toContain('Smoke watch · pending');
  // Its order (design §4.10, F30). Typed into a field that takes letters, `o` is a letter: the Tracks list keeps the slot.
  // Pressed on the page, it opens Orders, whose newest card is the area, SENT while it waits; the rail counts it in progress.
  const search = page.getByTestId('list-search');
  await search.focus();
  await page.keyboard.type('o');
  await expect(search).toHaveValue('o');
  await expect(page.getByTestId('list-slot')).toHaveAttribute('data-panel', 'tracks');
  await search.press('Escape');
  await page.keyboard.press('o');
  const newest = page.getByTestId('orders-panel').getByTestId('order-card').first();
  await expect(newest.locator('.order-title')).toHaveText('Watch area · Smoke watch · P1');
  await expect(newest.getByTestId('order-chip')).toHaveText('SENT');
  // Paused, nothing applies until play: its card says so beside the chip, in words a screen reader reads after it (Task 12d B2).
  await expect(newest.locator('.past')).toHaveText('applies on play');
  await expect(page.getByTestId('orders-count')).toHaveText('1');
  await expect(page.getByTestId('rail-orders')).toHaveText('1');
  // The head says what it counts, its word in sight, as the Alerts panel's head does (Q13): a bare figure read as the count
  // of the cards listed, `0` beside an order AT STATION (Task 12e; the third cold visitor).
  const ordersHead = page.getByTestId('orders-head-count');
  await expect(ordersHead).toHaveText('1 in progress');
  expect(await ordersHead.locator('.visually-hidden').count(), 'the word in sight').toBe(0);
  expect((await ordersHead.boundingBox())!.width, 'the word in sight').toBeGreaterThan(60);
  // View as a drone (D1): it has not heard of the area, and the operator's pending input is not its
  // knowledge: no dashed outline, no pending label, no Smoke watch at all.
  await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    s.select({ kind: 'drone', id: s.curr!.links[0] });
  });
  await page.keyboard.press('3');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().viewResult !== null)).toBe(true);
  await expect.poll(async () => (await areas()).dashed).toBe(0);
  expect((await areas()).texts.filter((t) => t.includes('Smoke watch'))).toEqual([]);
  // Back in the operator picture, it is pending again.
  await page.keyboard.press('1');
  await expect.poll(async () => (await areas()).dashed).toBe(1);
  await page.evaluate(() => window.__skeinStore.getState().play());
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().pending.length)).toBe(0);
  // Applied: the station logged the three vertices drawn, relayed the new intent, and the drones hold it.
  const logged = await page.evaluate(() => {
    const e = window.__skeinStore.getState().events.find((x) => 'OperatorInput' in x.kind);
    return e?.kind.OperatorInput as { AddWatchArea?: { name: string; polygon: unknown[] } } | undefined;
  });
  expect(logged?.AddWatchArea?.name).toBe('Smoke watch');
  expect(logged?.AddWatchArea?.polygon).toHaveLength(3);
  await expect.poll(async () => (await areas()).dashed).toBe(0);
  expect((await areas()).texts).toContain('Smoke watch · P1');
  // At the station: its card says so, the time it was sent beside the chip, and nothing is in progress.
  await expect.poll(() => newest.getByTestId('order-chip').textContent(), { timeout: 20_000 }).toBe('AT STATION');
  await expect(newest.locator('.past')).toHaveText('sent T+05:10');
  await expect(page.getByTestId('orders-count')).toHaveText('0');
  await expect(ordersHead).toHaveText('0 in progress');
  await expect(page.getByTestId('rail-orders')).toHaveCount(0);
  await expect
    .poll(async () => (await page.evaluate(() => window.__skeinStore.getState().transport!.query('view', 1)))?.view.intent.areas.map((a) => a.name))
    .toContain('Smoke watch');

  // High priority on the track the first custodian holds: an operator track at this tick, not HIGH yet.
  const layout = { stride: TRACK_STRIDE, origin: TRACK.origin, seq: TRACK.seq, high: TRACK.high, number: TRACK.number };
  const track = await page.evaluate((k) => {
    const s = window.__skeinStore.getState();
    s.pause();
    const { links: l, tracks: t } = s.curr!;
    let [high, number] = [-1, 0];
    for (let o = 0; o + k.stride <= t.length; o += k.stride) if (t[o + k.origin] === l[1] && t[o + k.seq] === l[2]) [high, number] = [t[o + k.high], t[o + k.number]];
    s.select({ kind: 'track', origin: l[1], seq: l[2] });
    return { origin: l[1], seq: l[2], high, number };
  }, layout);
  expect(track.high).toBe(0);
  const button = page.getByTestId('high-priority');
  await expect(button).toHaveText('Set high priority');
  const offered = (await button.boundingBox())!;
  await page.keyboard.press('h');
  // Paused, its pending words say it applies on play, heard the same, on the one line the offer took (Task 12d B2).
  await expect(button).toHaveText('Pending · applies on play');
  await expect(button).toHaveAccessibleName('Pending · applies on play');
  await expect(button).toBeDisabled();
  expect(await button.evaluate((el) => ({ cut: el.scrollWidth > el.clientWidth, height: el.getBoundingClientRect().height }))).toEqual({ cut: false, height: offered.height });
  // Its order, the newest card, named by the track's station number: SENT, and in progress.
  const named = `High priority · ${numberName(track.number)}`;
  await expect(newest.locator('.order-title')).toHaveText(named);
  await expect(newest.getByTestId('order-chip')).toHaveText('SENT');
  await expect(page.getByTestId('rail-orders')).toHaveText('1');
  // Paused, it stays pending; the frame's HIGH flag has not moved.
  await page.waitForTimeout(1200);
  await expect(button).toHaveText('Pending · applies on play');
  await expect(newest.getByTestId('order-chip')).toHaveText('SENT');
  await expect(newest.locator('.past')).toHaveText('applies on play');
  await page.evaluate(() => window.__skeinStore.getState().play());
  await expect(button).toHaveText('Clear high priority');
  await page.evaluate(() => window.__skeinStore.getState().pause());
  await expect.poll(() => newest.getByTestId('order-chip').textContent(), { timeout: 20_000 }).toBe('AT STATION');
  await expect(page.getByTestId('rail-orders')).toHaveCount(0);
  await expect(page.getByTestId('panel')).toContainText('HIGH PRIORITY · 2 slots');
  await expect(page.getByTestId('custody-count')).toHaveText(/^[0-9] of 2$/);
  // The station applied it: the selected track (renames followed) is HIGH in the frame.
  const high = await page.evaluate((k) => {
    const s = window.__skeinStore.getState();
    const { origin, seq } = s.selection as { origin: number; seq: number };
    const t = s.curr!.tracks;
    for (let o = 0; o + k.stride <= t.length; o += k.stride) if (t[o + k.origin] === origin && t[o + k.seq] === seq) return t[o + k.high];
    return -1;
  }, layout);
  expect(high).toBe(1);
  // Under View as the Orders panel stays, the operator's in every lens, and shows no station number, its Go to's names and
  // tooltips included: the track by its own identity (the Lenses constraint). Back in the picture, by its number.
  const words = () =>
    page.getByTestId('orders-panel').evaluate((p) => [p.textContent ?? '', ...[...p.querySelectorAll('[aria-label], [title]')].flatMap((el) => [el.getAttribute('aria-label') ?? '', el.getAttribute('title') ?? ''])].join(' | '));
  await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    s.select({ kind: 'drone', id: s.curr!.links[0] });
  });
  await page.keyboard.press('3');
  await expect.poll(() => newest.locator('.order-title').textContent()).toBe(`High priority · ${ownName(track)}`);
  expect(await words()).not.toMatch(/\bT\d{3}\b/);
  // Its Go to, named for the track by its identity here, returns to the operator picture first, as every Go to under View as
  // does, and selects the track (`goTo`).
  await newest.getByRole('button', { name: `Go to ${ownName(track)}`, exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().lens)).toBe('picture');
  expect(await page.evaluate(() => window.__skeinStore.getState().selection?.kind)).toBe('track');
  await expect.poll(() => newest.locator('.order-title').textContent()).toBe(named);
  expect(await words()).toMatch(/\bT\d{3}\b/);
  // A jump to the area's input shows its order's card without taking the focus (C16; F34; Task 10 review m-4): from the
  // Tracks panel, Enter on the input's mark on the strip opens Orders, the card in view and marked with the rows' pulse, and
  // the focus still on the mark.
  const areaTick = await page.evaluate(() => window.__skeinStore.getState().events.find((x) => 'OperatorInput' in x.kind && 'AddWatchArea' in (x.kind.OperatorInput as object))!.tick);
  const areaCard = page.getByTestId('orders-panel').getByTestId('order-card').filter({ hasText: 'Watch area · Smoke watch' });
  const areaId = (await areaCard.getAttribute('data-id'))!;
  await page.evaluate(() => {
    const w = window as unknown as { __cards: string[] };
    w.__cards = [];
    new MutationObserver(() => {
      for (const c of document.querySelectorAll<HTMLElement>('.order-card.onset')) if (!w.__cards.includes(c.dataset.id!)) w.__cards.push(c.dataset.id!);
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    window.__skeinStore.getState().setListPanel('tracks');
  });
  await expect(page.getByTestId('list-slot')).toHaveAttribute('data-panel', 'tracks');
  const inputMark = page.getByRole('toolbar', { name: 'Events' }).getByRole('button', { name: `Operator input: watch area Smoke watch, ${formatClock(areaTick, 10)}`, exact: true });
  await inputMark.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().landed)).toBe(areaTick);
  await expect(page.getByTestId('orders-panel')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __cards: string[] }).__cards)).toEqual([areaId]);
  await expect(areaCard).toBeInViewport();
  expect(await page.evaluate(() => window.__skeinStore.getState().orderReveal)).toBeNull();
  await expect(inputMark).toBeFocused();
  expect(errors).toEqual([]);
});

test("a degenerate outline cannot be placed, and an input the engine refuses shows the engine's reason in the operator's words and does not stay pending", async ({
  page,
}) => {
  // About 1.8 s here in one run on one worker (M1.5c Task 9's fix round, with another lane's browser suite on the machine;
  // 1.0 to 1.2 s on a quiet one before the fix round's focus checks, 0.9 s before the Orders checks): the load, the drawing
  // refused, the inputs refused, their order cards, two branches and the panel keys' focus. Under the 60 s floor. M1.5d Task
  // 9's fix round keeps the focus on Watch area through the run's end: 1.3 to 2.1 s in six runs on a loaded machine.
  test.setTimeout(onCi(ciTimeout(2_200)));
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  // In the view: two distinct vertices (a third click on the second) do not close into an area.
  await page.keyboard.press('w');
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const [cx, cy] = [stage.x + stage.width / 2, stage.y + stage.height / 2];
  for (const [dx, dy] of [
    [0, 0],
    [80, 0],
    [80, 0],
  ]) {
    await page.mouse.click(cx + dx, cy + dy);
  }
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('draw-tool')).toBeVisible();
  await expect(page.getByLabel('Name')).toHaveCount(0);
  // Esc cancels the drawing; nothing was sent.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('draw-tool')).toHaveCount(0);
  expect(await page.evaluate(() => window.__skeinStore.getState().pending.length)).toBe(0);
  // Sent anyway, two vertices: the engine refuses it.
  const line = watchAreaInput(
    'Line',
    [
      { e: 1000, n: 1000 },
      { e: 1600, n: 1000 },
    ],
    2,
  );
  const pending = await page.evaluate(async (input) => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.sendInput(input);
    return window.__skeinStore.getState().pending.length;
  }, line);
  expect(pending).toBe(0);
  // The engine's reason in the operator's words: the form's parts, no input or field names (#10).
  await expect(page.getByTestId('toast')).toHaveText('Watch area refused: the outline needs at least 3 points, found 2');
  // Its order keeps its card (design §4.10, F30): REFUSED, in the same words; nothing in progress.
  await page.keyboard.press('o');
  const cards = page.getByTestId('orders-panel').getByTestId('order-card');
  await expect(cards.first().locator('.order-title')).toHaveText('Watch area · Line · P1');
  await expect(cards.first().getByTestId('order-chip')).toHaveText('REFUSED');
  await expect(cards.first().locator('.detail')).toHaveText('the outline needs at least 3 points, found 2');
  await expect(page.getByTestId('rail-orders')).toHaveCount(0);
  // At the end of the run an input would be scheduled for a tick never stepped: the engine refuses
  // it, rather than it pending for ever (I2). From here each notice is held (`holdNotices`) past the
  // checks between it and its own, which CI's pace can make longer than its 4 s.
  await holdNotices(page);
  // Watch area holds the focus as the run reaches its end (Task 9 review I-1).
  await page.getByRole('button', { name: 'Watch area', exact: true }).focus();
  const end = await page.evaluate(async (input) => {
    const s = window.__skeinStore.getState();
    await s.seek(s.session!.durationTicks);
    await window.__skeinStore.getState().sendInput(input);
    return { tick: window.__skeinStore.getState().curr!.tick, pending: window.__skeinStore.getState().pending.length };
  }, trackPriorityInput({ origin: 1, seq: 1 }, true));
  expect(end.pending).toBe(0);
  // Said as the run having ended, not as ticks (#10).
  expect(end.tick).toBe(await page.evaluate(() => window.__skeinStore.getState().session!.durationTicks));
  await expect(page.getByTestId('toast')).toHaveText('High priority refused: the run has ended, so nothing more can be applied');
  await expect(cards.first().getByTestId('order-chip')).toHaveText('REFUSED');
  await expect(cards.first().locator('.detail')).toHaveText('the run has ended, so nothing more can be applied');
  // There the view refuses a watch area at once, before anything is drawn, and its button is off (by its exact name: an
  // order card's Go to names a watch area too): `aria-disabled`, so the focus it held before the run reached its end stays
  // on it (R1; Task 9 review I-1).
  const watchArea = page.getByRole('button', { name: 'Watch area', exact: true });
  await expect(watchArea).toBeFocused();
  await expect(watchArea).toBeDisabled();
  await expect(watchArea).toHaveAttribute('aria-disabled', 'true');
  // Its icon fades, as the zoom pair's spent one does, never the button, so its focus ring stays whole.
  expect(await watchArea.evaluate((el) => [getComputedStyle(el).opacity, getComputedStyle(el.querySelector('svg')!).opacity])).toEqual(['1', '0.5']);
  await page.keyboard.press('w');
  await expect(page.getByTestId('draw-tool')).toHaveCount(0);
  await expect(page.getByTestId('toast')).toHaveText('Watch area refused: the run has ended, so nothing more can be applied');
  // Enter on the focused button goes to the same refusal: nothing drawn, and the focus stays.
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('draw-tool')).toHaveCount(0);
  expect(await page.evaluate(() => window.__skeinStore.getState().drawing)).toBe(false);
  await expect(watchArea).toBeFocused();
  await expect(page.getByRole('button', { name: 'Watch area', exact: true })).toHaveAttribute('title', 'The run has ended: nothing more can be applied');
  // Back in the run, high priority on a track the operator picture does not hold (renamed or dropped
  // since the frame shown): the engine refuses it, through the worker's check, and nothing pends.
  const gone = await page.evaluate(async (input) => {
    const s = window.__skeinStore.getState();
    await s.seek(1000);
    await s.sendInput(input);
    return window.__skeinStore.getState().pending.length;
  }, trackPriorityInput({ origin: 999, seq: 999 }, true));
  expect(gone).toBe(0);
  // A station identity the log never numbered reads as its own, never as the engine's `T999.999` (F38, H5).
  await expect(page.getByTestId('toast')).toHaveText('High priority refused: D999·#999 is not in the operator picture; it may have been renamed or dropped');
  // Its card says the same; the one refused at the run's end, sent after the tick now shown, reads AHEAD with no branch:
  // it is in the timeline still (notes §4.1). The view's own refusal of a drawing sent nothing, so it has no card.
  await expect(cards).toHaveCount(3);
  await expect(cards.first().locator('.order-title')).toHaveText('High priority · D999·#999');
  await expect(cards.first().getByTestId('order-chip')).toHaveText('REFUSED');
  await expect(cards.first().locator('.detail')).toHaveText('D999·#999 is not in the operator picture; it may have been renamed or dropped');
  await expect(cards.nth(1).getByTestId('order-chip')).toHaveText('AHEAD');
  await expect(cards.nth(1)).toHaveClass(/\bahead\b/);
  // An area sent here branches the timeline at 1,000, and scheduled after it, it waits, paused: SENT, in progress. The
  // branch discards the run-end refusal with the future it was made in, and says so (Task 9 review m-1).
  const spur = (name: string) => watchAreaInput(name, [{ e: 1000, n: 1000 }, { e: 1600, n: 1000 }, { e: 1600, n: 1600 }], 2);
  await page.evaluate((input) => window.__skeinStore.getState().sendInput(input), spur('Spur'));
  await expect(page.getByTestId('jump-notice')).toHaveText('Timeline branched at T+01:40; the earlier future is discarded, with 1 order');
  await expect(cards.filter({ hasText: 'the run has ended' })).toHaveCount(0);
  await expect(cards).toHaveCount(3);
  await expect(cards.first().locator('.order-title')).toHaveText('Watch area · Spur · P1');
  await expect(cards.first().getByTestId('order-chip')).toHaveText('SENT');
  await expect(page.getByTestId('rail-orders')).toHaveText('1');
  // A second branch, at 500, discards it and the refusal sent at 1,000, and says so (C12); its Go to had the focus, which
  // goes to the panel's heading, never to the page (design §10.1).
  await cards.first().getByRole('button', { name: 'Go to Watch area · Spur · P1' }).focus();
  await page.evaluate(async (input) => {
    const s = window.__skeinStore.getState();
    await s.seek(500);
    await s.sendInput(input);
  }, spur('Spur 2'));
  await expect(page.getByTestId('jump-notice')).toHaveText('Timeline branched at T+00:50; the earlier future is discarded, with 2 orders');
  await expect(cards.locator('.order-title')).toHaveText(['Watch area · Spur 2 · P1', 'Watch area · Line · P1']);
  const heading = page.getByTestId('orders-panel').getByRole('heading', { name: 'Orders' });
  await expect(heading).toBeFocused();
  // O collapses the panel that holds the focus: the focus goes to its rail button, never to the page (Task 9 review m-4).
  await page.keyboard.press('o');
  await expect(page.getByTestId('orders-panel')).toHaveCount(0);
  await expect(page.locator('.tool-rail button[data-panel="orders"]')).toBeFocused();
  // So does N, from the Alerts panel.
  await page.keyboard.press('n');
  await page.getByTestId('alerts-panel').getByRole('heading', { name: 'Alerts' }).focus();
  await page.keyboard.press('n');
  await expect(page.getByTestId('alerts-panel')).toHaveCount(0);
  await expect(page.locator('.tool-rail button[data-panel="alerts"]')).toBeFocused();
});

test('the header and the timeline show one clock, and the slider reads out as that time; the Zulu DTG beside it is the same instant, 12 px after it (ruling 5)', async ({ page }) => {
  // About 21.7 s here at its slowest of six runs on one worker (M1.5c Task 5; 21.4 s in the one with no engine run
  // beside it): most of it 90 display frames of Valley Watch at 16×, then the frames in flight at the pause waited out.
  // The larger canvas and the context ring make every Valley Watch frame costlier, and frames drawn in software run
  // ~5.5× slower on CI, so 21.7 s × 5.5 × 1.6 = 191 s.
  test.setTimeout(onCi(ciTimeout(21_700)));
  // The session's start the URL fixes (C11): 13:59:50Z, so the DTG's minute turns at T+00:10, T+01:10, and so on.
  const EPOCH = Date.UTC(2026, 8, 30, 13, 59, 50);
  await page.goto('/?seed=1&lookahead=0&epoch=2026-09-30T13:59:50Z');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    s.setRate(160);
    s.play();
  });
  // At 16× a quarter second is four simulated seconds: two clocks sampled apart disagree at once.
  const pairs = await page.evaluate(async () => {
    const out: [string, string, string][] = [];
    for (let i = 0; i < 90; i++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const hud = document.querySelector('[data-testid="clock"]')!.textContent!;
      const timeline = document.querySelector('[data-testid="timeline-clock"]')!.textContent!.split(' / ')[0];
      out.push([hud, timeline, document.querySelector('[data-testid="dtg"]')!.textContent!]);
    }
    return out;
  });
  expect(new Set(pairs.map(([h]) => h)).size, 'the clock moved').toBeGreaterThan(2);
  expect(pairs.filter(([h, t]) => h !== t)).toEqual([]);
  // The DTG is the instant of the same sample's `T+` on every frame (no second clock): its minute turns with `T+`'s second.
  const seconds = (clock: string) => clock.slice(2).split(':').reduce((m, v) => m * 60 + Number(v), 0);
  expect(pairs.filter(([h, , d]) => d !== dtg(EPOCH, seconds(h) * 10, 10, true))).toEqual([]);
  // That check bites only across a minute's turn, so one must fall inside the frames (Task 5 review m-2): the loop starts
  // near T+00:00 and runs 24 simulated seconds or more at 16×, past the first turn at T+00:10. `Hud.test.ts` holds the
  // same one-clock rule without timing.
  expect(new Set(pairs.map(([, , d]) => d)).size, 'a minute turned inside the 90 frames').toBeGreaterThan(1);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  // The frames in flight at the pause land first, so the tick read is the one the strip settles on, a minute's turn
  // included. The paused canvas then draws nothing, the DTG's clock among what it does not wait on (Review Focus 3).
  await framesSettled(page);
  const at = await page.evaluate(() => window.__skeinStore.getState().curr!.tick);
  // At the default 1280 px the strip is compact (below 1500 px): `301405Z`, the day, hour and minute of that tick. The full
  // form in the strip is the laptop's strip test's, at 1600 px, where its frames cost this loop nothing.
  await expect(page.getByTestId('dtg')).toHaveText(dtg(EPOCH, at, 10, true), { timeout: 20_000 });
  // Shown, not only present: neither `visibility: hidden` nor a zero box (Task 5 review m-3).
  await expect(page.getByTestId('dtg')).toBeVisible();
  // Its tooltip leads with the same instant in full, then the session's start (the Global Constraints' DTG).
  await expect(page.getByTestId('dtg')).toHaveAttribute('title', dtgTitle(EPOCH, at, 10));
  // One baseline group (ruling 8): the DTG stands the group's 12 px after `T+`.
  const [clock, group] = [(await page.getByTestId('clock').boundingBox())!, (await page.getByTestId('dtg').boundingBox())!];
  expect(Math.round(group.x - (clock.x + clock.width))).toBe(12);
  const slider = page.getByRole('slider', { name: 'Simulation time' });
  await expect(slider).toHaveAttribute('aria-valuetext', /^T\+\d\d:\d\d$/);
  // Both read in one pass: a frame that lands after the pause cannot fall between the two reads.
  const [shown, valuetext] = await page.evaluate(() => [
    document.querySelector('[data-testid="timeline-clock"]')!.textContent!.split(' / ')[0],
    document.querySelector('input[aria-label="Simulation time"]')!.getAttribute('aria-valuetext'),
  ]);
  expect(valuetext).toBe(shown);
});

test('a paused jump shows the fleet of the tick it lands on as the clock moves, not at the next sample (#13)', async ({ page }) => {
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(0);
  });
  // At tick 0 every drone is idle; ten ticks on, every one patrols.
  await expect(page.getByTestId('fleet')).toHaveText('0 custody · 0 search');
  const shown = await page.evaluate(() => {
    const store = window.__skeinStore;
    const landed = new Promise<{ fleet: string; clock: string; tick: number }>((resolve) => {
      const off = store.subscribe((next, prev) => {
        if (next.seeks === prev.seeks) return;
        off();
        // After the landing frame's own task: what the view commits for it, and no figure sample (`FIGURE_HZ`).
        setTimeout(() =>
          resolve({
            fleet: document.querySelector('[data-testid="fleet"]')!.textContent!,
            clock: document.querySelector('[data-testid="clock"]')!.textContent!,
            tick: store.getState().curr!.tick,
          }),
        );
      });
    });
    void store.getState().seek(50);
    return landed;
  });
  // The clock and the fleet both read the landing, together: before, the clock moved at once and the
  // fleet waited for its next sample, which a throttled page can hold back for seconds.
  expect(shown).toEqual({ fleet: '0 custody · 8 search', clock: formatClock(50, 10), tick: 50 });
});

test('a click on a label selects what it names, and a press on one still pans the map', async ({ page }) => {
  // About 16.0 s here at its slowest, over two or more runs on one worker with the machine quiet (Task 8's suite
  // timing, pre-flight M4): it seeks Valley Watch 3,100 ticks from the start. The larger canvas and the context ring
  // make every Valley Watch frame costlier, and frames drawn in software run ~5.5× slower on CI, so 16.0 s × 5.5 × 1.6
  // = 141 s. PR #10's CI fix (round 4) chooses its label once the seek's frames settle (`framesSettled`): re-timed by the
  // same rule, 16.8, 17.6, 13.8, 15.3, 16.4 and 12.0 s, so 17.6 s × 5.5 × 1.6 = 155 s.
  // M2b's explicit ring-margin setup passed three loaded runs in 16.887, 17.256 and 16.948 s; the 17.6 s basis stays.
  test.setTimeout(onCi(ciTimeout(17_600)));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3100);
  });
  // Once the seek's frames settle, not after a fixed 700 ms: the label chosen is the one the click will find.
  await framesSettled(page);
  // A shown track label whose centre lies outside every drawn symbol and farther than the pick radius
  // from each, so only the label can name what a click there selects: page coordinates, and its key.
  const label = await page.evaluate(
    ({ start, span, extents, pickPx }) => {
      const m = window.__skeinMarks;
      const stage = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
      // A track's label by its key's span, never by the prefix `1`, which the grid's `11…` keys match too (Task 4
      // review m-4).
      for (const el of document.querySelectorAll<HTMLElement>('.label:not([hidden])')) {
        const key = Number(el.dataset.key);
        if (!(key >= start && key < start + span)) continue;
        const r = el.getBoundingClientRect();
        const [x, y] = [r.left + r.width / 2 - stage.left, r.top + r.height / 2 - stage.top];
        let clear = true;
        for (let i = 0; i < m.count && clear; i++) {
          if (!m.visible[i]) continue;
          const e = m.cell[i] * 4;
          const inside = x >= m.x[i] + extents[e] && x <= m.x[i] + extents[e + 2] && y >= m.y[i] + extents[e + 1] && y <= m.y[i] + extents[e + 3];
          clear = !inside && Math.hypot(m.x[i] - x, m.y[i] - y) > pickPx;
        }
        if (clear) return { key: Number(el.dataset.key), x: stage.left + x, y: stage.top + y };
      }
      return null;
    },
    { start: KEY.track, span: KEY_SPAN, extents: Array.from(EXTENTS), pickPx: PICK_PX },
  );
  expect(label, 'a track label clear of every symbol').not.toBeNull();
  const { origin, seq } = trackOfKey(label!.key);
  await page.mouse.click(label!.x, label!.y);
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', `track:${origin}.${seq}`);
  // The full-tile fit can leave less than 80 px to the context ring's west edge. Zoom in so this drag tests label
  // pointer ownership with room to pan, then settle the camera before choosing its origin and measuring movement.
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await framesSettled(page);
  const ring = ringSquare(await page.evaluate(() => window.__skeinStore.getState().session!.terrain.header));
  const room = await page.evaluate(({ e0, n1 }) => {
    const { footprint: f, mpp } = window.__skeinView;
    const corners = [0, 2, 4, 6, 8, 10, 12, 14];
    return { west: (Math.min(...corners.map((k) => f[k])) - e0) / mpp, north: (n1 - Math.max(...corners.map((k) => f[k + 1]))) / mpp };
  }, ring);
  expect(room.west, 'room for the 80 px rightward drag before the west ring clamp').toBeGreaterThan(80);
  expect(room.north, 'room for the 40 px downward drag before the north ring clamp').toBeGreaterThan(40);
  // The card now stands over the canvas's right: the labels leave it for the visible stage, and one is picked there.
  await expect.poll(() => labelsOutside(page)).toEqual([]);
  // A drag that starts on a label pans the map: the selection stays and nothing new is picked. The
  // label takes no pointer events, so the press lands on the map's canvas; were labels to take them,
  // the click above would fail (a press on a label is no press on the map), and this pan with it.
  const before = await page.evaluate(() => JSON.stringify(window.__skeinStore.getState().selection));
  await expect.poll(async () => (await labelKeys(page, 'drone')).length).toBeGreaterThan(0);
  const otherKey = (await labelKeys(page, 'drone'))[0];
  const other = page.locator(`.label:not([hidden])[data-key="${otherKey}"]`);
  const drone = otherKey - KEY.drone;
  const ob = (await other.boundingBox())!;
  const [ox, oy] = [ob.x + ob.width / 2, ob.y + ob.height / 2];
  const under = await page.evaluate(([x, y]) => document.elementFromPoint(x, y) === document.querySelector('[data-testid="stage"] canvas'), [ox, oy]);
  expect(under, 'the stage canvas is what lies under a label').toBe(true);
  const symbolOf = (id: number) =>
    page.evaluate(
      ({ a, kind }) => {
        const m = window.__skeinMarks;
        for (let i = 0; i < m.count; i++) if (m.kind[i] === kind && m.a[i] === a) return { x: m.x[i], y: m.y[i] };
        return null;
      },
      { a: id, kind: MARK.drone },
    );
  const from = (await symbolOf(drone))!;
  await page.mouse.move(ox, oy);
  await page.mouse.down();
  await page.mouse.move(ox + 80, oy + 40, { steps: 5 });
  await page.mouse.up();
  expect(await page.evaluate(() => JSON.stringify(window.__skeinStore.getState().selection))).toBe(before);
  // The map moved with the pointer: the drone the label names now stands 80 px right and 40 px down.
  await expect
    .poll(async () => {
      const to = (await symbolOf(drone))!;
      return Math.max(Math.abs(to.x - from.x - 80), Math.abs(to.y - from.y - 40));
    })
    .toBeLessThanOrEqual(3);
});

test('a wheel draws until the map settles, then nothing; all the way out, turned and tilted, the ring clamp settles inside the ring (Task 8b; Task 8 review M2)', async ({ page }) => {
  // Placed here, in shard 2's span of the untagged tests, by M1.5d Task 11's balance of CI's shards by time
  // (`docs/perf/m1-5/d-measurements.md`, Step 5).
  // About 12.7 s here at its slowest of four, on one worker: a Valley Watch load until the ring, thirteen wheel steps, a
  // right-drag and three still windows. Frames drawn in software run ~5.5× slower on CI: 12.7 s × 5.5 × 1.6 = 112 s.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(12_700 * 5.5 * 1.6))));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().context !== null && (window.__skeinStore.getState().curr?.tick ?? 0) > 30);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const frame = await frameMs(page);
  expect(await framesWhileStill(page, frame), 'frames paused and still').toBeLessThanOrEqual(2);
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const [cx, cy] = [stage.x + stage.width / 2, stage.y + stage.height / 2];
  await page.mouse.move(cx, cy);
  const mpp = () => page.getByTestId('scale-bar').getAttribute('data-mpp');
  const [was, before] = [await mpp(), await framesDrawn(page)];
  await page.mouse.wheel(0, -400);
  // The wheel draws: the map zooms in, and the scale bar follows the frame drawn.
  await expect.poll(async () => (await framesDrawn(page)) - before, FRAME_WAIT).toBeGreaterThan(0);
  await expect.poll(mpp, FRAME_WAIT).not.toBe(was);
  expect(await framesWhileStill(page, frame), 'frames once the wheel stops').toBeLessThanOrEqual(2);
  // All the way out, then turned and tilted by a right-drag: the clamp fits the canvas inside the ring in the frames the
  // moves draw, leaving nothing for a frame that would never come, and then the canvas draws nothing.
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 800);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(cx + 160, cy - 120, { steps: 8 });
  await page.mouse.up({ button: 'right' });
  await expect.poll(() => page.evaluate(() => Math.abs(window.__skeinView.azimuth)), FRAME_WAIT).toBeGreaterThan(0.1);
  expect(await framesWhileStill(page, frame), 'frames once the clamp settles').toBeLessThanOrEqual(2);
  // The ring's outermost samples, ENU m (`ringSquare` of the Valley of Fire tile), against the footprint at both levels.
  const outside = await page.evaluate(() => {
    const f = window.__skeinView.footprint;
    return [0, 2, 4, 6, 8, 10, 12, 14].filter((k) => f[k] < -10225.5 || f[k] > 20455.5 || f[k + 1] < -10225.5 || f[k + 1] > 20455.5).map((k) => [f[k], f[k + 1]]);
  });
  expect(outside).toEqual([]);
});

test("the laptop: the card takes the list's slot with a back control; ↓ steps through the card's own list; back returns the focus to its row, Esc to where the card came from; a rename moves no focus; a reopened, cleared alert's message shows whole beside its chips at both widths (F3; review I-1, I-2, m-2, m-5; M1.5c Task 7 review D1)", async ({ page }) => {
  // Placed here, in shard 2's span of the untagged tests, by M1.5d Task 11's balance of CI's shards by time
  // (`docs/perf/m1-5/d-measurements.md`, Step 5).
  // About 27.6 s here at its slowest of three (26.3–27.6 s, one worker; Task 7's fix round 1 added the focus checks and the
  // rename, about 4 s, and the desktop's rename about 1.5 s more; M1.5c Task 7's fix round the Alerts panel's closed rows at
  // both widths, about 1 s): the load, one seek, keys and clicks in a paused scene at 1366 × 768 with two still windows, then
  // three short seeks to a rename of the selected track, and two more at 1600 × 900. M1.5c Task 14's fix round loads the
  // reopened entry's scene first: 27.1–28.2 s in three runs. With the rename found from T+01:40, a seek back and two seeks
  // of seed 1's run as it is since v0.3.2: 35.4, 34.4 and 34.9 s over three runs on one worker, and 36.4 s in a fourth.
  test.setTimeout(onCi(ciTimeout(36_400)));
  const poll = { timeout: 20_000 };
  // A reopened, cleared entry: its message whole beside both chips, ×2 and CLEARED, at the laptop and at 1600 px
  // (closedRows; M1.5c Task 7 review D1). Since staleness took custody's on-delay, no entry reopens in Valley Watch's 20
  // seeds; Valley Watch (M0) seed 12 holds one at 2,500, T006's staleness from 1,918, open at 2,018, reopened at 2,135 and
  // cleared at 2,288 (`not measured for 0:25`).
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/?scenario=/valley-watch-m0.json&seed=12&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(2500);
  });
  await page.waitForFunction(() => window.__skeinStore.getState().landed === 2500, undefined, poll);
  const reopened = page.locator('[data-testid="alert-row"][data-key="stale:6:1918"]');
  await page.keyboard.press('n');
  for (const [width, height] of [
    [1366, 768],
    [1600, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(reopened).toHaveAttribute('data-state', 'cleared', poll);
    await expect(reopened.locator('.line2 .chip').first()).toHaveText('×2');
    await expect(reopened.locator('.line2 .message')).toHaveText('not measured for 0:25');
    expect(await closedRows(page), `at ${width} px`).toMatchObject({ problems: [] });
  }
  await atFiveTen(page, 1366, 768);
  // From the Alerts panel, as the operator came to the Tracks list before (the list opens at the start).
  await page.keyboard.press('n');
  await expect(page.getByTestId('alerts-panel')).toBeVisible(poll);
  await page.getByRole('button', { name: 'Tracks', exact: true }).click();
  const rows = page.getByTestId('list-slot').locator('button.list-row');
  await expect.poll(() => rows.count(), poll).toBeGreaterThan(1);
  const [first, second] = [await rows.nth(0).getAttribute('data-sel'), await rows.nth(1).getAttribute('data-sel')];
  expect(first).not.toBe(second);
  await rows.nth(0).click();
  const panel = page.getByTestId('panel');
  await expect(panel).toHaveAttribute('data-slot', 'slot', poll);
  await expect(panel.getByTestId('back')).toHaveText('Tracks');
  const inPanel = () => page.evaluate(() => document.activeElement?.closest('[data-testid="panel"]') !== null);
  await expect.poll(inPanel, poll).toBe(true);
  await page.keyboard.press('ArrowDown');
  await expect(panel).toHaveAttribute('data-selected', second!, poll);
  // Stepped and flown to, the paused canvas then draws nothing (render on demand).
  const frame = await frameMs(page);
  expect(await framesWhileStill(page, frame), 'frames paused, the slot card stepped').toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('list-slot')).toBeVisible(poll);
  const focusedRow = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.sel);
  await expect.poll(focusedRow, poll).toBe(second);
  expect(await framesWhileStill(page, frame), 'frames paused, the card closed and its row focused').toBe(0);
  // Enter on the row opens its card again; the back control hands the focus back to the row too.
  await page.keyboard.press('Enter');
  await expect(panel).toHaveAttribute('data-selected', second!, poll);
  await panel.getByTestId('back').click();
  await expect.poll(focusedRow, poll).toBe(second);
  // A card opened while another control holds the focus (as the HUD's unheld cycle opens one): back goes to the list's row
  // (review I-1); Esc goes back to that control (the controller's focus ruling).
  const selectKey = (sel: string) =>
    page.evaluate((k) => {
      const [origin, seq] = k.slice('track:'.length).split('.').map(Number);
      window.__skeinStore.getState().select({ kind: 'track', origin, seq });
    }, sel);
  const zoomIn = page.getByRole('button', { name: 'Zoom in' });
  const focusedLabel = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  await zoomIn.focus();
  await selectKey(first!);
  await expect(panel).toHaveAttribute('data-selected', first!, poll);
  await expect.poll(inPanel, poll).toBe(true);
  await panel.getByTestId('back').click();
  await expect.poll(focusedRow, poll).toBe(first);
  await zoomIn.focus();
  await selectKey(first!);
  await expect.poll(inPanel, poll).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('list-slot')).toBeVisible(poll);
  await expect.poll(focusedLabel, poll).toBe('Zoom in');
  // A drone's card steps through the Drones list, never into the tracks (review m-5).
  const drone = await page.evaluate(() => {
    const l = window.__skeinStore.getState().curr!.links;
    window.__skeinStore.getState().select({ kind: 'drone', id: l[0] });
    return l[0];
  });
  await expect(panel).toHaveAttribute('data-selected', `drone:${drone}`, poll);
  await expect.poll(inPanel, poll).toBe(true);
  await page.keyboard.press('Home');
  await expect(panel).toHaveAttribute('data-selected', /^drone:\d+$/, poll);
  const top = await panel.getAttribute('data-selected');
  await page.keyboard.press('ArrowDown');
  await expect(panel).not.toHaveAttribute('data-selected', top!, poll);
  await expect(panel).toHaveAttribute('data-selected', /^drone:\d+$/);
  // A plain deselect moves no focus (M11): with the focus on the page and a card open, `select(null)` leaves it on the page,
  // where closing the card would hand it to a row or the rail. Read two frames on, once the list's return has been drawn.
  const twoFrames = () => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await selectKey(first!);
  await expect.poll(inPanel, poll).toBe(true);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.evaluate(() => window.__skeinStore.getState().select(null));
  await expect(page.getByTestId('list-slot')).toBeVisible(poll);
  await twoFrames();
  expect(await page.evaluate(() => document.activeElement === document.body), 'the focus stays on the page after a plain deselect').toBe(true);
  // A rename of the selected track (a merge the store follows) moves no focus into its card (review I-2). Find one in the
  // next 300 ticks of a track the picture holds now, select it, put the focus on Zoom in, and seek past the rename. From
  // T+01:40, where seed 1 merges T005 into T002 at tick 1,065: since a claim is read by position (v0.3.2) it has no rename
  // of a track the picture holds within 300 ticks of T+05:10 (the next after it is at 3,944, of a track confirmed 13 ticks
  // before).
  const renameFrom = 1000;
  await page.evaluate(async (t) => void (await window.__skeinStore.getState().seek(t)), renameFrom);
  await page.waitForFunction((t) => window.__skeinStore.getState().landed === t && window.__skeinStore.getState().curr?.tick === t, renameFrom, poll);
  const rename = await page.evaluate(async () => {
    const st = () => window.__skeinStore.getState();
    const from = st().curr!.tick;
    const tracks = st().curr!.tracks;
    const held = (o: number, q: number) => {
      for (let i = 0; i + 14 <= tracks.length; i += 14) if (tracks[i] === o && tracks[i + 1] === q) return true;
      return false;
    };
    await st().seek(from + 300);
    type Renamed = { old: { origin: number; seq: number }; new: { origin: number; seq: number } };
    const found = st().events.find((e) => e.tick > from && 'TrackRenamed' in e.kind && held((e.kind.TrackRenamed as Renamed).old.origin, (e.kind.TrackRenamed as Renamed).old.seq));
    await st().seek(from);
    if (!found) return null;
    const r = found.kind.TrackRenamed as Renamed;
    return { tick: found.tick, old: `track:${r.old.origin}.${r.old.seq}` };
  });
  expect(rename, 'a rename of a held track within 300 ticks of T+01:40').not.toBeNull();
  await selectKey(rename!.old);
  await expect(panel).toHaveAttribute('data-selected', rename!.old, poll);
  await zoomIn.focus();
  await page.evaluate((t) => window.__skeinStore.getState().seek(t), rename!.tick + 5);
  await expect(panel).not.toHaveAttribute('data-selected', rename!.old, poll);
  await expect(panel).not.toHaveAttribute('data-selected', 'none');
  await twoFrames();
  expect(await focusedLabel(), 'the focus stays on Zoom in through the rename').toBe('Zoom in');
  // At the desktop too, a focus in the card that the rename removes goes to the new card's heading, never to the page
  // (re-review n-1); the heading says whose knowledge it shows (its caption, `aria-describedby`).
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.evaluate((t) => window.__skeinStore.getState().seek(t), renameFrom);
  await selectKey(rename!.old);
  await expect(panel).toHaveAttribute('data-slot', 'right', poll);
  await expect(panel).toHaveAttribute('data-selected', rename!.old, poll);
  const heading = panel.locator('.card-head h2');
  await heading.focus();
  await page.evaluate((t) => window.__skeinStore.getState().seek(t), rename!.tick + 5);
  await expect(panel).not.toHaveAttribute('data-selected', rename!.old, poll);
  await twoFrames();
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAccessibleDescription(/^operator picture$/i);
});

test('a frame at a tick reached by playing is the frame a seek to that tick shows', async ({ page }) => {
  // With the look-ahead, as the app ships: it pins that the look-ahead keeps seek equal to live (C14).
  await page.goto('/?scenario=/crossing.json&seed=3');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  // Live: the frames playback posts at 16×, over 3 s and on until more than 20 have come, 20 s at most. A runner drawing in
  // software posts fewer, its core shared by the worker and the frames (PR #10's sweep at CI speed: 14 in 3 s), so the
  // count closes the window as well as the time. Crossing runs 600 s, 37.5 s at 16×: the window ends well short of it.
  const { seen: live, ended, ms } = await page.evaluate(async () => {
    const store = window.__skeinStore;
    const seen: { tick: number; arrays: string }[] = [];
    const off = store.subscribe((s, p) => {
      const c = s.curr;
      if (!c || c === p.curr || c.stats.ticksStepped === 0) return;
      seen.push({ tick: c.tick, arrays: JSON.stringify([c.drones, c.vehicles, c.fleet, c.tracks, c.links].map((a) => Array.from(a))) });
    });
    store.getState().setRate(160);
    store.getState().play();
    const began = performance.now();
    while ((performance.now() - began < 3000 || seen.length <= 20) && performance.now() - began < 20_000) await new Promise((resolve) => setTimeout(resolve, 50));
    store.getState().pause();
    off();
    const s = store.getState();
    return { seen, ended: s.curr!.tick >= s.session!.durationTicks, ms: Math.round(performance.now() - began) };
  });
  console.log(`seek equals live: ${live.length} frames played over ${ms} ms at 16×`);
  expect(ended, 'premise: the run had not ended').toBe(false);
  expect(live.length, 'the frames played').toBeGreaterThan(20);
  // The same ticks by seeking, latest first, so each seek goes back to a snapshot and re-simulates.
  // Not the last frame played: the engine stands there after the pause, and a seek to it would
  // compare the engine with itself.
  for (const want of [live[live.length - 2], live[Math.floor(live.length / 2)], live[5], live[1]]) {
    const got = await page.evaluate(async (tick) => {
      const from = window.__skeinStore.getState().curr!.tick;
      await window.__skeinStore.getState().seek(tick);
      const c = window.__skeinStore.getState().curr!;
      return { from, tick: c.tick, arrays: JSON.stringify([c.drones, c.vehicles, c.fleet, c.tracks, c.links].map((a) => Array.from(a))) };
    }, want.tick);
    expect(got.from, 'the seek moves the engine').not.toBe(want.tick);
    expect(got.tick).toBe(want.tick);
    expect(got.arrays === want.arrays, `the frame at ${want.tick}`).toBe(true);
  }
});

test("trails survive seeks: the trail layer a seek lands on is the one playing sent at that tick; drawn paused, they ask no frame; View as draws none; a stale track's trail since its last measurement is dotted from the step on (TR3, notes §2.3; ruling 4)", async ({ page }) => {
  // About 12.5 s here at its slowest of three, on one worker (8.4 s before M1.5c Task 12, measured beside it): Crossing's
  // load, 3 s of play at 16×, four seeks, a still window, a paused pan and two lens switches; then the test world's load,
  // three seeks, a still window and two lens switches.
  test.setTimeout(onCi(ciTimeout(12_500)));
  await page.goto('/?scenario=/crossing.json&seed=3&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  // Live: each trail layer playback sends at 16× over 3 s (one a simulated second), with the tick of the frame it came on.
  const sent = await page.evaluate(async () => {
    const store = window.__skeinStore;
    const seen: { tick: number; data: string }[] = [];
    const off = store.subscribe((s, p) => {
      if (s.trails && s.trails !== p.trails && s.curr && s.curr.stats.ticksStepped > 0) seen.push({ tick: s.curr.tick, data: JSON.stringify(Array.from(s.trails.data)) });
    });
    store.getState().setRate(160);
    store.getState().play();
    await new Promise((resolve) => setTimeout(resolve, 3000));
    store.getState().pause();
    off();
    return seen;
  });
  expect(sent.length).toBeGreaterThan(3);
  // The same ticks by seeking, latest first, so each seek goes back to a snapshot that holds the history (not the last
  // played: the engine stands there after the pause).
  for (const want of [sent[sent.length - 2], sent[Math.floor(sent.length / 2)], sent[1]]) {
    const got = await page.evaluate(async (tick) => {
      await window.__skeinStore.getState().seek(tick);
      const s = window.__skeinStore.getState();
      return { tick: s.curr!.tick, data: JSON.stringify(Array.from(s.trails!.data)) };
    }, want.tick);
    expect(got.tick).toBe(want.tick);
    expect(got.data === want.data, `the trail layer at ${want.tick}`).toBe(true);
  }
  // Back where the tracks have a history: drawn, and then the paused canvas draws nothing more. The fade follows the
  // frame's tick, never a clock, and a layer that is kept asks for no frame.
  await page.evaluate((tick) => window.__skeinStore.getState().seek(tick), sent[sent.length - 2].tick);
  const poll = { timeout: 20_000 };
  const segments = () => page.evaluate(() => window.__skeinSceneStats.trailSegments);
  await expect.poll(segments, poll).toBeGreaterThan(0);
  await framesSettled(page);
  const settled = await page.evaluate(() => window.__skeinRender.frames);
  await page.waitForTimeout(1500);
  expect((await page.evaluate(() => window.__skeinRender.frames)) - settled, 'frames paused and still, trails drawn').toBe(0);
  expect(await segments()).toBeGreaterThan(0);
  // A paused pan draws frames, yet rebuilds and sends no trail: nothing the trails read has changed (Task 8 review m-4).
  const builds = () => page.evaluate(() => window.__skeinSceneStats.trailBuilds);
  const [built, beforePan] = [await builds(), await page.evaluate(() => window.__skeinRender.frames)];
  const box = (await page.getByTestId('stage').boundingBox())!;
  const vs = await page.evaluate(() => window.__skeinStage);
  const [x, y] = [box.x + (vs.left + vs.right) / 2, box.y + (vs.top + vs.bottom) / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 120, y + 60, { steps: 6 });
  await page.mouse.up();
  await framesSettled(page);
  expect((await page.evaluate(() => window.__skeinRender.frames)) - beforePan, 'frames the pan drew').toBeGreaterThan(0);
  expect(await builds(), 'trail rebuilds over a paused pan').toBe(built);
  expect(await segments()).toBeGreaterThan(0);
  // View as: a drone's own knowledge holds no station history, so no trail; back in the operator picture, they return.
  const tag = page.getByTestId('lens-tag');
  await page.evaluate(() => window.__skeinStore.getState().select({ kind: 'drone', id: 1 }));
  await page.keyboard.press('3');
  await expect(tag).toHaveText('VIEW AS D1 · LOCAL KNOWLEDGE');
  await expect.poll(segments, poll).toBe(0);
  await page.keyboard.press('1');
  await expect(tag).toHaveText('OPERATOR PICTURE');
  await expect.poll(segments, poll).toBeGreaterThan(0);
  // Not vacuous: a lens switch is an input the trails read, so it rebuilt them.
  expect(await builds()).toBeGreaterThan(built);
  // The dead-reckoning tail (M1.5c Task 12; 2525D amplifier AI; ruling 4): a stale track's trail since its last measurement
  // dotted, the rest solid. Crossing keeps its tracks fresh, so the test world's first track to go stale, from its log
  // (Test Ridges seed 1: T001 from tick 1,049 to its drop at 1,250, measured): a tick before, fresh, nothing dotted; at the
  // step, its last 10 s, exactly 10 segments (samples 1,040 back to 950, since the measurement at 949; a step on a whole
  // second would add the zero-length segment to its own sample, 11); drawn paused, the dots ask no frame; View as draws
  // neither layer.
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const stale = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(1300);
    return window.__skeinStore.getState().events.find((e) => 'TrackStale' in e.kind)?.tick ?? null;
  });
  expect(stale, 'a track stale by tick 1,300').not.toBeNull();
  const dotted = () => page.evaluate(() => window.__skeinSceneStats.drSegments);
  const drawnAt = async (tick: number) => {
    await page.evaluate((t) => window.__skeinStore.getState().seek(t), tick);
    await page.waitForFunction((t) => window.__skeinStore.getState().curr?.tick === t, tick, poll);
    await framesSettled(page);
    return [await segments(), await dotted()];
  };
  const [freshSolid, freshDotted] = await drawnAt(stale! - 1);
  expect([freshSolid > 0, freshDotted], 'a tick before the step: solid trails, none dotted').toEqual([true, 0]);
  const [solid, dots] = await drawnAt(stale!);
  expect([solid > 0, dots], 'at the step: its 10 s since the measurement dotted, one segment a second, the rest solid').toEqual([true, 10]);
  // Settled already (`drawnAt`), over the same window as the solid trails above.
  const still = await page.evaluate(() => window.__skeinRender.frames);
  await page.waitForTimeout(1500);
  expect((await page.evaluate(() => window.__skeinRender.frames)) - still, 'frames paused and still, a dotted tail drawn').toBe(0);
  expect(await dotted()).toBe(dots);
  await page.evaluate(() => window.__skeinStore.getState().select({ kind: 'drone', id: 1 }));
  await page.keyboard.press('3');
  await expect(tag).toHaveText('VIEW AS D1 · LOCAL KNOWLEDGE');
  await expect.poll(async () => [await segments(), await dotted()], poll).toEqual([0, 0]);
  await page.keyboard.press('1');
  await expect.poll(dotted, poll).toBe(dots);
});

test('] to a handoff pauses, selects the track it names, and labels and pulses both drones at the far tier; the strip jumps from the keyboard (F34, cold visitor #7)', { tag: '@heavy' }, async ({ page }) => {
  // About 19.8 s here at its slowest of four on one worker, the machine quiet (18.4–19.8 s; Task 10's fix round 1): the
  // load to T+05:10, a zoom, three seeks and four jumps, a still window and a switch to View as. With a seek on to T+09:40
  // and a jump back from there, read on each frame (Task 12e): 38.2, 35.5 and 37.4 s over three runs on one worker, the
  // machine shared with another worktree's sweep, so 38.2 s × 5.5 × 1.6 = 337 s. With the jump back's premise asserted, the
  // jump made again at most twice (Task 12e+12f fix round): 37.0, 36.9 and 36.8 s over three runs on one worker, each meeting
  // it at the first jump, within the budget, which stood. M1.5d Task 13 re-timed it by the loaded rule this file keeps (the
  // slowest run while a second browser runs the smoke suite, the QoS watcher on, × 5.5 × 1.6;
  // `docs/perf/m1-5/d-measurements.md`, "The final figures"): 45.6, 47.3 and 43.9 s, then 49.6, 41.8 and 43.4 s, two batches
  // of three runs on one worker, so the slowest of the six, 49.6 s × 5.5 × 1.6 = 436 s; the quiet runs above set nothing.
  // With the jump back's figure clock held, one jump and no retry (PR #10's CI fix): 35.2, 36.9 and 37.5 s over three runs on
  // one worker, quiet, as before (36.8 to 37.0 s at the Task 12e+12f fix round), so the budget stands; and 181.4, 175.6 and
  // 176.8 s with the test run on one efficiency core, the browser's GPU process with it (frames about 1.4 s, slower than CI's).
  test.setTimeout(onCi(ciTimeout(49_600)));
  const poll = { timeout: 20_000 };
  await atFiveTen(page);
  const release = await holdNotices(page);
  // At the far tier (`tierOf`: over 16 m/px) a drone is badged, so only the jump's naming labels it (H7).
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await expect.poll(() => page.evaluate(() => window.__skeinView.mpp), poll).toBeGreaterThan(16);
  // The first marked event at its tick is a numbered handoff; the jump starts from the marked tick before it. Simulated by
  // T+05:10 (`?lookahead=0` simulates nothing past it: the Task 2 carry), so `]` from there has an event to find.
  const handoff = await page.evaluate(() => {
    type Kind = { Custody?: { drone: number; from: number | null; number: number | null; track: { origin: number; seq: number } } } & Record<string, unknown>;
    const marked = (k: Kind) => 'TrackConfirmed' in k || 'TrackDropped' in k || 'OperatorInput' in k || (k.Custody !== undefined && k.Custody.from !== null);
    const firsts: { tick: number; kind: Kind }[] = [];
    for (const e of window.__skeinStore.getState().events) {
      const k = e.kind as Kind;
      if (marked(k) && firsts[firsts.length - 1]?.tick !== e.tick) firsts.push({ tick: e.tick, kind: k });
    }
    const i = firsts.findIndex((e) => e.tick > 1000 && e.kind.Custody !== undefined && e.kind.Custody.number !== null);
    if (i < 1) return null;
    const c = firsts[i].kind.Custody!;
    return { tick: firsts[i].tick, before: firsts[i - 1].tick, drones: [c.drone, c.from!], track: `track:${c.track.origin}.${c.track.seq}` };
  });
  // The premise, pinned (keep-station made handoffs rarer, M2a): seed 1's first numbered handoff past T+01:40 is D5's T011
  // to D2 at 1129, the marked tick before it 1075, T011's confirmation. An engine change that moves it fails here, by name,
  // rather than leaving a check with nothing to check. It was D7's T004 to D38 at 1013, the mark before it at 970, until a
  // claim was read by position (v0.3.2); the three handoffs below and the renumbered track moved with it.
  expect(handoff, 'premise: the numbered handoff on seed 1 past tick 1000').toEqual({ tick: 1129, before: 1075, drones: [2, 5], track: 'track:12.0' });
  await page.evaluate((t) => window.__skeinStore.getState().seek(t), handoff!.before);
  await framesSettled(page);
  const pulsed = await page.evaluate(() => window.__skeinSceneStats.pulsesDrawn);
  const frame = await frameMs(page);
  // Playing when `]` is pressed, in one task so no tick passes, so the pause checked below is the jump's.
  await page.evaluate(() => {
    window.__skeinStore.getState().play();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ']' }));
  });
  // The notice says where it landed, in the live region (role status), at once.
  await expect(page.getByTestId('jump-notice')).toHaveText('Jumped to T+01:52 · D5 → D2 · T011', poll);
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().curr!.tick), poll).toBe(handoff!.tick);
  expect(await page.evaluate(() => window.__skeinStore.getState().playing)).toBe(false);
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', handoff!.track, poll);
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().named?.drones ?? []), poll).toEqual(handoff!.drones);
  // Labeled at the far tier, and only they: every other drone stands in a badge.
  // Each with its altitude, as a selected drone at every tier; the one handing over says so.
  for (const d of handoff!.drones) await expect(page.locator(`.label:not([hidden])[data-key="${KEY.drone + d}"]`)).toHaveText(new RegExp(`^D${d}(HANDOVER · )?\\d+ M AGL$`), poll);
  await expect.poll(() => labelKeys(page, 'drone'), poll).toHaveLength(2);
  // A smoke check only (H7): `Symbols.test.ts` proves the pulse, and the count is cumulative. The frames inside its 600 ms
  // draw it, so it must show where two frames fit in it (here, about 230 ms a frame: 3 frames, 6 rings); CI draws in
  // software, about a second a frame, and records the check as left to the unit test.
  if (frame < PULSE_MS / 2) await expect.poll(() => page.evaluate(() => window.__skeinSceneStats.pulsesDrawn), poll).toBeGreaterThan(pulsed);
  else test.info().annotations.push({ type: 'pulse', description: `a frame took ${Math.round(frame)} ms here: the pulse is left to the unit test` });
  // The forced labels sit inside the visible stage, clear of its furniture and of one another (spec §9 rule 4).
  await expect.poll(() => labelsOutside(page), poll).toEqual([]);
  const overlaps = () =>
    page.evaluate(() => {
      const boxes = [...document.querySelectorAll<HTMLElement>('.label:not([hidden])')].map((el) => el.getBoundingClientRect());
      let n = 0;
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) n += boxes[i].left < boxes[j].right && boxes[i].right > boxes[j].left && boxes[i].top < boxes[j].bottom && boxes[i].bottom > boxes[j].top ? 1 : 0;
      return n;
    });
  await expect.poll(overlaps, poll).toBe(0);
  // Then the pulse is over and the fly, if any, has landed: the paused canvas draws nothing, the labels still held (a pulse
  // that never ended would keep it drawing: render on demand, `pulsing`).
  await framesSettled(page);
  const settled = await framesDrawn(page);
  await page.waitForTimeout(1500);
  expect((await framesDrawn(page)) - settled, 'frames paused and still after the jump, its labels held').toBe(0);
  await expect(page.locator(`.label:not([hidden])[data-key="${KEY.drone + 2}"]`)).toBeVisible();
  // From the keyboard (WCAG 2.1.1, 4.1.2): the strip's marks are buttons named for their events; an arrow moves to the next,
  // Enter jumps there, and the focus stays on the mark pressed, never dropped to the page. Under reduced motion (design
  // §4.12), where the jump draws no ring: its labels alone show.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const rings = await page.evaluate(() => window.__skeinSceneStats.pulsesDrawn);
  const strip = page.getByRole('toolbar', { name: 'Events' });
  await strip.getByRole('button', { name: 'Handover T011, D5 to D2, T+01:52', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  const next = strip.getByRole('button', { name: 'Handover T003, D43 to D26, T+01:55', exact: true });
  await expect(next).toBeFocused();
  await page.keyboard.press('Enter');
  // The next handoffs, D43 → D26 at 1155 and D39 → D38 at 1293, at T+01:55 and T+02:09 (D14 → D26 at 1045 and D12 → D2 at
  // 1069 before v0.3.2).
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().curr!.tick), poll).toBe(1155);
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'track:2.11', poll);
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().named?.drones ?? []), poll).toEqual([26, 43]);
  for (const d of [26, 43]) await expect(page.locator(`.label:not([hidden])[data-key="${KEY.drone + d}"]`)).toBeVisible(poll);
  expect(await page.evaluate(() => window.__skeinSceneStats.pulsesDrawn), 'rings drawn under reduced motion').toBe(rings);
  await expect(next).toBeFocused();
  // The focused mark's tip gave way to the notice, which shows (rule 4, D1).
  const notice = page.getByTestId('jump-notice');
  await expect(notice).toHaveText('Jumped to T+01:55 · D43 → D26 · T003');
  await expect(notice).toBeVisible();
  // `]` pressed on a focused mark, its tip showing: the notice takes the line all the same, seen and in its live region
  // (review I-2; WCAG 4.1.3).
  await page.keyboard.press('ArrowRight');
  await expect(strip.getByRole('button', { name: 'Handover T002, D39 to D38, T+02:09', exact: true })).toBeFocused();
  await expect(page.getByRole('tooltip')).toHaveText(/^T\+02:09 · /);
  await page.keyboard.press(']');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().curr!.tick), poll).toBe(1293);
  await expect(notice).toHaveText('Jumped to T+02:09 · D39 → D38 · T002');
  await expect(notice).toBeVisible();
  await expect(notice).toHaveAttribute('role', 'status');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().named?.drones ?? []), poll).toEqual([38, 39]);
  // An event button with nothing to go to does nothing, pressed: the last jump's notice and names stand (review m2).
  await page.evaluate(() => window.__skeinStore.getState().seek(0));
  const previous = page.getByRole('button', { name: 'Previous event' });
  await expect(previous).toHaveAttribute('aria-disabled', 'true', poll);
  await previous.focus();
  await page.keyboard.press('Enter');
  await expect(previous).toBeFocused();
  await expect(notice).toHaveText('Jumped to T+02:09 · D39 → D38 · T002');
  expect(await page.evaluate(() => window.__skeinStore.getState().named?.drones)).toEqual([38, 39]);
  await release();
  // The notice cleared, the names go with it.
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().named), poll).toBeNull();
  await expect.poll(() => labelKeys(page, 'drone'), poll).toEqual([]);
  // A switch to View as clears a notice made in the Picture, held or not, so no station number shows under it; nor does
  // any mark's name (review I-1, m3).
  const held = await holdNotices(page);
  await page.keyboard.press(']');
  await expect(notice).toHaveText(/^Jumped to T\+00:00 · T\d{3} confirmed$/, poll);
  await page.evaluate(() => window.__skeinStore.getState().select({ kind: 'drone', id: 2 }));
  await page.keyboard.press('3');
  await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'view');
  await expect(notice).toHaveText('');
  expect(await page.evaluate(() => window.__skeinStore.getState().named)).toBeNull();
  const names = await strip.getByRole('button').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label') ?? ''));
  expect(names.length).toBeGreaterThan(0);
  expect(names.filter((n) => /T\d{3}/.test(n))).toEqual([]);
  await held();
  // A jump back from a later tick (Task 12e; the third cold visitor saw T030 and T003 where the landed tick holds neither):
  // from the landing's first drawn frame on, every track label names its track by the number the landed tick gives it, the
  // Tracks list's name for it, never a later moment's. Seed 1's (12, 0) is T011 from its confirmation at T+01:47 until T011
  // merges into T003 at tick 6,698, and the next track confirmed takes the identity two ticks later as T020: so at T+11:30,
  // where the label solver shows it, its label reads T020, a number no track has at T+01:47. (It was (21, 64), T015 at
  // T+09:29 and T012 from a second later, read from T+09:40, before v0.3.2.)
  await page.keyboard.press('1');
  await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'picture');
  await page.evaluate(() => window.__skeinStore.getState().select(null));
  await page.keyboard.press('f');
  await page.evaluate(() => window.__skeinStore.getState().seek(6900));
  await page.waitForFunction(() => window.__skeinStore.getState().landed === 6900, null, poll);
  await framesSettled(page);
  const renumbered = KEY.track + 12 * TRACK_ORIGIN + 0;
  await expect(page.locator(`.label:not([hidden])[data-key="${renumbered}"]`), 'premise: (12, 0) is T020 at T+11:30').toHaveText('T020');
  const confirmedMark = strip.getByRole('button', { name: 'Track confirmed T011, T+01:47', exact: true });
  await confirmedMark.focus();
  /**
   * The jump back from T+11:30, the scene still, the label layer's figure clock held from the click to the window's end
   * (`__skeinFigureClock.ms` at `Infinity`; PR #10's CI fix): no frame in it is a figure tick, on any runner, so only the
   * landing can name a track again, and a name it fails to give stays on every frame read. Every animation frame from the
   * landing's first drawn frame on, for `ms`, gives the track labels shown, by key. `ticks` counts the figure ticks struck from
   * the click to the window's end; `gap` is the time from the jump's first frame to the landing's, each read in the frame that
   * drew it (a callback asked after the canvas asked its own runs after it in the same frame), a measurement only. The clock is
   * put back at the end, and a frame asked, so the figures read again at their own period.
   */
  const jumpBack = () =>
    page.evaluate(
      async ({ start, span, ms, figureMs }) => {
        const store = window.__skeinStore;
        const render = window.__skeinRender;
        const clock = window.__skeinFigureClock;
        const frameAt = (drawn: () => boolean) =>
          new Promise<number>((resolve) => {
            const step = (ts: number) => (drawn() ? resolve(ts) : requestAnimationFrame(step));
            requestAnimationFrame(step);
          });
        let landing: { frames: number; at: number; drawnAt: Promise<number> } | null = null;
        const off = store.subscribe((next, prev) => {
          const c = next.curr;
          if (landing === null && c !== null && c !== prev.curr && !c.stats.preview && c.stats.ticksStepped === 0) {
            const frames = render.frames;
            landing = { frames, at: performance.now(), drawnAt: frameAt(() => render.frames > frames) };
          }
        });
        clock.ms = Infinity;
        const ticks = clock.ticks;
        const f0 = render.frames;
        (document.activeElement as HTMLElement).click();
        render.request();
        const read = await frameAt(() => render.frames > f0);
        const samples: [number, string][][] = [];
        await new Promise<void>((resolve) => {
          const step = () => {
            if (landing !== null && render.frames > landing.frames) {
              samples.push(
                [...document.querySelectorAll<HTMLElement>('.label:not([hidden])')]
                  .filter((el) => Number(el.dataset.key) >= start && Number(el.dataset.key) < start + span)
                  .map((el): [number, string] => [Number(el.dataset.key), el.querySelector('.l1')?.firstChild?.textContent ?? '']),
              );
            }
            if (landing === null || performance.now() - landing.at < ms) requestAnimationFrame(step);
            else resolve();
          };
          requestAnimationFrame(step);
        });
        off();
        const struck = clock.ticks - ticks;
        clock.ms = figureMs;
        render.request();
        const l = landing as unknown as { drawnAt: Promise<number> };
        return { gap: (await l.drawnAt) - read, ticks: struck, samples };
      },
      { start: KEY.track, span: KEY_SPAN, ms: FIGURE_MS + 1000, figureMs: FIGURE_MS },
    );
  // The premise (Task 12e+12f review m6; the final review's m-2, made deterministic for PR #10's CI): no figure tick from the
  // click to the window's end, the clock held, however long the runner takes to land the jump (about 1.6 s on CI, 0.23 s here;
  // a tick would name every track again and hide a missing rename). A hold not honored fails here, never passing for nothing.
  const back = await jumpBack();
  test.info().annotations.push({ type: 'timing', description: `the landing's first frame came ${Math.round(back.gap)} ms after the jump's first frame, the figure clock held` });
  expect(back.ticks, 'premise: the figure clock held from the jump to the end of the frames read, no figure tick').toBe(0);
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().curr!.tick), poll).toBe(1075);
  // The Tracks list at the landed tick: each track's name by its identity.
  await page.evaluate(() => window.__skeinStore.getState().setListPanel('tracks'));
  await framesSettled(page);
  const listed = Object.fromEntries(
    await page.locator('.list-slot[data-panel="tracks"] .list-row[data-sel^="track:"]').evaluateAll((els) => els.map((el) => [(el as HTMLElement).dataset.sel!, el.querySelector('.name')!.textContent!])),
  );
  expect(listed['track:12.0'], 'premise: (12, 0) is T011 at T+01:47').toBe('T011');
  // Each row's age figure says what it measures on its tooltip (Task 12e: `0 s` on every row went unexplained).
  const ages = await page.locator('.list-slot[data-panel="tracks"] .list-row[data-sel^="track:"] .aside').evaluateAll((els) => els.map((el) => el.getAttribute('title')));
  expect(new Set(ages)).toEqual(new Set([TRACK_AGE_TITLE]));
  const misnamed = back.samples.flatMap((labels, i) =>
    labels.flatMap(([key, text]) => {
      const { origin, seq } = trackOfKey(key);
      return listed[`track:${origin}.${seq}`] === text ? [] : [`frame ${i}: ${origin}.${seq} labelled ${text}, listed ${listed[`track:${origin}.${seq}`] ?? 'nowhere'}`];
    }),
  );
  expect(misnamed).toEqual([]);
  expect(back.samples.length, 'frames read from the landing on').toBeGreaterThan(0);
  expect(back.samples.some((labels) => labels.some(([key]) => key === renumbered)), "T011's label read on them").toBe(true);
});

test('seeking lands exactly on the requested tick and past the end clamps', async ({ page }) => {
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const ticks = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(1234);
    const a = window.__skeinStore.getState().curr?.tick;
    await s.seek(10);
    const b = window.__skeinStore.getState().curr?.tick;
    await s.seek(10_000_000);
    const c = window.__skeinStore.getState().curr?.tick;
    return [a, b, c, s.session?.durationTicks];
  });
  expect(ticks).toEqual([1234, 10, 6000, 6000]);
});

test('a seek shows the snapshot it starts from at once, then lands on the exact tick', async ({ page }) => {
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const target = 1777;
  const shown = await page.evaluate(
    async ({ to, gate }) => {
      const store = window.__skeinStore;
      const s = store.getState();
      s.pause();
      await s.seek(3000);
      // Past the frame gate after that landing, so the next seek's preview posts at once.
      await new Promise((resolve) => setTimeout(resolve, 3 * gate));
      const frames: [number, boolean][] = [];
      const off = store.subscribe((st, prev) => {
        if (st.curr && st.curr !== prev.curr) frames.push([st.curr.tick, st.curr.stats.preview]);
      });
      await s.seek(to);
      off();
      return frames;
    },
    { to: target, gate: LOOP_MS },
  );
  // The snapshot first, the exact tick last. On a loaded machine the settle can outlast
  // PROGRESS_MS, and its progress shows between them: previews only, each further on.
  const snapshot = Math.floor(target / SNAPSHOT_INTERVAL) * SNAPSHOT_INTERVAL;
  expect(shown[0]).toEqual([snapshot, true]);
  expect(shown[shown.length - 1]).toEqual([target, false]);
  const between = shown.slice(1, -1);
  expect(between.every(([, preview]) => preview)).toBe(true);
  expect(between.map(([tick]) => tick)).toEqual([...between.map(([tick]) => tick)].sort((a, b) => a - b));
  expect(between.every(([tick]) => tick > snapshot && tick < target)).toBe(true);
});

test('a seek far past the frame drawn says where it is, clear of the other chrome, until it lands', async ({ page }) => {
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const seen = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    const read = () => document.querySelector<HTMLElement>('[data-testid="settle-status"]');
    const region = () => document.querySelector<HTMLElement>('[data-testid="settle-announce"]');
    const painted = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    // The live region is on the page before the seek, and empty: words that arrive in a region already there are read
    // out; a region that mounts with its words may not be (N-1).
    const before = { role: region()?.getAttribute('role') ?? null, text: region()?.textContent ?? null };
    // The pill as it first shows, read in the commit that mounts it, from an observer set before the seek: read after two
    // frames instead, a runner drawing a frame in about a second lands this small run's seek within them (PR #10's fourth
    // CI run read no pill). A far seek shows at once: React commits it in a microtask, before any task (`atOnce`).
    type First = { during: string | null; announced: string | null; pill: { hidden: string | null; roles: number }; overlaps: number; atOnce: boolean };
    let first: First | null = null;
    let tookTask = false;
    const observer = new MutationObserver(() => {
      const status = read();
      if (first !== null || status === null) return;
      const box = status.getBoundingClientRect();
      const overlaps = Array.from(document.querySelectorAll<HTMLElement>('[data-chrome]'))
        .filter((el) => el !== status)
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top).length;
      const pill = { hidden: status.getAttribute('aria-hidden'), roles: status.querySelectorAll('[role]').length };
      first = { during: status.textContent, announced: region()?.textContent ?? null, pill, overlaps, atOnce: !tookTask };
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    // To the run's end from its start: the whole run to simulate.
    const landing = s.seek(s.session!.durationTicks);
    setTimeout(() => (tookTask = true), 0);
    await landing;
    observer.disconnect();
    await painted();
    const [after, quiet] = [read()?.textContent ?? null, region()?.textContent ?? null];
    return { before, first: first as First | null, after, quiet, end: s.session!.durationTicks, hz: s.session!.tickHz };
  });
  expect(seen.before).toEqual({ role: 'status', text: '' });
  expect(seen.first, 'premise: the status showed while the seek settled').not.toBeNull();
  const first = seen.first!;
  // The target and the tick drawn, both in mission time; the `+` of `T+` escaped, as it is no quantifier here.
  const target = formatClock(seen.end, seen.hz).replace('+', '\\+');
  expect(first.during).toMatch(new RegExp(`^Simulating to ${target} · at T\\+\\d\\d:\\d\\d$`));
  expect(first.atOnce, 'shown at once, in the commit of the seek, its target far past the frame drawn').toBe(true);
  // A screen reader hears the target (M-8), politely; the tick drawn, which changes four times a
  // second, is outside the live region, so it does not chatter. The pill it reads from is hidden from
  // assistive technology, so nothing is read twice.
  expect(first.announced).toBe(`Simulating to ${formatClock(seen.end, seen.hz)}`);
  expect(first.pill).toEqual({ hidden: 'true', roles: 0 });
  expect(first.overlaps).toBe(0);
  expect(seen.after).toBeNull();
  expect(seen.quiet).toBe('');
});

test('rapid seeks settle on the last target', async ({ page }) => {
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const tick = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await Promise.all([s.seek(500), s.seek(3000), s.seek(1500), s.seek(4200)]);
    return window.__skeinStore.getState().curr?.tick;
  });
  expect(tick).toBe(4200);
});

type Step = { seek: number } | { input: PatrolInput };

interface Run {
  digest: string;
  events: { tick: number; kind: Record<string, unknown> }[];
  /** The tick each input was scheduled for, in order. */
  scheduled: number[];
}

/**
 * Open a fresh test-ridges session, pause it, apply `steps` in order and return the state digest,
 * the store's event log and the ticks the inputs were scheduled for.
 */
async function runSteps(context: BrowserContext, steps: Step[]): Promise<Run> {
  const page = await context.newPage();
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const run = await page.evaluate(async (list) => {
    const s = window.__skeinStore.getState();
    s.pause();
    const transport = s.transport!;
    const scheduled: number[] = [];
    for (const step of list) {
      // An input the engine refuses rejects here and fails the test.
      if ('seek' in step) await s.seek(step.seek);
      else scheduled.push(await transport.send(step.input));
    }
    const digest = await transport.query('digest', 0);
    return { digest, events: window.__skeinStore.getState().events, scheduled };
  }, steps);
  await page.close();
  return run;
}

test('seek and branch equal direct simulation', async ({ context }) => {
  // A restores from a snapshot a later seek created; B runs straight from the start.
  const restored = (await runSteps(context, [{ seek: 3000 }, { seek: 1234 }])).digest;
  const direct = (await runSteps(context, [{ seek: 1234 }])).digest;
  expect(restored).toMatch(/^[0-9a-f]{64}$/);
  expect(restored).toBe(direct);

  // An input after seeking back branches the timeline: the old future and its snapshots are gone.
  const input: PatrolInput = { SetPatrolArea: { center: { e: 1800, n: 1800 }, radius: 500 } };
  const branched = await runSteps(context, [{ seek: 3000 }, { seek: 1000 }, { input }, { seek: 2000 }]);
  const straight = await runSteps(context, [{ seek: 1000 }, { input }, { seek: 2000 }]);
  expect(branched.digest).toMatch(/^[0-9a-f]{64}$/);
  expect(branched.digest).toBe(straight.digest);
  // The input changed the outcome, so equality above is not vacuous.
  expect(branched.digest).not.toBe((await runSteps(context, [{ seek: 2000 }])).digest);

  // The event log went with the old future: it reaches no further than the new timeline, the new
  // future's events are logged, the input included (a log that kept the old future past the branch
  // would drop them as already seen), and it is the log of a session that never saw the old future.
  expect(Math.max(...branched.events.map((e) => e.tick))).toBeLessThanOrEqual(2000);
  expect(branched.events.some((e) => e.tick === branched.scheduled[0] && 'OperatorInput' in e.kind)).toBe(true);
  expect(branched.events).toEqual(straight.events);
});

test('after an input, the look-ahead covers the run, and a seek that lands on it equals the same seek in another session', async ({
  context,
}) => {
  // Pinned to two cores, 5.7 s at most when quiet, 9.7 s when busy (1.9 s unpinned): 15 to 26 s on CI.
  test.setTimeout(45_000);
  const input: PatrolInput = { SetPatrolArea: { center: { e: 1800, n: 1800 }, radius: 500 } };
  // Where each session sends the input: past where the start pauses, so a seek there makes it the
  // horizon, and the input does not branch.
  const from = 10 * SNAPSHOT_INTERVAL;
  // A session paused at `from` with the input sent there; its page errors from before it loads.
  const open = async (query = '') => {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto(`/?scenario=/test-ridges.json&seed=1${query}`);
    await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
    // A notice the look-ahead's failure shows is held, so the check at the end still finds it.
    await holdNotices(page);
    const scheduled = await page.evaluate(
      async ({ from, input }) => {
        const s = window.__skeinStore.getState();
        s.pause();
        await s.seek(from);
        return s.transport!.send(input);
      },
      { from, input },
    );
    return { page, errors, scheduled };
  };
  const seekTo = async (tick: number) => {
    const s = window.__skeinStore.getState();
    await s.seek(tick);
    return { digest: await s.transport!.query('digest', 0), events: window.__skeinStore.getState().events };
  };
  // The input discards what the look-ahead had simulated; it starts again from the horizon with the
  // input, and simulates the rest of the run.
  const a = await open();
  const { memory, end } = await a.page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    const end = s.session!.durationTicks;
    // Within the test's timeout, so a look-ahead that falls short says how far it got.
    const deadline = performance.now() + 30_000;
    let m = await s.transport!.query('memory', 0);
    while (m.reach < end && performance.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      m = await s.transport!.query('memory', 0);
    }
    return { memory: m, end };
  });
  expect(a.scheduled).toBe(from + 1);
  expect(memory.reach).toBe(end);
  expect(memory.horizon).toBe(from);
  // Every SNAPSHOT_INTERVAL ticks from 0 to the end, within the budget.
  expect(memory.snapshots).toBe(end / SNAPSHOT_INTERVAL + 1);
  expect(memory.snapshotBytes).toBeLessThanOrEqual(memory.budgetBytes);
  expect(memory.wasmBytes).toBeGreaterThan(0);
  // The seek lands on the look-ahead's last snapshot but one, past the horizon. The other session
  // has no look-ahead: it simulates the same seek, with the same input, from its own snapshots.
  const target = end - SNAPSHOT_INTERVAL / 2;
  const ahead = await a.page.evaluate(seekTo, target);
  const b = await open('&lookahead=0');
  const other = await b.page.evaluate(seekTo, target);
  expect(b.scheduled).toBe(a.scheduled);
  expect(ahead.digest).toMatch(/^[0-9a-f]{64}$/);
  expect(ahead.digest).toBe(other.digest);
  expect(ahead.events).toEqual(other.events);
  expect(ahead.events.some((e) => e.tick === a.scheduled && 'OperatorInput' in e.kind)).toBe(true);
  expect(Math.max(...ahead.events.map((e) => e.tick))).toBeLessThanOrEqual(target);
  // It never failed: a failure is a notice, not an error of the run.
  expect(await a.page.evaluate(() => window.__skeinStore.getState().toast)).toBeNull();
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('the look-ahead waits while the page is hidden, and runs once it is shown', async ({ page }) => {
  // 1.5 s at most pinned, 1 s of it a fixed wait, so under 4 s on CI: 15 s.
  test.setTimeout(15_000);
  // Hidden from the start, as a page opened in a background tab.
  await page.addInitScript(() => {
    let hidden = true;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
    (window as unknown as { __show: () => void }).__show = () => {
      hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  await page.goto('/?scenario=/test-ridges.json&seed=1');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const seen = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    const memory = () => s.transport!.query('memory', 0);
    const first = await memory();
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const later = await memory();
    (window as unknown as { __show: () => void }).__show();
    const deadline = performance.now() + 10_000;
    let shown = await memory();
    while (shown.reach <= later.horizon && performance.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      shown = await memory();
    }
    return { first, later, shown };
  });
  // Hidden, it simulates nothing past the horizon; shown, it goes on past it.
  expect(seen.first.reach).toBe(seen.first.horizon);
  expect(seen.later.reach).toBe(seen.later.horizon);
  expect(seen.shown.reach).toBeGreaterThan(seen.later.horizon);
});

test('an input at the horizon after a seek keeps an input still pending for the next tick', async ({ context }) => {
  // Paused at 3,000, the horizon, with X sent for 3,001; a seek to 3,000 itself, then Y: no branch,
  // so both apply at 3,001, as they would without the seek.
  const x: PatrolInput = { SetPatrolArea: { center: { e: 1800, n: 1800 }, radius: 500 } };
  const y: PatrolInput = { SetPatrolArea: { center: { e: 2400, n: 1200 }, radius: 400 } };
  const reseeked = await runSteps(context, [{ seek: 3000 }, { input: x }, { seek: 3000 }, { input: y }, { seek: 3010 }]);
  const straight = await runSteps(context, [{ seek: 3000 }, { input: x }, { input: y }, { seek: 3010 }]);
  expect(reseeked.scheduled).toEqual([3001, 3001]);
  expect(reseeked.digest).toBe(straight.digest);
  expect(reseeked.events.filter((e) => 'OperatorInput' in e.kind).map((e) => e.tick)).toEqual([3001, 3001]);
  expect(reseeked.events).toEqual(straight.events);
});

test('an input the engine refuses after a seek back keeps the logged future', async ({ page }) => {
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const result = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3000);
    await s.seek(1000);
    const before = window.__skeinStore.getState().events;
    // The worker posts a branch's eventsReset before it answers the input, so any reset has
    // reached the store by the time the refusal does.
    const refused = await s
      .transport!.send({ AddWatchArea: { name: 'line', priority: 2, polygon: [] } })
      .then(() => 'applied', (e: Error) => e.message);
    const after = window.__skeinStore.getState().events;
    return {
      refused,
      unchanged: after === before,
      latestBefore: Math.max(...before.map((e) => e.tick)),
      latestAfter: Math.max(...after.map((e) => e.tick)),
    };
  });
  expect(result.refused).toContain('AddWatchArea.polygon');
  // The old future was logged past the seek target, and the refusal left the log as it was.
  expect(result.latestBefore).toBeGreaterThan(1000);
  expect(result.latestAfter).toBe(result.latestBefore);
  expect(result.unchanged).toBe(true);
});

test('playback continues after reaching the end and seeking back', async ({ page }) => {
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.setRate(160);
    s.play();
    await s.seek(s.session!.durationTicks);
    // Stay at the end long enough for the worker's loop to run there.
    await new Promise((resolve) => setTimeout(resolve, 500));
    await s.seek(100);
  });
  // No Play press in between: the simulation must move on by itself.
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) > 100, undefined, {
    timeout: 5_000,
  });
  expect(await page.evaluate(() => window.__skeinStore.getState().playing)).toBe(true);
});

/**
 * The Alerts panel's closed rows (cleared or ended), in one read (M1.5c Task 7 review D1, m-1, m-2): the chip carries the word
 * alone, its end time on its tooltip and in its words for a screen reader, as ruling 5 puts the DTG on a row's time, so the
 * message, the cause and its duration, shows whole beside it, a reopen count's chip included; its Acknowledge says why it acts
 * on nothing, and looks it, while a live one looks live. How many closed rows, and the problems found.
 */
async function closedRows(page: Page): Promise<{ rows: number; problems: string[] }> {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll<HTMLElement>('[data-testid="alert-row"][data-state="cleared"], [data-testid="alert-row"][data-state="ended"]')];
    const problems = rows.flatMap((r) => {
      const state = r.dataset.state!;
      const word = state.toUpperCase();
      const chip = r.querySelector<HTMLElement>('.line2 .chip.closed');
      const message = r.querySelector<HTMLElement>('.line2 .message')!;
      const ack = r.querySelector<HTMLElement>('[data-role="ack"]')!;
      const out: string[] = [];
      if (!chip || chip.childNodes[0].textContent !== word) out.push(`${r.dataset.key}: the chip shows "${chip?.childNodes[0].textContent}"`);
      if (!chip || !new RegExp(`^${word} T\\+\\d\\d:\\d\\d$`).test(chip.textContent ?? '') || chip.title !== chip.textContent) out.push(`${r.dataset.key}: the chip says "${chip?.textContent}", its tooltip "${chip?.title}"`);
      if (message.scrollWidth > message.clientWidth) out.push(`${r.dataset.key}: the message "${message.textContent}" cut by ${message.scrollWidth - message.clientWidth} px`);
      if (ack.title !== `${word[0]}${state.slice(1)}: nothing to acknowledge`) out.push(`${r.dataset.key}: Acknowledge titled "${ack.title}"`);
      if (getComputedStyle(ack).opacity !== '0.5') out.push(`${r.dataset.key}: Acknowledge at opacity ${getComputedStyle(ack).opacity}`);
      return out;
    });
    const live = [...document.querySelectorAll<HTMLElement>('[data-testid="alert-row"][data-state="active"]:not([data-level="info"]) [data-role="ack"]')].filter((b) => getComputedStyle(b).opacity !== '1');
    return { rows: rows.length, problems: [...problems, ...live.map((b) => `${b.closest<HTMLElement>('[data-key]')!.dataset.key}: a live Acknowledge dimmed`)] };
  });
}

/**
 * A lost row's facts on line 2 (C7; Task 7 review m-5; Task 8 review m-3): each fact's words, those cut or past the line,
 * the line's tooltip and its words for a screen reader.
 */
function lostFacts(row: Locator): Promise<{ words: (string | null)[]; cut: (string | null)[]; title: string; spoken: string | null }> {
  return row.evaluate((r) => {
    const line = r.querySelector('.line2')!.getBoundingClientRect();
    const parts = [...r.querySelectorAll<HTMLElement>('.lost-facts > [aria-hidden="true"]')];
    const holder = r.querySelector<HTMLElement>('.lost-facts')!;
    return {
      words: parts.map((x) => x.textContent),
      cut: parts.filter((x) => x.scrollWidth > x.clientWidth || x.getBoundingClientRect().right > line.right + 0.5).map((x) => x.textContent),
      title: holder.title,
      spoken: holder.querySelector('.visually-hidden')!.textContent,
    };
  });
}

test('alerts: a seek to a lost track shows its entry and the bell, and no toast; acknowledging dims it, keeps the focus and lowers the count; a seek before it hides it and after it shows it acknowledged; a branch before it clears the acknowledgment; playing across a loss raises one red toast and puts its square on the map at the last measured position; under View as the queue and the toast stay, naming the track by identity, the map draws no lost mark, and Go to returns to the operator picture with the focus on the entry; acknowledging takes the square away (design §4.9; notes §3.2; Review Focus 1; ruling 4; the Lenses constraint)', async ({ page }) => {
  // About 8.5 s here at its slowest of three (8.3–8.5 s, one worker; Task 7's fix round added the pulses as the run plays
  // at 4×, the seeks with the panel open, the focus, Info and closed-row checks and every entry acknowledged): the test
  // world's load, fifteen seeks, an input and a resize in a paused scene; 8.5 s × 5.5 × 1.6 = 75 s. Task 8 extends it with
  // the red toast played into at 4×, the map's square, the stacked notices and the View-as pass: 12.7–12.9 s in three runs
  // on a loaded machine, 15.9 s once on a cold build; 16 s × 5.5 × 1.6 = 141 s. M1.5d Task 2's figures at 1 Hz lengthen its
  // wait for a sample (`FIGURE_MS + 100`) and its alerts' readings: 18.2, 18.2 and 18.5 s in three runs, one worker, about
  // 40 % CPU; 18.5 s × 5.5 × 1.6 = 163 s. M1.5d Task 7 reads the bell's level icon: 19.1, 19.2 and 19.2 s in three runs
  // beside a second browser, 18.5–19.5 s alone (the QoS fix on; the test waits more than it computes), so the slowest of
  // the six: 19.5 s × 5.5 × 1.6 = 172 s. Its review's fix round reads the level's fill and ink and the bell at 1500 px: 19.3,
  // 19.2 and 19.6 s in three runs beside another task's readability sweep: 19.6 s × 5.5 × 1.6 = 173 s. M1.5d Task 9 reads
  // the bell's pulse too: 19.7, 19.6 and 19.6 s in three runs on a loaded machine (58–100 % CPU): 19.7 s × 5.5 × 1.6 = 173 s.
  test.setTimeout(onCi(ciTimeout(19_700)));
  const poll = { timeout: 20_000 };
  // 1600 px: a selected drone's card docks at the right and leaves the Alerts panel in the slot (Task 8's View-as pass).
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0&epoch=2026-09-30T13:59:50Z');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  // The app plays at session start and a seek does not pause: paused, the seeks below settle and stay still.
  await page.evaluate(() => window.__skeinStore.getState().pause());
  /**
   * A seek, paused, to `tick`, waited for until it lands and two frames on: the panel and the badge read a landing at once
   * (D3), so React has drawn what it brought. The canvas is waited for (`framesSettled`) only where a step reads it.
   */
  const seekLanded = async (tick: number) => {
    await page.evaluate((t) => window.__skeinStore.getState().seek(t), tick);
    await page.waitForFunction((t) => window.__skeinStore.getState().landed === t, tick, poll);
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  };
  /**
   * Every pulse that starts (the bell's and each row's, with its computed animation, and how long its class stays) and every
   * polite announcement (the toast's live region), recorded as the page changes: a MutationObserver, no timer, so nothing
   * between two reads is missed.
   */
  await page.evaluate(() => {
    type Recorded = { pulses: string[]; on: Record<string, number>; lifetimes: Record<string, number>; notes: string[]; alarms: string[] };
    const w = window as unknown as { __alertsSeen: Recorded };
    const s: Recorded = { pulses: [], on: {}, lifetimes: {}, notes: [], alarms: [] };
    w.__alertsSeen = s;
    const note = () => {
      const now = performance.now();
      const live = new Map<string, Element>();
      const bell = document.querySelector('[data-testid="bell"] .onset');
      if (bell) live.set('bell', bell);
      for (const r of document.querySelectorAll<HTMLElement>('.alert-row.onset')) live.set(r.dataset.key!, r);
      for (const [id, el] of live) {
        if (id in s.on) continue;
        s.on[id] = now;
        s.pulses.push(`${id}:${getComputedStyle(el).animationName}:${getComputedStyle(el).animationDuration}`);
      }
      for (const id of Object.keys(s.on)) {
        if (live.has(id)) continue;
        s.lifetimes[id] = Math.round(now - s.on[id]);
        delete s.on[id];
      }
      const words = document.querySelector('[data-testid="toast-announce"]')?.textContent ?? '';
      if (words && s.notes[s.notes.length - 1] !== words) s.notes.push(words);
      // The alert level's own region, assertive (M1.5c Task 8): what the red toast says.
      const alarm = document.querySelector('[data-testid="alert-toast-announce"]')?.textContent ?? '';
      if (alarm && s.alarms[s.alarms.length - 1] !== alarm) s.alarms.push(alarm);
    };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });
  });
  type Seen = { pulses: string[]; lifetimes: Record<string, number>; notes: string[]; alarms: string[] };
  const seen = () => page.evaluate(() => (window as unknown as { __alertsSeen: Seen }).__alertsSeen);
  const forget = () =>
    page.evaluate(() => {
      const s = (window as unknown as { __alertsSeen: Seen }).__alertsSeen;
      s.pulses.length = 0;
      s.notes.length = 0;
      s.alarms.length = 0;
      for (const k of Object.keys(s.lifetimes)) delete s.lifetimes[k];
    });
  await seekLanded(6000);
  const lost = await page.evaluate(() => {
    for (const e of window.__skeinStore.getState().events) {
      type Drop = { number: number; track: { origin: number; seq: number }; last_measured: { e: number; n: number; tick: number }; neighbor: unknown };
      const k = e.kind as { TrackDropped?: Drop };
      const d = k.TrackDropped;
      if (d && d.neighbor === null) return { tick: e.tick, number: d.number, track: d.track, e: d.last_measured.e, n: d.last_measured.n, measured: d.last_measured.tick };
    }
    return null;
  });
  expect(lost, 'the test world loses a track with no neighbor by T+10:00').not.toBeNull();
  const name = `T${String(lost!.number).padStart(3, '0')}`;
  const key = `lost:${lost!.number}:${lost!.tick}`;
  const row = page.locator(`[data-testid="alert-row"][data-key="${key}"]`);
  const panel = page.getByTestId('alerts-panel');
  await seekLanded(lost!.tick);
  // Nor does a seek pulse the bell or announce anything, though the seeks raised its count from none: a rise a landing
  // brings is no news (Review Focus 1), as the custody figure never pulses across one (C7).
  await expect(page.getByTestId('bell')).toHaveClass(/\balert\b/, poll);
  expect(await seen()).toMatchObject({ pulses: [], notes: [], alarms: [] });
  // The bell shows its level by shape as well as hue (TR5; M1.5d Task 7): the lost track's square beside it, filled, in the
  // alert token, as the rows' icons are.
  const bellLevel = page.getByTestId('bell').getByTestId('bell-level');
  await expect(bellLevel).toHaveAttribute('data-level', 'alert');
  expect(
    await bellLevel.evaluate((l) => {
      const hex = getComputedStyle(document.documentElement).getPropertyValue('--alert').trim();
      const svg = l.querySelector('svg')!;
      const drawn = svg.querySelector('rect, path, circle')!;
      return { shape: drawn.tagName, fill: drawn.getAttribute('fill'), inked: getComputedStyle(svg).color === `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})` };
    }),
  ).toEqual({ shape: 'rect', fill: 'currentColor', inked: true });
  // The Tracks list, open at the start, holds the loss in Needs attention. Acknowledged (by its `ackKey`, the call the
  // panel's control makes), its row leaves at once, before the list's next read at 1 Hz (Task 6's carry: the list's
  // `acks.size` resample key). Then the acknowledgment is taken back, as a branch before it would, for the panel's turn.
  const lostRow = page.getByTestId('list-slot').locator(`.list-row[data-key="${key}"]`);
  await expect(lostRow).toBeVisible(poll);
  const atOnce = await page.evaluate(async (k) => {
    const shown = () => document.querySelector(`[data-testid="list-slot"] .list-row[data-key="${k}"]`) !== null;
    const before = shown();
    window.__skeinStore.getState().ackAlert(`${k}@${k.slice(k.lastIndexOf(':') + 1)}`);
    // React renders a store change in a microtask: a task on, the list has read again, or it waits for its interval.
    await new Promise((resolve) => setTimeout(resolve, 0));
    return { before, after: shown() };
  }, key);
  expect(atOnce, "an acknowledged loss leaves the Tracks list's Needs attention at once").toEqual({ before: true, after: false });
  await page.evaluate(() => window.__skeinStore.setState({ acks: new Map() }));
  await expect(lostRow).toBeVisible(poll);
  await page.keyboard.press('n');
  await expect(row).toHaveAttribute('data-state', 'active', poll);
  // The bell opens the panel and never collapses it (P38): pressed with the panel open, it stays.
  await page.getByTestId('bell').click();
  expect(await page.evaluate(() => window.__skeinStore.getState().listPanel)).toBe('alerts');
  // With the panel open, a seek that lands brings its rows in without a pulse, as it raises the bell without one (Task 7
  // review I-1).
  await seekLanded(1000);
  await expect(panel.locator('[data-testid="alert-row"]').first()).toBeVisible(poll);
  await forget();
  await seekLanded(3000);
  expect(await panel.locator('[data-testid="alert-row"]').count()).toBeGreaterThan(5);
  expect(await seen(), 'a landing pulses no row and announces nothing').toMatchObject({ pulses: [], notes: [], alarms: [] });
  // Playing across an entry's onset (C8; Task 7 review I-2, m-6, m-9): `custody:6:1361` opens after its on-delay as the run
  // plays at 4×. The bell pulses once and the new row once, the rows' keyframes for `PULSE_MS` (600 ms), and the row's pulse
  // runs its whole length; a screen reader hears the entry, politely, in the toast's live region, while no notice shows.
  await seekLanded(1420);
  await forget();
  await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    s.setRate(40);
    s.play();
  });
  await expect.poll(async () => { const l = (await seen()).lifetimes; return 'custody:6:1361' in l && 'bell' in l; }, { timeout: 60_000 }).toBe(true);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const played = await seen();
  expect(played.pulses).toContain('bell:onset:0.6s');
  expect(played.pulses).toContain('custody:6:1361:onset:0.6s');
  expect(played.lifetimes['custody:6:1361'], "the row's pulse is not cut short by the panel's next read").toBeGreaterThanOrEqual(550);
  // The bell's too: its `PULSE_MS` runs from the commit that puts its class on the page (`usePulse`; M1.5c 96c9d80's carry).
  expect(played.lifetimes.bell, "the bell's pulse is not cut short by a frame before its commit").toBeGreaterThanOrEqual(550);
  expect(played.notes.some((n) => /^Needs attention: T006, unheld for \d+:\d\d$/.test(n)), JSON.stringify(played.notes)).toBe(true);
  expect(await page.getByTestId('toast').count()).toBe(0);
  console.log(`alerts: as the run played, pulses ${played.pulses.join(', ')}; the row's class held ${played.lifetimes['custody:6:1361']} ms; heard ${JSON.stringify(played.notes)}`);
  // An entry's time pauses a playing run and seeks there (design §4.9; Task 7 review m-7).
  await page.evaluate(() => window.__skeinStore.getState().play());
  await row.locator('[data-role="time"]').click();
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().landed), poll).toBe(lost!.tick);
  expect(await page.evaluate(() => window.__skeinStore.getState().playing)).toBe(false);
  await framesSettled(page);
  await expect(row).toContainText(name);
  await expect(row).toContainText(/^.*lost: no measurement for 30 s · last measured /);
  // Its facts on line 2, within the row (C7; Task 7 review m-5): where and when it was last measured and its last
  // custodian, none cut; the whole message on the line's tooltip and in its words for a screen reader, which hears it once.
  // The test world has no place on the earth, so its position is the tile's own metres; MGRS and latitude and longitude are
  // checked on Cut Off's real loss in the toast's test below. The slot is 272 px at 1600 and at 1366: both are read.
  for (const width of [1600, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    const facts = await lostFacts(row);
    expect(facts.words[1], `${width}`).toBe(`· ${formatClock(lost!.measured, 10)}`);
    expect([facts.words.length >= 2, /^E \d+ m N \d+ m$/.test(facts.words[0] ?? ''), facts.words.slice(2).every((w) => /^· D\d+$/.test(w ?? ''))], `${width}`).toEqual([true, true, true]);
    expect(facts.cut, `no fact cut at ${width}`).toEqual([]);
    expect([facts.title === facts.spoken, /^lost: no measurement for 30 s · last measured .+ at T\+\d\d:\d\d( · last held by D\d+)?$/.test(facts.title)]).toEqual([true, true]);
    console.log(`alerts: the loss's line 2 at ${width} shows ${JSON.stringify(facts.words)}`);
  }
  await page.setViewportSize({ width: 1600, height: 900 });
  await expect(page.getByTestId('bell')).toHaveClass(/\balert\b/, poll);
  // A seek never toasts (notes §3.2).
  expect(await page.getByTestId('alert-toast').count()).toBe(0);
  // Playing across the loss: one red toast, said assertively, and the square on the map, labeled, at the last measured
  // position (ruling 4; M1.5c Task 8). Each toast raised is recorded as the store raises it, so none between reads is missed.
  const onMap = () =>
    page.evaluate(
      ([n, lostKind]) => {
        const m = window.__skeinMarks;
        return Array.from({ length: m.count }, (_, i) => i).some((i) => m.kind[i] === lostKind && m.a[i] === n);
      },
      [lost!.number, MARK.lost] as const,
    );
  const lostLabel = page.locator(`.label:not([hidden])[data-key="${KEY.lost + lost!.number}"]`);
  await page.evaluate(() => {
    const w = window as unknown as { __toastsRaised: string[][] };
    w.__toastsRaised = [];
    // Against the toast last seen, not the listener's `prev`: a set made inside another set's listeners (the watcher's raise,
    // inside the frame's) reaches the outer set's later listeners with the new state and the outer one's old state.
    let last: ReturnType<typeof window.__skeinStore.getState>['alertToast'] = null;
    window.__skeinStore.subscribe((s) => {
      const t = s.alertToast;
      if (t === last) return;
      if (t !== null && (last === null || t.seq !== last.seq)) w.__toastsRaised.push(t.entries.map((x) => x.key));
      last = t;
    });
  });
  const raised = () => page.evaluate(() => (window as unknown as { __toastsRaised: string[][] }).__toastsRaised);
  /** The control with the focus: its row's key and its role (`data-role`), else its tag. */
  const focusedIn = () =>
    page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      return `${a?.closest<HTMLElement>('[data-key]')?.dataset.key ?? a?.tagName}|${a?.dataset.role ?? ''}`;
    });
  // The assertive region is on the page before any toast, empty, so the first is announced (N-1).
  await expect(page.getByTestId('alert-toast-announce')).toHaveAttribute('role', 'alert');
  await expect(page.getByTestId('alert-toast-announce')).toHaveText('');
  await seekLanded(lost!.tick - 30);
  await framesSettled(page);
  expect(await onMap(), 'no square before the drop').toBe(false);
  await forget();
  await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    s.setRate(40);
    s.play();
  });
  await expect.poll(raised, poll).toEqual([[key]]);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  expect(await raised(), 'one toast for one loss').toEqual([[key]]);
  // Said once, assertively, in the station's name (a loss is the alert level; Task 7 review concern 3), and never politely.
  await expect.poll(async () => (await seen()).alarms, poll).toEqual([`Track lost: ${name}`]);
  expect((await seen()).notes.filter((n) => /lost/i.test(n)), 'a loss is not said politely').toEqual([]);
  await expect.poll(onMap, poll).toBe(true);
  await expect(lostLabel).toHaveText(`${name}LOST · LAST MEASURED ${formatClock(lost!.measured, 10)}`, poll);
  // Raised again and held up past its 8 s from here, so each check below reads it on a machine of any pace.
  const raise = () =>
    page.evaluate((l) => {
      window.__skeinStore.getState().showAlertToast({ entries: [{ ackKey: `lost:${l.number}:${l.tick}@${l.tick}`, key: `lost:${l.number}:${l.tick}`, number: l.number, track: l.track, e: l.e, n: l.n }], onset: l.tick });
    }, lost!);
  // The crossing's toast closed first, so the neutral notice below comes before any red toast.
  await page.evaluate(() => window.__skeinStore.getState().showAlertToast(null));
  await expect(page.getByTestId('alert-toast')).toHaveCount(0, poll);
  const releaseToast = await holdAlertToast(page);
  // Above a neutral notice already showing, which steps below it, both clear of every other piece of the furniture
  // (`keepClear`: the red one never steps below the neutral one).
  const releaseNotices = await holdNotices(page);
  await page.evaluate(() => window.__skeinStore.getState().showToast('A notice'));
  await expect(page.getByTestId('toast')).toBeVisible(poll);
  await raise();
  await expect(page.getByTestId('alert-toast')).toContainText(`Track lost: ${name}`, poll);
  await expect.poll(() => furnitureProblems(page), poll).toEqual([]);
  const stacked = async () => {
    const [red, plain] = [(await page.getByTestId('alert-toast').boundingBox())!, (await page.getByTestId('toast').boundingBox())!];
    return plain.y >= red.y + red.height;
  };
  await expect.poll(stacked, { ...poll, message: 'the neutral notice below the red toast' }).toBe(true);
  await releaseNotices();
  /**
   * Every text, `aria-label` and `title` holding a station number (`T001`) in the Alerts panel, the bell, the red toast,
   * both live regions and the map's shown labels: what View as must never show (the Lenses constraint; Task 7 review m-8).
   */
  const stationNumbers = () =>
    page.evaluate(() => {
      const scopes = ['[data-testid="alerts-panel"]', '[data-testid="bell"]', '[data-testid="alert-toast"]', '[data-testid="alert-toast-announce"]', '[data-testid="toast-announce"]', '.label:not([hidden])'];
      const found: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>(scopes.join(', '))) {
        for (const node of [el, ...el.querySelectorAll<HTMLElement>('*')]) {
          for (const [where, words] of [['text', node === el ? node.textContent : ''], ['aria-label', node.getAttribute('aria-label')], ['title', node.getAttribute('title')]] as const) {
            if (words && /\bT\d{3}\b/.test(words)) found.push(`${where}: ${words}`);
          }
        }
      }
      return found;
    });
  // The positive control: the operator picture names the loss by its number in the panel, the toast and on the map.
  expect((await stationNumbers()).length, 'station numbers in the operator picture').toBeGreaterThan(3);
  // View as (the Lenses constraint): the queue, the bell and the toast stay, naming the loss by identity; no station number
  // shows in any word, name or tooltip; the map draws no lost mark and no lost label.
  await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    s.select({ kind: 'drone', id: 1 });
    s.setLens('view');
  });
  await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'view', poll);
  await expect(row).toHaveAttribute('data-state', 'active', poll);
  await expect(page.getByTestId('bell')).toHaveClass(/\balert\b/, poll);
  await expect(page.getByTestId('alert-toast')).toContainText(/Track lost: (GS|D\d+)·#\d+/, poll);
  // The switch empties the assertive region, silently: it says the toast up already neither again nor by number (Task 8
  // review m-2). A toast raised under View as is said by identity.
  await expect(page.getByTestId('alert-toast-announce')).toHaveText('', poll);
  await forget();
  await raise();
  await expect(page.getByTestId('alert-toast-announce')).toHaveText(/^Track lost: (GS|D\d+)·#\d+$/, poll);
  expect((await seen()).alarms.filter((w) => /\bT\d{3}\b/.test(w)), 'nothing said by number under View as').toEqual([]);
  await expect.poll(onMap, poll).toBe(false);
  await expect(lostLabel).toHaveCount(0, poll);
  await expect.poll(stationNumbers, poll).toEqual([]);
  // The toast's Go to from the keyboard: back to the operator picture, the toast closed, the focus on the entry's time.
  await releaseToast();
  await page.getByTestId('alert-toast').getByRole('button', { name: 'Go to' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().lens), poll).toBe('picture');
  await expect(page.getByTestId('alert-toast')).toHaveCount(0, poll);
  await expect.poll(focusedIn, poll).toBe(`${key}|time`);
  await expect.poll(onMap, poll).toBe(true);
  // Back where the checks below begin, paused at the drop, the Alerts panel's own: the toast raised and held again, so
  // the row's Acknowledge is what closes it (D7; the store test pins the same rule without the timer).
  await page.evaluate(() => window.__skeinStore.getState().select(null));
  await seekLanded(lost!.tick);
  await framesSettled(page);
  const releaseAgain = await holdAlertToast(page);
  await raise();
  await expect(page.getByTestId('alert-toast')).toBeVisible(poll);
  expect(await raised(), 'raised by hand three times since, never by a seek').toEqual([[key], [key], [key], [key]]);
  /**
   * The badge beside the panel's own reading, in one read: the panel's count, the bell's level, count and spoken name, the
   * rail's mark, count and name, and the worst level among the panel's rows that are active (holding and unacknowledged).
   */
  const badge = () =>
    page.evaluate(() => {
      const bell = document.querySelector<HTMLElement>('[data-testid="bell"]')!;
      const rail = document.querySelector<HTMLElement>('.tool-rail button[data-panel="alerts"]')!;
      const counted = [...document.querySelectorAll<HTMLElement>('[data-testid="alert-row"][data-state="active"]')].map((r) => r.dataset.level);
      return {
        panel: Number(document.querySelector('[data-testid="alerts-count"]')!.textContent),
        bell: [...bell.classList].find((c) => c !== 'bell'),
        bellCount: Number(bell.querySelector('.count')?.textContent ?? 0),
        bellName: bell.getAttribute('aria-label'),
        // The level's shape beside the bell (TR5; M1.5d Task 7): its level, what its icon draws, filled or hollow (hollow is
        // an acknowledged entry's form, ruling 6), and the token its ink is (Task 7 review m-3).
        bellLevel: bell.querySelector<HTMLElement>('[data-testid="bell-level"]')?.dataset.level ?? null,
        bellShape: bell.querySelector('[data-testid="bell-level"] svg')?.firstElementChild?.tagName ?? null,
        bellFill: bell.querySelector('[data-testid="bell-level"] svg')?.firstElementChild?.getAttribute('fill') ?? null,
        bellInk: (() => {
          const svg = bell.querySelector('[data-testid="bell-level"] svg');
          if (!svg) return null;
          const ink = getComputedStyle(svg).color;
          const token = (name: string) => {
            const hex = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
            return `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
          };
          return ['--alert', '--attention', '--muted', '--text'].find((name) => token(name) === ink) ?? ink;
        })(),
        rail: Number(rail.querySelector('[data-testid="rail-alerts"] .mono')?.textContent ?? 0),
        railMark: rail.querySelector('[data-testid="rail-alerts"] svg')?.classList[2] ?? null,
        railName: rail.getAttribute('aria-label'),
        worst: counted.includes('alert') ? 'alert' : counted.includes('attention') ? 'attention' : 'none',
      };
    });
  // The count is named for what it counts, the unacknowledged entries, apart from the Active section's rows (Task 7 review
  // m-11); the bell's name says the worst level (m-7).
  const before = await badge();
  expect(before).toMatchObject({
    bell: 'alert',
    bellLevel: 'alert',
    bellShape: 'rect',
    bellFill: 'currentColor',
    bellInk: '--alert',
    worst: 'alert',
    railMark: 'alert',
    bellCount: before.panel,
    bellName: `Alerts: ${before.panel} unacknowledged, the worst a lost track`,
    rail: before.panel,
    railName: `Alerts: ${before.panel} unacknowledged`,
  });
  // The head says what it counts (Q13): `4 unacknowledged`, the bell's count with its word in sight, never a bare figure,
  // which would read as the Active section's count below it.
  const headCount = panel.getByTestId('alerts-head-count');
  await expect(headCount).toHaveText(`${before.panel} unacknowledged`);
  expect(await headCount.locator('.visually-hidden').count(), 'the word in sight').toBe(0);
  expect((await headCount.boundingBox())!.width, 'the word in sight').toBeGreaterThan(60);
  // And a screen reader hears the same words after the panel's heading (Task 12c review M3).
  expect(await panel.locator('.list-head').ariaSnapshot(), 'what a screen reader hears from the head').toBe(`- heading "Alerts" [level=2]\n- text: ${before.panel} unacknowledged`);
  /**
   * Each row's icon (ruling 6): its level by shape and token together (a square in `--alert`, a triangle in `--attention`, a
   * ring in `--muted`), filled until acknowledged; the words of an active row in the text ink, of an acknowledged one muted
   * (D2); the level spoken with the row's state, where it is not active (Task 7 review m-1). The problems found.
   */
  const icons = () =>
    page.evaluate(() => {
      const token = (name: string) => {
        const hex = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        return `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
      };
      const ink: Record<string, string> = { alert: token('--alert'), attention: token('--attention'), info: token('--muted') };
      const shape: Record<string, string> = { alert: 'rect', attention: 'path', info: 'circle' };
      const word: Record<string, string> = { alert: 'Alert', attention: 'Needs attention', info: 'Info' };
      return [...document.querySelectorAll<HTMLElement>('[data-testid="alert-row"]')].flatMap((r) => {
        const [level, state] = [r.dataset.level!, r.dataset.state!];
        const svg = r.querySelector<SVGElement>('svg.severity')!;
        const drawn = svg.querySelector('rect, path, circle')!;
        const hollow = state === 'acknowledged' || level === 'info';
        const nameInk = getComputedStyle(r.querySelector('.alert-name')!).color;
        const spoken = r.querySelector('.severity-slot .visually-hidden')!.textContent;
        const problems: string[] = [];
        if (drawn.tagName !== shape[level]) problems.push(`${r.dataset.key}: a ${drawn.tagName} for ${level}`);
        if (getComputedStyle(svg).color !== ink[level]) problems.push(`${r.dataset.key}: ${getComputedStyle(svg).color} for ${level}`);
        if ((drawn.getAttribute('fill') === 'none') !== hollow) problems.push(`${r.dataset.key}: fill ${drawn.getAttribute('fill')} while ${state}`);
        if (nameInk !== token(state === 'active' ? '--text' : '--muted')) problems.push(`${r.dataset.key}: its name in ${nameInk} while ${state}`);
        if (spoken !== (state === 'active' ? word[level] : `${word[level]}, ${state}`)) problems.push(`${r.dataset.key}: spoken "${spoken}" while ${state}`);
        return problems;
      });
    });
  expect(await icons()).toEqual([]);
  // Acknowledged from the keyboard's focus: the count falls at once, a task on, in the panel, the bell and the rail alike,
  // never at their next read, up to a second on (`FIGURE_HZ`; D3; the badge's one reading, Task 7 review m-12).
  await expect(row.getByRole('button', { name: `Acknowledge ${name}` })).toHaveAttribute('aria-disabled', 'false');
  const atAck = await page.evaluate(async (k) => {
    const ack = document.querySelector<HTMLButtonElement>(`[data-testid="alert-row"][data-key="${k}"] [data-role="ack"]`)!;
    ack.focus();
    ack.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const n = (sel: string) => Number(document.querySelector(sel)?.textContent ?? 0);
    return { panel: n('[data-testid="alerts-count"]'), bell: n('[data-testid="bell"] .count'), rail: n('[data-testid="rail-alerts"] .mono') };
  }, key);
  expect(atAck, 'the count falls at once everywhere it shows').toEqual({ panel: before.panel - 1, bell: before.panel - 1, rail: before.panel - 1 });
  await expect(row).toHaveAttribute('data-state', 'acknowledged', poll);
  // The row's Acknowledge closed the red toast held up since, and took the square off the map (D7; ruling 4).
  await expect(page.getByTestId('alert-toast')).toHaveCount(0, poll);
  await expect.poll(onMap, poll).toBe(false);
  await expect(lostLabel).toHaveCount(0, poll);
  await releaseAgain();
  // The row moved from Active to Earlier and was mounted again there: its Acknowledge, now aria-disabled, keeps the focus
  // (design §10.1: focus never lands on the page).
  await expect.poll(focusedIn, poll).toBe(`${key}|ack`);
  await expect(row.getByRole('button', { name: `Acknowledge ${name}` })).toHaveAttribute('aria-disabled', 'true');
  await expect(row.locator('[data-role="ack"]')).toHaveAttribute('title', 'Acknowledged');
  expect(await row.evaluate((r) => r.closest('[role="group"]')!.getAttribute('aria-labelledby'))).toBe('alerts-earlier');
  // Dimmed, never deleted: its icon hollow, its words muted; the badge counts it no more, and the bell's level, ink and
  // spoken name, is the worst still unacknowledged, no longer the loss's (ruling 6).
  await expect(row.locator('.line2')).toHaveClass(/\bmuted\b/);
  expect(await icons()).toEqual([]);
  const after = await badge();
  expect(after.worst, 'no other loss is active at the drop').toBe('attention');
  expect(after).toMatchObject({
    panel: before.panel - 1,
    bell: 'attention',
    bellLevel: 'attention',
    bellShape: 'path',
    bellFill: 'currentColor',
    bellInk: '--attention',
    bellCount: before.panel - 1,
    bellName: `Alerts: ${before.panel - 1} unacknowledged, the worst needing attention`,
    rail: before.panel - 1,
    railName: `Alerts: ${before.panel - 1} unacknowledged`,
  });
  // An acknowledged Attention entry stays in Active while its condition holds, hollow, its name muted (D2; Task 7 review m-7).
  const attention = panel.locator('[data-testid="alert-row"][data-state="active"][data-level="attention"]').first();
  const attentionKey = (await attention.getAttribute('data-key'))!;
  await attention.locator('[data-role="ack"]').click();
  const held = panel.locator(`[data-testid="alert-row"][data-key="${attentionKey}"]`);
  await expect(held).toHaveAttribute('data-state', 'acknowledged', poll);
  expect(await held.evaluate((r) => r.closest('[role="group"]')!.getAttribute('aria-labelledby'))).toBe('alerts-active');
  expect(await icons()).toEqual([]);
  await seekLanded(lost!.tick - 50);
  await expect(row).toHaveCount(0, poll);
  await seekLanded(lost!.tick + 50);
  await expect(row).toHaveAttribute('data-state', 'acknowledged', poll);
  const closed = () => closedRows(page);
  const wide = await closed();
  expect(wide.rows, 'closed rows at the drop plus 5 s').toBeGreaterThanOrEqual(2);
  expect(wide.problems).toEqual([]);
  // Go to frames the loss's last measured position: read as the click asks the camera (`flyTo`), before a frame takes it.
  const asked = await page.evaluate((k) => {
    document.querySelector<HTMLButtonElement>(`[data-testid="alert-row"][data-key="${k}"] [data-role="go"]`)!.click();
    return window.__skeinFlight.asked;
  }, key);
  expect(asked).toEqual({ kind: 'point', e: lost!.e, n: lost!.n });
  await page.waitForFunction(() => window.__skeinFlight.asked === null && window.__skeinFlight.goal === null, undefined, poll);
  // A lost mark clicked or a drop jumped to asks for its entry (C7, C16; Tasks 8 and 10): the panel brings it into view, its
  // time takes the focus, and the request is cleared.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.evaluate((k) => window.__skeinStore.getState().focusAlert(k), key);
  await expect.poll(focusedIn, poll).toBe(`${key}|time`);
  expect(await page.evaluate(() => window.__skeinStore.getState().alertFocus)).toBeNull();
  // A row gone from under the focus hands it to the panel's heading; a press on the map ends the memory, so a row that moves
  // next leaves the focus where the press put it (design §10.1; D5; Task 7 review m-7). T004's staleness, from 4,712, is an
  // entry from 4,812 (its on-delay) until a merge ends T004 at 4,838, and under Active for 60 s from there.
  await seekLanded(4900);
  await panel.locator('[data-key="stale:4:4712"] [data-role="time"]').focus();
  await seekLanded(4700);
  await expect.poll(focusedIn, poll).toBe('H2|');
  await seekLanded(4900);
  await panel.locator('[data-key="stale:4:4712"] [data-role="ack"]').focus();
  await page.mouse.click(1100, 500);
  await seekLanded(5500);
  // Nothing to wait for but a sample (`FIGURE_MS`): the row moved at the landing, and the next reading leaves the focus too.
  // Waited on the page's own clock, so the panel's sampler, due sooner, has read before the wait ends however busy the page
  // is (a wait in the test's process can end before a late page timer fires).
  await page.evaluate((ms) => new Promise((resolve) => setTimeout(resolve, ms)), FIGURE_MS + 100);
  expect(await focusedIn()).toBe('BODY|');
  // An Info entry (the run complete) has nothing to acknowledge, and says so; its Go to, with nowhere to go, looks disabled
  // (Task 7 review m-12, m-2).
  await seekLanded(6000);
  const info = panel.locator('[data-testid="alert-row"][data-level="info"]').first();
  await expect(info.locator('[data-role="ack"]')).toHaveAttribute('aria-disabled', 'true', poll);
  await expect(info.locator('[data-role="ack"]')).toHaveAttribute('title', 'Info: nothing to acknowledge');
  expect(await info.locator('[data-role="ack"]').evaluate((b) => getComputedStyle(b).opacity)).toBe('0.5');
  // A branch before the drop (an input behind the horizon) discards that future, and the acknowledgment with it.
  await seekLanded(lost!.tick - 100);
  await framesSettled(page);
  await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    const t = s.curr!.tracks;
    return s.sendInput({ SetTrackPriority: { track: { origin: t[0], seq: t[1] }, high: true } });
  });
  await expect.poll(() => page.evaluate((k) => window.__skeinStore.getState().acks.has(k), `${key}@${lost!.tick}`), poll).toBe(false);
  /**
   * The bell keeps its level's shape beside its count, whole, at 1500 px and below it, the strip's last part, the Keys button
   * at the rail's foot (R2; TR5; M1.5d Task 7; its review m-5; OD42 3): the laptop strip's reference state counts nothing, so
   * the level is read here, where entries count.
   */
  const bellWhole = async () => {
    await expect(page.getByTestId('bell-level')).toHaveAttribute('data-level', /^(alert|attention)$/, poll);
    expect(
      await page.getByTestId('bell').evaluate((b) => ({
        levelPx: b.querySelector('[data-testid="bell-level"]')!.getBoundingClientRect().width,
        counted: b.querySelector('.count') !== null,
        whole: b.scrollWidth <= b.clientWidth + 0.5,
        last: b.parentElement!.lastElementChild === b,
        keysInRail: document.querySelector('.tool-rail button[aria-label="Keys"]') !== null,
      })),
    ).toEqual({ levelPx: 16, counted: true, whole: true, last: true, keysInRail: true });
  };
  await page.setViewportSize({ width: 1500, height: 900 });
  await bellWhole();
  // At the laptop a card takes the slot, its back control named for the panel it gave way to; back hands the focus to that
  // panel's rail button, found by `data-panel` (its name carries the count), never to the page (design §3.2 F3, §10.1).
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.evaluate(() => window.__skeinStore.getState().select({ kind: 'drone', id: 1 }));
  const back = page.getByTestId('panel').getByTestId('back');
  await expect(back).toHaveAccessibleName('Back to Alerts', poll);
  await back.click();
  await expect(panel).toBeVisible(poll);
  await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.panel), poll).toBe('alerts');
  // The bell at the laptop closes a card in the slot and shows Alerts (P38; Task 7 review m-7).
  await page.evaluate(() => window.__skeinStore.getState().select({ kind: 'drone', id: 2 }));
  await expect(back).toBeVisible(poll);
  await page.getByTestId('bell').click();
  await expect(panel).toBeVisible(poll);
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toBeNull();
  await bellWhole();
  // The closed rows at the laptop's width: the same chips, every message whole.
  const narrow = await closed();
  expect(narrow.rows, 'closed rows at the laptop').toBeGreaterThanOrEqual(1);
  expect(narrow.problems).toEqual([]);
  console.log(`alerts: closed rows checked, ${wide.rows} at 1600 px and ${narrow.rows} at 1366 px`);
  // Every counted entry acknowledged: the panel counts 0, the bell is muted with no count, the rail has no badge (ruling 6;
  // Task 7 review m-7).
  for (;;) {
    const next = panel.locator('[data-testid="alert-row"][data-state="active"]:not([data-level="info"]) [data-role="ack"]').first();
    if ((await next.count()) === 0) break;
    await next.click();
  }
  await expect(page.getByTestId('alerts-count')).toHaveText('0', poll);
  // With nothing unacknowledged the head says so in the same words: `0 unacknowledged` (Q13).
  await expect(headCount).toHaveText('0 unacknowledged');
  await expect(page.getByTestId('bell')).toHaveClass(/\bnone\b/, poll);
  await expect(page.getByTestId('bell')).toHaveAttribute('aria-label', 'Alerts: nothing flagged');
  expect(await page.locator('[data-testid="bell"] .count').count()).toBe(0);
  expect(await page.getByTestId('bell-level').count(), 'with nothing counted, no level beside the bell').toBe(0);
  expect(await page.getByTestId('rail-alerts').count()).toBe(0);
  expect(await panel.locator('[data-testid="alert-row"][data-state="acknowledged"]').count()).toBeGreaterThanOrEqual(2);
});

test("the red toast: a lost row's facts whole in MGRS and in latitude and longitude at 1600 and 1366; the toast closes 8 s after each raise, an acknowledgment leaving an entry keeps its time; its region says each raise once; whatever closes it hands the focus back where it came from, else to the bell (C7; design §4.9, §10.1; Task 8 review I-2, m-2, m-3)", async ({ page }) => {
  // Cut Off's load and a seek to its real loss, four readings of its row, then two timed toasts (8 and 13 s) and four quick
  // closes: 35.3–37.1 s in three runs on a loaded machine. M1.5c Task 10's fix round adds two jumps onto the loss, a played
  // second, a fly and a click on the lost square: 42.0–43.2 s over three runs, so 43.2 s × 5.5 × 1.6 = 381 s. M1.5d Task 12f
  // adds Space on the loss's mark, a moment played: 46.5, 46.6 and 45.0 s over three runs on one worker, so 46.6 s × 5.5 ×
  // 1.6 = 410 s. M1.5d Task 13 re-timed it by the loaded rule this file keeps (the slowest run while a second browser runs
  // the smoke suite, the QoS watcher on, × 5.5 × 1.6; `docs/perf/m1-5/d-measurements.md`, "The final figures"): 54.3 s, a run
  // the list reporter printed as 1.0m (tenths of a minute, so under 63 s) and 56.9 s, then 57.8, 54.6 and 47.7 s, two
  // batches of three runs on one worker, the second read to the millisecond. So the slowest of the six, taken as 63 s:
  // 63 s × 5.5 × 1.6 = 554 s; the quiet runs above set nothing. PR #10's CI fix (round 2) times its acknowledgment and
  // growth in the page and holds the timer from (c): by the same rule, 52.0, 50.2, 47.5, 49.7, 53.8 and 53.4 s, under 63 s,
  // which stays the budget's.
  test.setTimeout(onCi(ciTimeout(63_000)));
  const poll = { timeout: 20_000 };
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?scenario=/cut-off.json&seed=10&lookahead=0&epoch=2026-09-30T13:59:50Z');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  // Cut Off seed 10's T013, dropped at 3,297, last measured at 2,997, last held by D26: a track whose custodians the cut
  // took. Seed 1's T006, dropped at 3,299 (Task 1 review's case), was this test's loss until a claim was read by position
  // (v0.3.2): seed 1 now drops no track in its whole run. The same loss as the alert derivation's fixture
  // (`tools/fixtures/alert-logs.mjs`).
  await page.evaluate(() => window.__skeinStore.getState().seek(3303));
  await page.waitForFunction(() => window.__skeinStore.getState().landed === 3303, undefined, poll);
  await page.keyboard.press('n');
  const row = page.locator('[data-testid="alert-row"][data-key="lost:13:3297"]');
  await expect(row).toBeVisible(poll);
  // Unacknowledged, a loss is the worst level there is, and the bell shows it (M1.5c Task 7): read here since the
  // contested scene's test, on seed 1 at T+06:00, has no loss to read it on.
  await expect(page.getByTestId('bell')).toHaveClass(/\balert\b/, poll);
  // The row's position in each coordinate format, at both widths: no fact cut, both hemispheres whole (Task 8 review m-3).
  const want = { mgrs: /^11S [A-Z]{2} \d{4} \d{4}$/, latlon: /^\d{1,2}\.\d{4}°N \d{1,3}\.\d{4}°W$/ };
  for (const width of [1600, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    for (const format of ['mgrs', 'latlon'] as const) {
      await page.evaluate((f) => {
        const s = window.__skeinStore.getState() as unknown as { coordFormat: string; toggleCoordFormat(): void };
        if (s.coordFormat !== f) s.toggleCoordFormat();
      }, format);
      await expect.poll(async () => (await lostFacts(row)).words[0] ?? '', poll).toMatch(want[format]);
      const facts = await lostFacts(row);
      expect([facts.cut, facts.words.slice(1)], `${format} at ${width}`).toEqual([[], ['· T+04:59', '· D26']]);
      expect(facts.title, `${format} at ${width}: the whole position on the tooltip`).toMatch(format === 'latlon' ? /last measured \d+\.\d{5}° N \d+\.\d{5}° W at T\+04:59 · last held by D26$/ : /last measured 11S /);
      console.log(`toast: the loss's line 2 in ${format} at ${width} shows ${JSON.stringify(facts.words)}`);
    }
  }
  await page.setViewportSize({ width: 1600, height: 900 });
  // A jump shows its target without taking the focus (F34; the controller's ruling on Task 10 review I-2). Each entry asked
  // for (its key, and whether it takes the focus) and each row that starts its pulse are recorded as the page changes.
  await page.evaluate(() => {
    const w = window as unknown as { __asked: string[]; __marked: string[] };
    [w.__asked, w.__marked] = [[], []];
    window.__skeinStore.subscribe((st, prev) => {
      if (st.alertFocus !== null && st.alertFocus !== prev.alertFocus) w.__asked.push(`${st.alertFocus}|${st.alertFocusTakes ? 'takes' : 'shows'}`);
    });
    new MutationObserver(() => {
      for (const r of document.querySelectorAll<HTMLElement>('.alert-row.onset')) if (!w.__marked.includes(r.dataset.key!)) w.__marked.push(r.dataset.key!);
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  });
  const asked = () => page.evaluate(() => (window as unknown as { __asked: string[] }).__asked);
  const focusedIn = () =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return `${el?.closest<HTMLElement>('[data-key]')?.dataset.key ?? el?.dataset.tick ?? el?.tagName}|${el?.dataset.role ?? ''}`;
    });
  // From 3,296, the focus on the page, `]` lands on T013's loss at 3,297: its entry in view and marked with the row's pulse,
  // the request answered, and the focus still on the page, so Space plays (F36).
  await page.evaluate(() => window.__skeinStore.getState().seek(3296));
  await page.waitForFunction(() => window.__skeinStore.getState().landed === 3296, undefined, poll);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press(']');
  await page.waitForFunction(() => window.__skeinStore.getState().landed === 3297, undefined, poll);
  await expect.poll(asked, poll).toEqual(['lost:13:3297|shows']);
  await expect(row).toBeInViewport(poll);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __marked: string[] }).__marked), poll).toContain('lost:13:3297');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().alertFocus), poll).toBeNull();
  expect(await focusedIn(), 'the focus stays where it was').toBe('BODY|');
  await page.keyboard.press(' ');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().playing), poll).toBe(true);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  // Enter on the loss's mark on the strip: the jump shows the entry again, and the focus stays on the mark, where the arrows
  // go on along the strip (F34; WCAG 2.1.1).
  const lossMark = page.getByRole('toolbar', { name: 'Events' }).getByRole('button', { name: 'Track dropped T013, T+05:29', exact: true });
  await lossMark.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__skeinStore.getState().landed === 3297, undefined, poll);
  await expect.poll(asked, poll).toEqual(['lost:13:3297|shows', 'lost:13:3297|shows']);
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().alertFocus), poll).toBeNull();
  await expect(lossMark).toBeFocused();
  // Space there plays and pauses, as everywhere outside a text field (the owner's ruling, 2026-10-09): it jumps nowhere, and
  // the focus stays on the mark. Enter or a click jumps.
  await page.keyboard.press(' ');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().playing), poll).toBe(true);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  await expect(lossMark).toBeFocused();
  expect(await asked(), 'Space on the mark jumps nowhere').toEqual(['lost:13:3297|shows', 'lost:13:3297|shows']);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => Number((await focusedIn()).split('|')[0]), poll).toBeLessThan(3297);
  // A deliberate move into the panel still takes the focus: a click on the lost square, framed by the row's Go to, focuses
  // its entry's time (C7; Task 8).
  await row.locator('[data-role="go"]').click();
  await page.waitForFunction(() => window.__skeinFlight.asked === null && window.__skeinFlight.goal === null, undefined, poll);
  await framesSettled(page);
  const square = await page.evaluate((lostKind) => {
    const m = window.__skeinMarks;
    for (let i = 0; i < m.count; i++) if (m.kind[i] === lostKind && m.a[i] === 13 && m.visible[i]) return { x: m.x[i], y: m.y[i] };
    return null;
  }, MARK.lost);
  expect(square, "T013's square on the map").not.toBeNull();
  const stageBox = (await page.getByTestId('stage').boundingBox())!;
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.click(stageBox.x + square!.x, stageBox.y + square!.y);
  await expect.poll(asked, poll).toEqual(['lost:13:3297|shows', 'lost:13:3297|shows', 'lost:13:3297|takes']);
  await expect.poll(focusedIn, poll).toBe('lost:13:3297|time');
  /**
   * Each raise and close of the red toast, timed as the store makes it, against the toast last seen; and each word the
   * assertive region gains (a span added or its words rewritten), never its emptying: what a screen reader would say.
   */
  await page.evaluate((ms) => {
    const w = window as unknown as { __toast: { at: number; seq: number | null }[]; __said: string[] };
    w.__toast = [];
    w.__said = [];
    let last: ReturnType<typeof window.__skeinStore.getState>['alertToast'] = null;
    window.__skeinStore.subscribe((s) => {
      const t = s.alertToast;
      if (t === last || (t !== null && last !== null && t.seq === last.seq)) {
        last = t;
        return;
      }
      w.__toast.push({ at: performance.now(), seq: t?.seq ?? null });
      last = t;
    });
    const region = document.querySelector('[data-testid="alert-toast-announce"]')!;
    new MutationObserver(() => {
      const words = region.textContent ?? '';
      if (words !== '') w.__said.push(words);
    }).observe(region, { subtree: true, childList: true, characterData: true });
    // Beside each raise, a timer of the page's own for the toast's 8 s, set once the raise's commit is done (an observer runs
    // after React's commit, the effect that sets the toast's timer among it), so it falls due just after the toast's own: the
    // toast closes before it fires, however late a busy page runs both. An absolute bound read the page's lateness instead
    // (the sweep with slow frames: closed 14,338 ms after its raise). The page's own `setTimeout`, taken before (c) maps it.
    const due = ((window as unknown as { __toastDue: Record<number, number> }).__toastDue = {} as Record<number, number>);
    const wait = window.setTimeout.bind(window);
    let probed: number | null = null;
    new MutationObserver(() => {
      const t = window.__skeinStore.getState().alertToast;
      if (t === null || t.seq === probed) return;
      const seq = (probed = t.seq);
      wait(() => (due[seq] = performance.now()), ms);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  }, TOAST_MS);
  /** When the page's own timer set beside raise `seq` fired, polled until it has. */
  const dueOf = async (seq: number) => {
    await expect.poll(() => page.evaluate((k) => (window as unknown as { __toastDue: Record<number, number> }).__toastDue[k] ?? null, seq), { timeout: 20_000 }).not.toBeNull();
    return page.evaluate((k) => (window as unknown as { __toastDue: Record<number, number> }).__toastDue[k], seq);
  };
  const timeline = () => page.evaluate(() => (window as unknown as { __toast: { at: number; seq: number | null }[] }).__toast.splice(0));
  const said = () => page.evaluate(() => (window as unknown as { __said: string[] }).__said.splice(0));
  const entry = (n: number) => ({ ackKey: `lost:${n}:1@1`, key: `lost:${n}:1`, number: n, track: { origin: 1, seq: n }, e: 0, n: 0 });
  const raise = (...numbers: number[]) => page.evaluate((es) => window.__skeinStore.getState().showAlertToast({ entries: es, onset: 1 }), numbers.map(entry));
  const toast = page.getByTestId('alert-toast');
  /**
   * In the page, `ms` after the toast's last raise by the page's clock, where its timer runs: acknowledges `ack` or grows the
   * toast to `grow`, and reads the toast's words in the commit that shows the change. On a slow runner a 5 s wait between
   * round trips outlasted the toast's 8 s (PR #10's sweep at CI speed: the growth came after the close), so whether the
   * toast was still up when the page acted is returned, a premise each step asserts.
   */
  const actAt = (ms: number, act: { ack: string } | { grow: ReturnType<typeof entry>[] }) =>
    page.evaluate(
      async ({ ms, act }) => {
        const w = window as unknown as { __toast: { at: number; seq: number | null }[] };
        const raised = w.__toast.filter((x) => x.seq !== null).pop()!.at;
        await new Promise((resolve) => setTimeout(resolve, Math.max(0, raised + ms - performance.now())));
        const s = window.__skeinStore.getState();
        const [up, after] = [s.alertToast !== null, Math.round(performance.now() - raised)];
        const words = () => document.querySelector('[data-testid="alert-toast"]')?.textContent ?? '';
        const before = words();
        const shown = new Promise<string>((resolve) => {
          const observer = new MutationObserver(() => {
            if (words() === before) return;
            observer.disconnect();
            resolve(words());
          });
          observer.observe(document.body, { subtree: true, childList: true, characterData: true });
          setTimeout(() => (observer.disconnect(), resolve(words())), 2000);
        });
        if ('ack' in act) s.ackAlert(act.ack);
        else s.showAlertToast({ entries: act.grow, onset: 1 });
        return { up, after, words: await shown };
      },
      { ms, act },
    );
  // (a) An acknowledgment that leaves an entry keeps the 8 s from the raise, and the region says nothing of it.
  await raise(91, 92);
  await expect(toast).toBeVisible(poll);
  const acked = await actAt(5000, { ack: 'lost:91:1@1' });
  expect(acked, `premise: up at the acknowledgment, ${acked.after} ms after the raise`).toMatchObject({ up: true, words: expect.stringContaining('Track lost: T092') });
  await expect(toast).toHaveCount(0, poll);
  const a = await timeline();
  expect(a.map((x) => x.seq === null), 'one raise, then its close').toEqual([false, true]);
  const closedA = a[1].at - a[0].at;
  // No sooner than its 8 s (a timer never fires early), and no later than the page's own 8 s timer set beside its raise.
  const dueA = await dueOf(a[0].seq!);
  expect(closedA, `closed ${Math.round(closedA)} ms after its raise`).toBeGreaterThanOrEqual(7_900);
  expect(a[1].at, `closed ${Math.round(closedA)} ms after its raise, the page's own 8 s then ${Math.round(dueA - a[0].at)} ms on`).toBeLessThanOrEqual(dueA);
  expect(await said(), 'said once, at the raise').toEqual(['Tracks lost: T091, T092']);
  // (b) A raise that grows it restarts the 8 s; the focus in it when its time closes it goes back where it came from.
  const lens = page.locator('[data-testid="lens-bar"] button').first();
  const back = () => page.evaluate(() => document.activeElement === document.querySelector('[data-testid="lens-bar"] button'));
  await lens.focus();
  await raise(93);
  await toast.getByRole('button', { name: 'Acknowledge' }).focus();
  const grown = await actAt(5000, { grow: [93, 94].map(entry) });
  expect(grown, `premise: up at the growth, ${grown.after} ms after the raise`).toMatchObject({ up: true, words: expect.stringContaining('Tracks lost: T093, T094') });
  await expect(toast).toHaveCount(0, poll);
  const b = await timeline();
  expect(b.map((x) => x.seq === null), 'two raises, then a close').toEqual([false, false, true]);
  const [sinceFirst, sinceGrowth] = [b[2].at - b[0].at, b[2].at - b[1].at];
  const dueB = await dueOf(b[1].seq!);
  expect([sinceFirst >= 12_800, sinceGrowth >= 7_900, b[2].at <= dueB], `closed ${Math.round(sinceFirst)} ms after the first raise, ${Math.round(sinceGrowth)} after the growth, the page's own 8 s from the growth then ${Math.round(dueB - b[1].at)} ms on`).toEqual([true, true, true]);
  expect(await back(), 'the focus back on the lens switch after the timer closed the toast').toBe(true);
  expect(await said(), 'each raise said once').toEqual(['Track lost: T093', 'Tracks lost: T093, T094']);
  // (c) to (f) read the toast up across round trips, which a slow runner can stretch past its 8 s, and a close by its timer
  // would hand the focus back as the controls under test do. From here the page's `setTimeout` for `TOAST_MS`, the timer each
  // raise sets, runs an hour, each counted, so only the switch's close and the controls close it; (a) and (b) timed it.
  await page.evaluate((ms) => {
    const w = window as unknown as { __toastTimers: number; __toastTimersBack: () => void };
    const real = window.setTimeout;
    w.__toastTimers = 0;
    window.setTimeout = ((handler: TimerHandler, delay?: number, ...args: unknown[]) => real(handler, delay === ms ? (w.__toastTimers++, 3_600_000) : delay, ...args)) as typeof window.setTimeout;
    w.__toastTimersBack = () => (window.setTimeout = real);
  }, TOAST_MS);
  // (c) A lens switch with the toast up: its words follow the lens, the region says nothing again (Task 8 review m-2).
  await raise(95);
  await expect(toast).toContainText('Track lost: T095');
  await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    s.select({ kind: 'drone', id: 1 });
    s.setLens('view');
  });
  await expect(toast).toContainText('Track lost: D1·#95', poll);
  await expect(page.getByTestId('alert-toast-announce')).toHaveText('');
  await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    s.setLens('picture');
    s.select(null);
  });
  await expect(toast).toContainText('Track lost: T095', poll);
  expect(await said(), 'said at its raise alone, never at the switches').toEqual(['Track lost: T095']);
  await page.evaluate(() => window.__skeinStore.getState().showAlertToast(null));
  await expect(toast).toHaveCount(0, poll);
  // (d) Its Acknowledge, and (e) its Go to, from the keyboard: the focus back on the control it came from.
  for (const [n, control] of [[96, 'Acknowledge'], [97, 'Go to']] as const) {
    await lens.focus();
    await raise(n);
    await toast.getByRole('button', { name: control }).focus();
    await page.keyboard.press('Enter');
    await expect(toast).toHaveCount(0, poll);
    expect(await back(), `the focus back on the lens switch after ${control}`).toBe(true);
  }
  // (f) Come from the page: the focus goes to the bell, never to the page.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await raise(98);
  await toast.getByRole('button', { name: 'Acknowledge' }).focus();
  await page.keyboard.press('Enter');
  await expect(toast).toHaveCount(0, poll);
  expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid ?? document.activeElement?.tagName)).toBe('bell');
  const held = await page.evaluate(() => {
    const w = window as unknown as { __toastTimers: number; __toastTimersBack: () => void };
    w.__toastTimersBack();
    return w.__toastTimers;
  });
  expect(held, 'premise: each raise from (c) on set its timer, held (95 to 98)').toBe(4);
  console.log(`toast: closed ${Math.round(closedA)} ms after a raise (an entry acknowledged at ${acked.after} ms), ${Math.round(sinceFirst)} ms after a raise grown at ${grown.after} ms, ${Math.round(sinceGrowth)} ms after the growth`);
});

test('opens on the tactical map framing the whole tile, and P and M switch to 3D and back at the same scale', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?seed=1&lookahead=0');
  const bar = page.getByTestId('scale-bar');
  const label = page.getByTestId('scale-label');
  const mpp = async () => Number(await bar.getAttribute('data-mpp'));
  await expect(label).toHaveText(/^\d+ k?m$/);
  await expect(page.getByRole('button', { name: 'Map', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const stage = (await page.locator('.stage').boundingBox())!;
  const v = await page.evaluate(() => ({ ...window.__skeinStage }));
  // The 10,230 m tile fits the visible stage (the canvas less the list open at its left) clear of the lens bar's 56 px
  // row and 24 px elsewhere (design §3.1).
  const fit = 10230 / Math.min(v.right - v.left - 48, stage.height - 80);
  expect(Math.abs((await mpp()) - fit)).toBeLessThan(0.01);

  await page.keyboard.press('p');
  await expect(page.getByRole('button', { name: '3D', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(label).toHaveText(/^\d+ k?m at focus$/);
  // Tilting keeps the distance, so the scale at the focus holds.
  await page.waitForTimeout(700);
  expect(Math.abs((await mpp()) - fit)).toBeLessThan(0.01);

  await page.keyboard.press('m');
  await expect(label).toHaveText(/^\d+ k?m$/);
  expect(Math.abs((await mpp()) - fit)).toBeLessThan(0.01);
  expect(errors).toEqual([]);
});

test('shows a readable error for a missing scenario', async ({ page }) => {
  await page.goto('/?scenario=/does-not-exist.json&lookahead=0');
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Could not start the simulation');
  await expect(alert).toContainText('does-not-exist.json');
  await expect(alert).toContainText('not found');
});

test("the chrome draws in IBM Plex, and the fallback faces keep Plex's widths, so the swap moves nothing (design §4.2)", async ({ page }) => {
  // About 1 s here; frames drawn in software run ~5.5× slower on CI, so 1 s × 5.5 × 1.6 is under the 60 s floor.
  test.setTimeout(60_000);
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(() => document.fonts.ready);
  // The platform may name a weight's face in full (`IBM Plex Sans SemiBold`): the family is the prefix.
  expect(await platformFonts(page, '.brand')).toEqual([expect.stringMatching(/^IBM Plex Sans/)]);
  expect(await platformFonts(page, '[data-testid="clock"]')).toEqual([expect.stringMatching(/^IBM Plex Mono/)]);
  const faces = [400, 600].flatMap((weight) => [
    { plex: "'IBM Plex Sans'", fallback: "'Plex Sans Fallback'", weight },
    { plex: "'IBM Plex Mono'", fallback: "'Plex Mono Fallback'", weight },
  ]);
  const measured = await page.evaluate(async (list) => {
    const sample = 'SKEIN Valley Watch · 11/12 held · 13 custody · 37 search · T+05:10 D37 T12.26 0123456789';
    const ctx = document.createElement('canvas').getContext('2d')!;
    const out: { face: string; loaded: boolean; ratio: number }[] = [];
    for (const f of list) {
      const loaded = await Promise.all([document.fonts.load(`${f.weight} 100px ${f.plex}`, sample), document.fonts.load(`${f.weight} 100px ${f.fallback}`, sample)])
        .then((r) => r.every((x) => x.length > 0))
        .catch(() => false);
      ctx.font = `${f.weight} 100px ${f.plex}`;
      const plex = ctx.measureText(sample).width;
      ctx.font = `${f.weight} 100px ${f.fallback}`;
      out.push({ face: `${f.fallback} ${f.weight}`, loaded, ratio: ctx.measureText(sample).width / plex });
    }
    return out;
  }, faces);
  console.log(JSON.stringify(measured));
  expect(measured.filter((m) => !m.loaded).map((m) => m.face), 'a fallback with no local Arial, Liberation, Courier New or Cousine').toEqual([]);
  // Within 1 %: a miss prints the factor to multiply that face's size-adjust by.
  expect(measured.filter((m) => Math.abs(m.ratio - 1) > 0.01).map((m) => `${m.face}: ratio ${m.ratio.toFixed(4)}; size-adjust × ${(1 / m.ratio).toFixed(4)}`)).toEqual([]);
});

test('with the Plex files blocked, the frame falls back to its metric-matched faces: nothing overflows, no two labels overlap', async ({ page }) => {
  // About 10 s here (24 s once); it seeks Valley Watch to 3,100, and frames drawn in software run ~5.5× slower on CI.
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/\.woff2(\?|$)/, (route) => route.abort());
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3100);
  });
  // The landed frame drawn, and its labels placed in the fallback faces: polled, since each frame waits on the renderer.
  // A track drawn pins the landed frame, as Valley Watch has none at tick 0. It is the track's mark that is read: at this
  // size's far tier a held track keeps no label, and the station's label shows from the first frame.
  await expect
    .poll(() =>
      page.evaluate((track) => {
        const m = window.__skeinMarks;
        let tracks = 0;
        for (let k = 0; k < m.count; k++) if (m.kind[k] === track && m.visible[k]) tracks++;
        return tracks > 0 && document.querySelectorAll('.label:not([hidden])').length > 0;
      }, MARK.track),
    )
    .toBe(true);
  expect(await platformFonts(page, '.brand')).toEqual([expect.stringMatching(/^(Arial|Liberation Sans|Arimo)/)]);
  expect(await platformFonts(page, '[data-testid="clock"]')).toEqual([expect.stringMatching(/^(Courier New|Liberation Mono|Cousine)/)]);
  const facts = await page.evaluate(() => {
    const header = document.querySelector('header')!;
    const boxes = [...document.querySelectorAll('.label:not([hidden])')].map((e) => e.getBoundingClientRect());
    let overlaps = 0;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) overlaps++;
      }
    }
    return { overflow: header.scrollWidth - header.clientWidth, labels: boxes.length, overlaps };
  });
  expect(facts.labels).toBeGreaterThan(0);
  expect(facts).toMatchObject({ overflow: 0, overlaps: 0 });
  expect(errors).toEqual([]);
});

test('the classification banner at both edges: its words and green, 20 px, over everything, with its tooltip (OD10)', async ({ page }) => {
  // About 8.6 s here at its slowest, over two or more runs on one worker with the machine quiet (Task 8's suite timing,
  // pre-flight M4): a load and the banner read with the keys list open and with a notice. The larger canvas and the
  // context ring make every Valley Watch frame costlier, and frames drawn in software run ~5.5× slower on CI, so 8.6 s
  // × 5.5 × 1.6 = 76 s.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(8_600 * 5.5 * 1.6))));
  await page.setViewportSize({ width: 1366, height: 630 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  for (const edge of ['top', 'bottom']) {
    const b = page.getByTestId(`banner-${edge}`);
    await expect(b).toHaveText('UNCLASSIFIED // EXERCISE — SIMULATED DATA');
    // A convention of the genre, not a claim of status: the tooltip says so (F46).
    await expect(b).toHaveAttribute('title', 'Simulation on public data · no classified information · independent project');
    await expect(b).toHaveCSS('background-color', 'rgb(0, 122, 51)');
    await expect(b).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(b).toHaveCSS('font-size', '12px');
    await expect(b).toHaveCSS('line-height', '16px');
    await expect(b).toHaveCSS('font-weight', '600');
    expect((await b.boundingBox())!.height).toBe(20);
  }
  const bottom = (await page.getByTestId('banner-bottom').boundingBox())!;
  expect([(await page.getByTestId('banner-top').boundingBox())!.y, bottom.y + bottom.height]).toEqual([0, 630]);
  expect(await bannerCovered(page)).toEqual([]);
  // The check can fail: a box over the top edge above the banner's z-index is found; one at the probe's 20, the highest
  // the app stacks anything else, is not.
  const cover = (z: number) =>
    page.evaluate((zIndex) => {
      document.getElementById('cover')?.remove();
      const d = Object.assign(document.createElement('div'), { id: 'cover' });
      Object.assign(d.style, { position: 'fixed', left: '0', right: '0', top: '0', height: '40px', zIndex: String(zIndex) });
      document.body.append(d);
    }, z);
  await cover(41);
  expect((await bannerCovered(page)).length).toBeGreaterThan(0);
  await cover(20);
  expect(await bannerCovered(page)).toEqual([]);
  await page.evaluate(() => document.getElementById('cover')!.remove());
  await page.keyboard.press('?');
  await expect(page.getByTestId('keys')).toBeVisible();
  expect(await bannerCovered(page)).toEqual([]);
  await page.keyboard.press('?');
  await expect(page.getByTestId('keys')).toHaveCount(0);
  // A notice, held (`holdNotices`) so it still shows when the check reads the page, on a machine of any pace.
  const release = await holdNotices(page);
  await page.evaluate(() => window.__skeinStore.getState().showToast('A notice'));
  await expect(page.getByTestId('toast')).toBeVisible();
  expect(await bannerCovered(page)).toEqual([]);
  await release();
});

test('the map under the docked card: a click in it keeps the selection, a drag across it pans and selects nothing, the wheel over it leaves the zoom', async ({ page }) => {
  // About 14.7 s here at its slowest, over two or more runs on one worker with the machine quiet (Task 8's suite
  // timing, pre-flight M4): most of it frames drawn in software, one per input and query. The larger canvas and the
  // context ring make every Valley Watch frame costlier, and frames drawn in software run ~5.5× slower on CI, so 14.7 s
  // × 5.5 × 1.6 = 130 s.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(14_700 * 5.5 * 1.6))));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) >= 30);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const stage = (await page.getByTestId('stage').boundingBox())!;
  // A drone drawn 120 px inside the visible stage's edges (the list open at its left) and 100 px left of where the card
  // will stand, clear of the furniture: polled, as the marks follow the frame drawn.
  const pick = () =>
    page.evaluate(
      ({ w, h }) => {
        const [m, v] = [window.__skeinMarks, window.__skeinStage];
        for (let i = 0; i < m.count; i++) if (m.kind[i] === 1 && m.visible[i] && m.x[i] > v.left + 120 && m.x[i] < w - 320 - 100 && m.y[i] > 120 && m.y[i] < h - 120) return { id: m.a[i], x: m.x[i], y: m.y[i] };
        return null;
      },
      { w: stage.width, h: stage.height },
    );
  await expect.poll(pick).not.toBeNull();
  const target = (await pick())!;
  await page.mouse.click(stage.x + target.x, stage.y + target.y);
  const selected = await page.evaluate(() => window.__skeinStore.getState().selection);
  expect(selected?.kind).toBe('drone');
  // The card stands over the canvas, which keeps its size.
  const panel = page.getByTestId('panel');
  await expect(panel).toHaveAttribute('data-slot', 'right');
  const card = (await panel.boundingBox())!;
  expect([card.x, card.width, (await page.getByTestId('stage').boundingBox())!.width]).toEqual([1600 - 320, 320, stage.width]);
  // A click in the card, on its own ground (its padding), is no click on the map: the selection stays.
  await page.mouse.click(card.x + 6, card.y + card.height / 2);
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toEqual(selected);
  // The wheel over the card leaves the map's zoom. The scale bar follows the camera every display frame, so three frames
  // on, a zoom would show.
  const mpp = async () => Number(await page.getByTestId('scale-bar').getAttribute('data-mpp'));
  const frames = (n: number) =>
    page.evaluate(async (k) => {
      for (let i = 0; i < k; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
    }, n);
  const before = await mpp();
  await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
  await page.mouse.wheel(0, -600);
  await frames(3);
  expect(await mpp()).toBe(before);
  // The positive control of the wheel's check: the same wheel over the map, in the visible stage, zooms. About the drone,
  // which so stays where it is drawn. Zoomed in, the drag below has room: the map never shows past the context ring (R5),
  // so at the fit a pan stops about 220 px from where it starts.
  await page.mouse.move(stage.x + target.x, stage.y + target.y);
  await page.mouse.wheel(0, -600);
  await expect.poll(mpp).toBeLessThan(before);
  // A drag from the map into the card: the map pans with the pointer, and nothing new is selected.
  const from = await droneAt(page, target.id);
  await page.mouse.move(card.x - 200, stage.y + stage.height / 2);
  await page.mouse.down();
  await page.mouse.move(card.x + 100, stage.y + stage.height / 2, { steps: 4 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toEqual(selected);
  await expect.poll(async () => (await droneAt(page, target.id)).x - from.x).toBeGreaterThan(250);
  // A click on open ground in the visible stage clears the selection, and the card goes.
  const open = await openGround(page);
  expect(open).not.toBeNull();
  await page.mouse.click(stage.x + open!.x, stage.y + open!.y);
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toBeNull();
  await expect(panel).toBeHidden();
});

test('a resize across 1500 px and 720 px moves the card and the timeline; a panel never resizes the canvas; labels stay inside the visible stage', async ({ page }) => {
  // About 22.0 s here at its slowest, over two or more runs on one worker with the machine quiet (Task 8's suite
  // timing, pre-flight M4): a seek of 600 ticks, a zoom, then two drags and polls. The larger canvas and the context
  // ring make every Valley Watch frame costlier, and frames drawn in software run ~5.5× slower on CI, so 22.0 s × 5.5 ×
  // 1.6 = 194 s.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(22_000 * 5.5 * 1.6))));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  // A minute in: the fleet has left the ground station at the tile's centre and spread about 250 px across.
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(600);
  });
  const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
  const bounds = () => page.evaluate(() => ({ ...window.__skeinStage }));
  // At the fit the tile keeps clear of either card, so nothing labelled stands under one. The map is first dragged so the
  // fleet's middle drone stands at the card's inner edge, `edge` px in the canvas: symbols on both sides of it, some under
  // the card (counted, so the label check below cannot pass for want of any), labelled ones among them.
  const straddle = async (edge: number) => {
    const [stage, v] = [await box('stage'), await bounds()];
    const xs = await page.evaluate(() => {
      const m = window.__skeinMarks;
      const out: number[] = [];
      for (let i = 0; i < m.count; i++) if (m.kind[i] === 1) out.push(m.x[i]);
      return out.sort((a, b) => a - b);
    });
    const dx = edge - xs[xs.length >> 1];
    // Pressed on the map at the visible stage's middle height, clear of its furniture; with the pointer captured, the drag
    // pans on over the card.
    const [x0, y] = [stage.x + (dx > 0 ? v.left + 60 : v.right - 60), stage.y + (v.top + v.bottom) / 2];
    await page.mouse.move(x0, y);
    await page.mouse.down();
    await page.mouse.move(x0 + dx, y, { steps: 4 });
    await page.mouse.up();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const [m, w] = [window.__skeinMarks, window.__skeinStage];
          let under = 0;
          for (let i = 0; i < m.count; i++) if (m.visible[i] && (m.x[i] < w.left - 16 || m.x[i] > w.right + 16)) under++;
          return under;
        }),
      )
      .toBeGreaterThan(3);
  };
  // Labels: some shown, and every one inside the visible stage, clear of its furniture. Polled: the layer places them in
  // the frame after the furniture or the map moves.
  const labelsInside = async () => {
    await expect.poll(() => labelsOutside(page)).toEqual([]);
    expect(await page.locator('.label:not([hidden])').count()).toBeGreaterThan(0);
  };
  const stage = await box('stage');
  // The list slot open on Tracks by default (design §3.1): the visible stage starts beside its 272 px.
  expect(await bounds()).toMatchObject({ left: 272, top: 0, right: 1552, bottom: 734 });
  // One step in from the fit, about the fleet at the tile's centre, so the drags have room: the map never shows past the
  // context ring (R5), and at the fit a pan stops some 140 px (at 1366 × 768) to 220 px (at 1600 × 900) from its start.
  const mpp = async () => Number(await page.getByTestId('scale-bar').getAttribute('data-mpp'));
  const fit = await mpp();
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
  await page.mouse.wheel(0, -600);
  await expect.poll(mpp).toBeLessThan(fit);
  await page.evaluate(() => {
    const m = window.__skeinMarks;
    for (let i = 0; i < m.count; i++) if (m.kind[i] === 1) return window.__skeinStore.getState().select({ kind: 'drone', id: m.a[i] });
  });
  await expect(page.getByTestId('panel')).toHaveAttribute('data-slot', 'right');
  expect(await box('stage')).toEqual(stage);
  expect(await bounds()).toMatchObject({ left: 272, right: 1232, bottom: 734 });
  await straddle(1232);
  await labelsInside();
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.getByTestId('panel')).toHaveAttribute('data-slot', 'slot');
  const card = await box('panel');
  expect([card.x, card.width]).toEqual([48, 320]);
  // The canvas still runs under the card: the window less the rail.
  expect((await box('stage')).width).toBe(1318);
  expect(await bounds()).toMatchObject({ left: 320, right: 1318, bottom: 602 });
  await straddle(320);
  await labelsInside();
  await page.setViewportSize({ width: 1366, height: 630 });
  await expect.poll(async () => (await box('timeline')).height).toBe(56);
  expect((await box('stage')).height).toBe(490);
  expect(await bounds()).toMatchObject({ left: 320, right: 1318, bottom: 490 });
  await labelsInside();
});

test("the lens bar stands at the visible stage's top left, beside the card; 1, 2 and 3 still switch; the furniture never overlaps (F11)", async ({ page }) => {
  // About 14.1 s here at its slowest, over two or more runs on one worker with the machine quiet (Task 8's suite
  // timing, pre-flight M4): a load, a selection, three lens switches and a notice. The larger canvas and the context
  // ring make every Valley Watch frame costlier, and frames drawn in software run ~5.5× slower on CI, so 14.1 s × 5.5 ×
  // 1.6 = 125 s.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(14_100 * 5.5 * 1.6))));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.links.length ?? 0) > 0);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const bar = page.getByTestId('lens-bar');
  const tag = bar.getByTestId('lens-tag');
  const stage = (await page.getByTestId('stage').boundingBox())!;
  // Beside the list slot, open on Tracks by default (design §3.1).
  expect(await bar.boundingBox()).toMatchObject({ x: stage.x + 272 + 16, y: stage.y + 16 });
  await expect(tag).toHaveText('OPERATOR PICTURE');
  expect(await furnitureProblems(page)).toEqual([]);
  // A custodian selected: its card takes the list slot, and the bar stands beside it.
  const id = await page.evaluate((drone) => {
    const s = window.__skeinStore.getState();
    const d = s.curr!.links[drone];
    s.select({ kind: 'drone', id: d });
    return d;
  }, LINK.drone);
  await expect(page.getByTestId('panel')).toHaveAttribute('data-slot', 'slot');
  await expect.poll(async () => (await bar.boundingBox())!.x).toBe(stage.x + 320 + 16);
  await page.keyboard.press('2');
  await expect(tag).toHaveAttribute('data-lens', 'truth');
  await page.keyboard.press('3');
  await expect(tag).toHaveText(`VIEW AS D${id} · LOCAL KNOWLEDGE`);
  // The widest the bar gets, with View as's legend under it: still clear of Map · 3D and the rest.
  await expect(page.getByTestId('coverage-legend')).toBeVisible();
  expect(await furnitureProblems(page)).toEqual([]);
  // A long notice, centred at the top, would reach the bar here: it steps down below the bar and the legend instead.
  // Held (`holdNotices`), so it still shows when the check reads the page, on a machine of any pace.
  const release = await holdNotices(page);
  await page.evaluate(() => window.__skeinStore.getState().showToast('Watch area refused: the run has ended, so nothing more can be applied'));
  await expect(page.getByTestId('toast')).toBeVisible();
  expect(await furnitureProblems(page)).toEqual([]);
  const legend = (await page.getByTestId('coverage-legend').boundingBox())!;
  expect((await page.getByTestId('toast').boundingBox())!.y).toBe(legend.y + legend.height + 12);
  await release();
  await bar.getByRole('button', { name: 'Picture' }).click();
  await expect(tag).toHaveAttribute('data-lens', 'picture');
});

test("a neutral notice stands at the visible stage's top centre, in the raised neutral, under a drawing's banner (F45)", async ({ page }) => {
  // About 8.6 s here at its slowest, over two or more runs on one worker with the machine quiet (Task 8's suite timing,
  // pre-flight M4): a load and a notice read before and while drawing. The larger canvas and the context ring make
  // every Valley Watch frame costlier, and frames drawn in software run ~5.5× slower on CI, so 8.6 s × 5.5 × 1.6 = 76
  // s.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(8_600 * 5.5 * 1.6))));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.links.length ?? 0) > 0);
  // The notice's live region is on the page before any notice, and empty: words that arrive in a region already there are
  // read out; a region that mounts with its words may not be (N-1).
  const region = page.getByTestId('toast-announce');
  await expect(region).toHaveAttribute('role', 'status');
  await expect(region).toHaveText('');
  // Held (`holdNotices`) past the reads below, which CI's pace can make longer than the notice's 4 s.
  const release = await holdNotices(page);
  // Beside the list open on Tracks (design §3.1). With the card open as well, the 960 px visible stage centres these words
  // over the lens bar's right end, where the notice rightly steps below the bar (the lens bar's test reads that step).
  await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    s.pause();
    s.showToast('View as needs a selected drone: select one first');
  });
  const toast = page.getByTestId('toast');
  await expect(toast).toHaveCSS('background-color', 'rgb(24, 34, 48)');
  // Read once, from the region: the pill on screen is hidden from assistive technology.
  await expect(region).toHaveText('View as needs a selected drone: select one first');
  await expect(toast).toHaveAttribute('aria-hidden', 'true');
  const [stage, v, t] = [(await page.getByTestId('stage').boundingBox())!, await page.evaluate(() => ({ ...window.__skeinStage })), (await toast.boundingBox())!];
  expect(Math.abs(t.x + t.width / 2 - (stage.x + (v.left + v.right) / 2))).toBeLessThanOrEqual(1);
  expect(t.y).toBe(stage.y + 16);
  await page.keyboard.press('w');
  const banner = (await page.locator('.draw-banner').boundingBox())!;
  expect((await toast.boundingBox())!.y).toBeGreaterThanOrEqual(banner.y + banner.height + 4);
  await release();
});

test('a neutral notice keeps to one line up to the visible stage less 32 px, then wraps; it steps below a piece that comes while it shows (F45)', async ({ page }) => {
  // About 10.2 s here at its slowest, over two or more runs on one worker with the machine quiet (Task 8's suite
  // timing, pre-flight M4): a load until its links, a selection and three notices. The larger canvas and the context
  // ring make every Valley Watch frame costlier, and frames drawn in software run ~5.5× slower on CI, so 10.2 s × 5.5 ×
  // 1.6 = 90 s.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(10_200 * 5.5 * 1.6))));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.links.length ?? 0) > 0);
  // Held (`holdNotices`) past the reads below, which CI's pace can make longer than the notice's 4 s.
  const release = await holdNotices(page);
  // The laptop with the card open: the narrowest visible stage, 998 px.
  await page.evaluate((drone) => {
    const s = window.__skeinStore.getState();
    s.pause();
    s.select({ kind: 'drone', id: s.curr!.links[drone] });
  }, LINK.drone);
  await expect(page.getByTestId('panel')).toHaveAttribute('data-slot', 'slot');
  const visible = page.getByTestId('visible-stage');
  await expect.poll(async () => (await visible.boundingBox())!.width).toBe(998);
  const toast = page.getByTestId('toast');
  // One line: the ramp's 18 px, and the pill's 8 px above and below.
  const oneLine = 18 + 2 * 8;
  // A long refusal in the engine's words: wider than half the visible stage, where the pill once wrapped, yet one line.
  await page.evaluate(() =>
    window.__skeinStore.getState().showToast('High priority refused: D999·#999 is not in the operator picture; it may have been renamed or dropped'),
  );
  await expect(toast).toBeVisible();
  const long = (await toast.boundingBox())!;
  expect(long.width).toBeGreaterThan(998 / 2);
  expect(long.height).toBe(oneLine);
  expect(await furnitureProblems(page)).toEqual([]);
  // Longer than the visible stage less 32 px: it wraps there, and still stands clear of the furniture.
  await page.evaluate(() => window.__skeinStore.getState().showToast(`${'A notice longer than the visible stage, '.repeat(4)}ending here`));
  await expect(toast).toHaveText(/ending here$/);
  const wrapped = (await toast.boundingBox())!;
  expect(Math.abs(wrapped.width - (998 - 32))).toBeLessThanOrEqual(0.5);
  expect(wrapped.height).toBeGreaterThan(oneLine);
  expect(await furnitureProblems(page)).toEqual([]);
  // A piece of the furniture that comes while the notice shows, as the draw popover does, where the notice stands: the
  // notice steps below it.
  await page.evaluate(() => {
    const host = document.querySelector<HTMLElement>('[data-testid="visible-stage"]')!;
    const notice = document.querySelector('[data-testid="toast"]')!.getBoundingClientRect();
    const piece = document.createElement('div');
    piece.dataset.chrome = '';
    piece.dataset.testid = 'late-piece';
    piece.style.cssText = `position: absolute; left: 45%; width: 10%; top: ${notice.top - host.getBoundingClientRect().top}px; height: 24px`;
    host.appendChild(piece);
  });
  const piece = (await page.getByTestId('late-piece').boundingBox())!;
  await expect.poll(async () => (await toast.boundingBox())!.y).toBe(piece.y + piece.height + 12);
  expect(await furnitureProblems(page)).toEqual([]);
  await release();
});

test('opening or closing the card or the list, or a resize, renders the scene no more: the visible stage follows the frame through its custom properties', async ({ page }) => {
  // About 9.7 s here at its slowest, over two or more runs on one worker with the machine quiet (Task 8's suite timing,
  // pre-flight M4): a load, the card opened and closed, and a resize. The larger canvas and the context ring make every
  // Valley Watch frame costlier, and frames drawn in software run ~5.5× slower on CI, so 9.7 s × 5.5 × 1.6 = 86 s.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(9_700 * 5.5 * 1.6))));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.links.length ?? 0) > 0);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  // `data-renders` counts the scene's renders: each one reconciles the whole canvas tree.
  const stage = page.getByTestId('stage');
  await expect(stage).toHaveAttribute('data-renders', /^[1-9]\d*$/);
  const renders = await stage.getAttribute('data-renders');
  const visible = page.getByTestId('visible-stage');
  const box = async () => (await visible.boundingBox())!;
  // The list slot is open on Tracks by default (design §3.1): the visible stage starts beside its 272 px.
  expect((await box()).width).toBe(1552 - 272);
  // The card opens: the visible stage gives up its right 320 px (the positive control: the frame did change).
  await page.evaluate((drone) => {
    const s = window.__skeinStore.getState();
    s.select({ kind: 'drone', id: s.curr!.links[drone] });
  }, LINK.drone);
  const panel = page.getByTestId('panel');
  await expect(panel).toHaveAttribute('data-slot', 'right');
  await expect.poll(async () => (await box()).width).toBe(1232 - 272);
  // Below 1500 px the card moves to the list slot, and the visible stage starts beside it.
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(panel).toHaveAttribute('data-slot', 'slot');
  await expect.poll(async () => (await box()).x).toBe((await stage.boundingBox())!.x + 320);
  // The card closes: the list comes back to the slot, the visible stage beside it.
  await page.evaluate(() => window.__skeinStore.getState().select(null));
  await expect(panel).toBeHidden();
  await expect.poll(async () => (await box()).width).toBe(1318 - 272);
  // The rail's Tracks button collapses the list: the whole canvas is the visible stage, and the canvas keeps its size.
  await page.getByRole('button', { name: 'Tracks', exact: true }).click();
  await expect(page.getByTestId('list-slot')).toHaveCount(0);
  await expect.poll(async () => (await box()).width).toBe(1318);
  expect((await stage.boundingBox())!.width).toBe(1318);
  expect(await stage.getAttribute('data-renders')).toBe(renders);
});

test('the time chip: AT HEAD at the head; REPLAY · head T+… behind it, the head marked, a click back there; RUN COMPLETE at the end (F9)', async ({ page }) => {
  // About 3.5 s here at its slowest of three (Test Ridges seeks fast); frames drawn in software run ~5.5× slower on CI,
  // so 3.5 s × 5.5 × 1.6 = 31 s, under the 60 s floor. Task 12d B3 plays its last two seconds and reads the controls at
  // the end: 1.9, 1.9 and 1.8 s over three runs on one worker, within it. Its fix round reads the two glyphs paused, playing
  // and at the end (m2): 2.0, 2.3 and 1.7 s.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(3_500 * 5.5 * 1.6))));
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3000);
  });
  // A synthetic world names no place: the scenario alone, never its tile's file name.
  await expect(page.locator('.status-strip .exercise')).toHaveText('Test Ridges');
  const chip = page.getByTestId('time-chip');
  await expect(chip).toHaveText('AT HEAD');
  await expect(page.getByTestId('head-mark')).toHaveCount(0);
  /**
   * After `act` (a seek back to 1,000, or a click on the chip), the chip and the head mark in the first frame whose clock
   * reads `clock`: one sample of the clock (C1) moves all three together, so they never contradict each other.
   */
  const firstFrame = (act: 'back' | 'chip', clock: string) =>
    page.evaluate(
      async ({ act, clock }) => {
        const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
        if (act === 'back') void window.__skeinStore.getState().seek(1000);
        else q('time-chip')!.click();
        for (let i = 0; i < 600; i++) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          if (q('clock')!.textContent === clock) return { chip: q('time-chip')!.textContent, mark: q('head-mark') !== null };
        }
        return null;
      },
      { act, clock },
    );
  expect(await firstFrame('back', 'T+01:40')).toEqual({ chip: 'REPLAY · head T+05:00', mark: true });
  await expect(chip).toHaveText('REPLAY · head T+05:00');
  await expect(chip).toHaveAttribute('aria-disabled', 'false');
  // The mark stands where the slider's thumb would for the head, as the event strip places a tick (`stripX`).
  const [slider, mark, duration] = await Promise.all([
    page.getByRole('slider', { name: 'Simulation time' }).boundingBox(),
    page.getByTestId('head-mark').boundingBox(),
    page.evaluate(() => window.__skeinStore.getState().session!.durationTicks),
  ]);
  expect(Math.abs(mark!.x + mark!.width / 2 - (slider!.x + stripX(3000, duration, slider!.width, THUMB_PX)))).toBeLessThanOrEqual(1);
  // From the keyboard: Enter goes back to the head, and the chip keeps the focus, one button that now says AT HEAD.
  await chip.focus();
  await page.keyboard.press('Enter');
  await expect(chip).toHaveText('AT HEAD');
  await expect(chip).toBeFocused();
  await expect(chip).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('clock')).toHaveText('T+05:00');
  await expect(page.getByTestId('head-mark')).toHaveCount(0);
  // A click: the frame that shows the clock at the head shows the chip AT HEAD and no mark, never REPLAY beside T+05:00.
  await page.evaluate(() => window.__skeinStore.getState().seek(1000));
  await expect(chip).toHaveText('REPLAY · head T+05:00');
  expect(await firstFrame('chip', 'T+05:00')).toEqual({ chip: 'AT HEAD', mark: false });
  await page.evaluate(() => window.__skeinStore.getState().seek(window.__skeinStore.getState().session!.durationTicks));
  await expect(chip).toHaveText('RUN COMPLETE');
  await expect(page.getByRole('button', { name: 'Watch area' })).toBeDisabled();
  // Played to its end (Task 12d B3): two seconds before it, a track's card open and its high priority control focused.
  const end = await page.evaluate(() => window.__skeinStore.getState().session!.durationTicks);
  await page.evaluate((t) => window.__skeinStore.getState().seek(t), end - 20);
  await page.waitForFunction((t) => window.__skeinStore.getState().landed === t, end - 20, { timeout: 20_000 });
  const tracks = await page.evaluate(
    (k) => {
      const s = window.__skeinStore.getState();
      const t = s.curr!.tracks;
      if (t.length >= k.stride) s.select({ kind: 'track', origin: t[k.origin], seq: t[k.seq] });
      return t.length / k.stride;
    },
    { stride: TRACK_STRIDE, origin: TRACK.origin, seq: TRACK.seq },
  );
  expect(tracks, 'premise: an operator track two seconds before the end').toBeGreaterThan(0);
  const priority = page.getByTestId('high-priority');
  const control = page.locator('.timeline > button').first();
  await expect(priority).toHaveText(/^(Set|Clear) high priority$/);
  await expect(priority).not.toHaveAttribute('aria-disabled', 'true');
  await expect(control).toHaveAccessibleName('Play');
  // What each shows, paused: the control the Play glyph, the strip's rate chip the Pause glyph (Task 12d fix m2).
  const glyph = (of: Locator) => of.locator('svg').evaluate((el) => el.outerHTML);
  const rateChip = page.getByTestId('rate-chip');
  const [playGlyph, pauseGlyph] = [await glyph(control), await glyph(rateChip)];
  expect(playGlyph).not.toBe(pauseGlyph);
  await priority.focus();
  // Playing, each shows the other glyph, read in the commit that shows the play: the run has 20 ticks left, half a second at
  // 4×, which a runner drawing in software spends between two reads from here (PR #10's CI read the end's glyphs). React
  // commits the play in a microtask; the worker's frames that carry the run on are tasks, so none comes before this read.
  const shown = await page.evaluate(
    () =>
      new Promise<{ label: string | null; glyphs: string[]; title: string | null; playing: boolean }>((resolve) => {
        const control = document.querySelector<HTMLElement>('.timeline > button')!;
        const rate = document.querySelector<HTMLElement>('[data-testid="rate-chip"]')!;
        const read = () => ({
          label: control.getAttribute('aria-label'),
          glyphs: [control.querySelector('svg')!.outerHTML, rate.querySelector('svg')!.outerHTML],
          title: rate.getAttribute('title'),
          playing: window.__skeinStore.getState().playing,
        });
        const observer = new MutationObserver(() => {
          if (control.getAttribute('aria-label') !== 'Pause') return;
          observer.disconnect();
          resolve(read());
        });
        observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-label'] });
        window.__skeinStore.getState().play();
        // A control that never says Pause: what it shows, after the expect timeout's 20 s.
        setTimeout(() => {
          observer.disconnect();
          resolve(read());
        }, 20_000);
      }),
  );
  expect(shown).toEqual({ label: 'Pause', glyphs: [pauseGlyph, playGlyph], title: 'Playing', playing: true });
  await expect(chip).toHaveText('RUN COMPLETE', { timeout: 20_000 });
  // At the end each shows what it shows paused, not only its name and title: the control Play, the rate chip Pause.
  await expect.poll(async () => [await glyph(control), await glyph(rateChip)], { timeout: 20_000 }).toEqual([playGlyph, pauseGlyph]);
  // The play control shows the run ended: Play, off as an event button with nothing to go to is, and why; a press does
  // nothing, nor Space.
  await expect(control).toHaveAccessibleName('Play');
  await expect(control).toHaveAttribute('aria-disabled', 'true');
  await expect(control).toHaveAttribute('title', 'The run is complete: seek back to play it again');
  // The strip's rate chip says so too: nothing plays, though the rate is kept for a seek back.
  await expect(page.getByTestId('rate-chip')).toHaveAttribute('title', 'The run is complete: nothing plays');
  // Every control that applies an order is off as Watch area is, in its words, and the focus it held stays (R1).
  await expect(priority).toBeFocused();
  await expect(priority).toHaveAttribute('aria-disabled', 'true');
  await expect(priority).toHaveAttribute('title', 'The run has ended: nothing more can be applied');
  await expect(page.getByRole('button', { name: 'Watch area', exact: true })).toHaveAttribute('title', 'The run has ended: nothing more can be applied');
  // Pressed, it goes to the same refusal and sends nothing; the focus stays. The notice held (`holdNotices`): it clears itself
  // after 4 s, which the steps from the press to the read can outlast on a slow runner.
  await holdNotices(page);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('toast')).toHaveText('High priority refused: the run has ended, so nothing more can be applied');
  await expect(priority).toBeFocused();
  expect(await page.evaluate(() => window.__skeinStore.getState().pending.length)).toBe(0);
  const playing = () => page.evaluate(() => window.__skeinStore.getState().playing);
  const was = await playing();
  // Off, the play control keeps the focus (R1): Enter on it does nothing, nor does Space from the page.
  await control.focus();
  await page.keyboard.press('Enter');
  await expect(control).toBeFocused();
  expect(await playing()).toBe(was);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press(' ');
  expect(await playing()).toBe(was);
  await expect(control).toHaveAttribute('aria-disabled', 'true');
});

test("the laptop's strip: below 1500 px the exercise shortens, the DTG shows its day and time in Plex Mono 13 px muted with the full form leading its tooltip, and the message rate moves into the fleet's tooltip, still read out; in S10's order, T+, the DTG, the chip and the bell fit and show at 630 and 768 px tall, the message rate in its place at 1600; at 1500 px in replay, short of custody, everything whole beside the bell; a refused ?epoch= says so; the keys button, at the rail's foot since OD42 3, opens the list (design §3.2, §4.3; ruling 5; Review Focus 5; Task 5 review m-1, m-3 to m-5; M1.5c Task 7); R2: the exercise gives way first, and no other part shrinks, at 1366, 1499 and 1500 px; under its floor it leaves the strip (OD42 3), as the words change with no resize, and either side of where it leaves (M1.5d Task 7 review m-1, m-4, m-5); where the name is cut, Valley Watch (radio) in the same replay at 1500 px, it keeps its floor, its cap is set and is exactly the width it shows, no width is spare, SKEIN's tooltip names it, and it is cut 2 px under its first cut, within the full layout, and whole 1 px over it (Task 12b review I2); a screen reader meets the name once, in full, in every form (Task 12b review M9); the Mesh readout in S10's order between custody and the fleet, in the form R2 gives it from its measured twins, full or icon-only either side of where it gives way, short of its full form only with the rate folded, and the rate folded at 1500 px and over only with the exercise at its floor (M2a Task 8)", async ({ page }) => {
  // About 10.3 s here at its slowest of three (9.5–10.3 s; M1.5c Task 7 added the 1500 px replay case, whose seek to
  // T+04:21 on Valley Watch is about 7 s of it): a Valley Watch load, paused at once, three resizes and two seeks.
  // Re-timed with the event strip's fold, its three lanes again and its fix round's folded buttons (M1.5c Task 10):
  // 10.0–10.8 s over three runs. Frames drawn in software run ~5.5× slower on CI, so 10.8 s × 5.5 × 1.6 = 96 s.
  // M1.5d Task 7 reads every width in R2's reference state, the seek first, and adds four widths, each read until the strip
  // settles: 12.4–13.1 s alone; 19.8, 20.0 and 13.0 s in three runs beside a second browser (the QoS fix on), the loaded
  // runs the budget takes (the Global Constraints' timeouts): 20 s × 5.5 × 1.6 = 176 s. Its review's fix round adds a change
  // of words with no resize and reads either side of where the exercise changes form: three short seeks at about 1213 px,
  // where the name leaves since OD42 3. Task 12b's fix round reads the cut where it happens, on Valley Watch (radio) in the
  // same replay (a second load, its seek to T+04:21 and four widths), and the name as a screen reader meets it at five
  // states: 51.5, 57.3 and 59.8 s over three runs on one worker, the machine at 81–93 % CPU from other sessions, so
  // 59.8 s × 5.5 × 1.6 = 527 s. M2a Task 8 adds the Mesh readout's checks to each reading and two widths either side of where
  // it takes its icon form, and reads the radio variant from 1700 px: 24.2 s alone; 56.7, 36.5 and 37.1 s over three runs on
  // one worker beside a second browser running the smoke suite (the QoS watcher on), the loaded rule, so
  // 56.7 s × 5.5 × 1.6 = 499 s.
  test.setTimeout(onCi(ciTimeout(56_700)));
  await page.setViewportSize({ width: 1366, height: 630 });
  // An epoch without its zone, the likeliest slip in a hand-written link: refused, so the session starts when it starts,
  // and the tooltip says so (Task 5 review m-1). Read as local time it would be 30 September, not today.
  const loaded = Date.now();
  await page.goto('/?seed=1&lookahead=0&epoch=2026-09-30T13:59:50');
  await page.waitForFunction(() => window.__skeinStore.getState().curr !== null);
  // Paused, so the page answers each read at once: Valley Watch playing in software holds every read about 1.3 s here, and
  // nothing the strip shows needs the run to move.
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const strip = page.locator('.status-strip');
  const exercise = strip.locator('.exercise');
  const rate = page.getByTestId('message-rate');
  await expect(exercise).toHaveText('Valley Watch');
  await expect(exercise).toHaveAttribute('title', 'Valley Watch · Valley of Fire, NV');
  // Out of sight but in the page, so a screen reader still reads it; the fleet bar's tooltip carries it too.
  await expect(rate).toHaveText(/^(—|\d+\.\d) msg\/s·drone$/);
  expect((await rate.boundingBox())!.width).toBeLessThanOrEqual(1);
  await expect(strip.locator('.fleet')).toHaveAttribute('title', / · (—|\d+\.\d) msg\/s·drone: /);
  // Everything fits on the one line: nothing runs past the strip's edge.
  expect(await strip.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  // The compact DTG (ruling 5): the day, hour and minute, with the full form, month and year, leading its tooltip.
  const dtgShown = page.getByTestId('dtg');
  await expect(dtgShown).toHaveText(/^\d{6}Z$/);
  await expect(dtgShown).toHaveAttribute('title', /^\d{6}Z [A-Z]{3} \d\d: .*: epoch ignored; session start used\.$/);
  const began = /The session began (\d{6}Z [A-Z]{3} \d\d) \(UTC\)/.exec((await dtgShown.getAttribute('title'))!)![1];
  expect([dtg(loaded, 0, 1), dtg(Date.now(), 0, 1)]).toContain(began);
  // R2's reference state (the Global Constraints' crowding rule), in which every width below is read: Valley Watch seed 1 at
  // T+04:20, replayed from T+04:21 (R2 measured it from T+04:50: the chip's tabular digits are as wide), in replay and short
  // of custody by the widest breakdown, the REPLAY chip. R2 read one entry counted there (M1.5c `3cae31b`); since custody's
  // 10 s on-delay (`e8da7be`) the bell counts nothing (M1.5d Task 7), and the breakdown is injected (`unholdT010`).
  /**
   * The widest breakdown, `1 unheld · 1 untracked`, injected (M2a Task 5, the controller's ruling): the station's custody links
   * (U6) give it on no sampled tick of seed 1 outside the match's known-limit spell at 3,150 (docs/perf/m2a-ui/unheld-scan.md),
   * and the strip's rule is layout, so its input words are injected, not pinned to a seed's spell. Once the seek to `tick`
   * has landed (its last frame: paused, with no look-ahead, no worker frame follows it), T010's custody links are taken out
   * of the frame shown, as the lists test takes a track's out (review I-2); the breakdown then reads it on screen.
   */
  const unholdT010 = async (tick: number) => {
    await page.waitForFunction((t) => window.__skeinStore.getState().landed === t, tick, { timeout: 20_000 });
    await page.evaluate(
      (k) => {
        const st = window.__skeinStore.getState();
        const c = st.curr!;
        let id: [number, number] | null = null;
        for (let o = 0; o + k.track <= c.tracks.length; o += k.track) if (c.tracks[o + k.number] === 10) id = [c.tracks[o + k.origin], c.tracks[o + k.seq]];
        const links = c.links.filter((_, i) => {
          const at = i - (i % k.link);
          return id === null || !(c.links[at + k.lo] === id[0] && c.links[at + k.ls] === id[1]);
        });
        st.receiveFrame({ ...c, links, events: [], stats: { ...c.stats, ticksStepped: 0, preview: false } }, performance.now());
      },
      { track: TRACK_STRIDE, number: TRACK.number, origin: TRACK.origin, seq: TRACK.seq, link: LINK_STRIDE, lo: LINK.origin, ls: LINK.seq },
    );
  };
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    await s.seek(2610);
    await s.seek(2600);
  });
  await expect(page.getByTestId('time-chip')).toHaveText(/^REPLAY · head T\+04:21$/);
  await unholdT010(2600);
  await expect(page.getByTestId('custody-breakdown')).toHaveText('1 unheld · 1 untracked');
  /**
   * The strip at the laptop's width (Review Focus 5): its parts in S10's order, left to right, those shown (below 1500 px
   * the message rate is read out but not shown); `T+`, the DTG and the time chip inside its box and shown, not hidden by
   * `visibility` or `opacity` (Task 5 review m-3), and the alerts bell (M1.5c Task 7), the strip's last part since the keys
   * button went to the rail's foot (OD42 3); no part ending
   * past its content edge; whether the exercise is cut, and by how much, so no squeeze hides behind its ellipsis; the DTG
   * whole; and the DTG's type, Plex Mono 13 px in the muted ink `--muted` names (the Global Constraints' DTG; Task 5 review
   * m-4). One read: each costs a round trip.
   */
  const fit = () =>
    strip.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const edge = box.right - parseFloat(getComputedStyle(el).paddingRight);
      const named: [string, string][] = [
        ['brand', '.brand'],
        ['exercise', '.exercise'],
        ['clock', '[data-testid="clock"]'],
        ['dtg', '[data-testid="dtg"]'],
        ['rate', '.rate-chip'],
        ['chip', '[data-testid="time-chip"]'],
        ['custody', '[data-testid="custody"]'],
        ['mesh', '[data-testid="mesh"]'],
        ['fleet', '.fleet'],
        ['message rate', '[data-testid="message-rate"]'],
        ['bell', '[data-testid="bell"]'],
      ];
      const at = named
        .map(([name, sel]) => ({ name, e: el.querySelector(sel)! }))
        .filter(({ e }) => !e.classList.contains('visually-hidden'))
        .map(({ name, e }) => ({ name, e, r: e.getBoundingClientRect() }));
      const required = ['clock', 'dtg', 'chip', 'bell'];
      const inside = (r: DOMRect) => r.width > 0 && r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom;
      const parts = [...el.children, ...el.querySelector('.mission-time')!.children].filter((c) => !c.classList.contains('visually-hidden'));
      const exercise = el.querySelector('.exercise')!;
      const dtgShown = el.querySelector('[data-testid="dtg"]')!;
      const dtgStyle = getComputedStyle(el.querySelector('[data-testid="dtg"]')!);
      const token = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim();
      const muted = `rgb(${[1, 3, 5].map((i) => parseInt(token.slice(i, i + 2), 16)).join(', ')})`;
      return {
        type: { family: dtgStyle.fontFamily.split(',')[0].trim(), size: dtgStyle.fontSize, ink: dtgStyle.color === muted ? '--muted' : dtgStyle.color },
        order: [...at].sort((a, b) => a.r.left - b.r.left).map((p) => p.name),
        outside: at.filter((p) => required.includes(p.name) && !inside(p.r)).map((p) => p.name),
        hidden: at.filter((p) => required.includes(p.name) && !p.e.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map((p) => p.name),
        past: parts.filter((c) => c.getBoundingClientRect().right > edge + 0.5).map((c) => c.className || c.tagName),
        // Gone from the row (OD42 3): visually hidden, its 1 px box no cut.
        gone: exercise.classList.contains('visually-hidden'),
        cut: !exercise.classList.contains('visually-hidden') && exercise.scrollWidth > exercise.clientWidth,
        cutPx: exercise.scrollWidth - exercise.clientWidth,
        dtgCut: dtgShown.scrollWidth > dtgShown.clientWidth,
        slack: Math.round(el.querySelector('.spacer')!.getBoundingClientRect().width),
      };
    });
  /**
   * R2 at the strip's width (the Global Constraints' crowding rule; Review Focus 6), in one read: its problems, none once
   * the strip has settled, and the exercise's width. The clock, the DTG, the bell and the custody figure each whole (a part
   * squeezed overflows its own box); no Keys button, now at the rail's foot (OD42 3); the bell's level icon, 16 px, wherever the bell counts (here it
   * counts nothing, so the alerts test reads the icon at the laptop's width; R2's fixed width assumes the icon and a
   * two-digit count, so none only adds room); every part but the exercise, the spacer and the message rate, which yield,
   * marked fixed and neither growing nor shrinking; the exercise at least 80 px or whole, and when cut taking all the room
   * left (read from its natural width, never its clipped one, it widens again with the strip) and exactly as wide as its cap,
   * which is set: a reading too small or stale leaves the cap wide and flex squeezes the exercise under it, which the strip
   * alone would never show (Task 7 review m-1); gone from the row (OD42 3) only where the room left, its own gap with it,
   * is less than its width, and then visually hidden; the message rate folded below 1500 px, and at 1500 px and over only
   * where the exercise would stand under its floor with it shown (R2), out of the row with no gap left for it; its measuring
   * twin never shown, and as wide as the rate where the rate shows (m-4); nothing past the strip's edge. The Mesh readout (M2a
   * Task 8): its three twins never shown; in the form its `data-form` names, its words and width that form's twin's (no part
   * but the exercise narrower than its form), neither growing nor shrinking; short of its full form only with the rate
   * folded, and only where its fuller form would leave the exercise under its floor (each width shows the most that fits).
   */
  const r2 = (width: number) =>
    strip.evaluate((el, w) => {
      const rect = (sel: string) => el.querySelector(sel)!.getBoundingClientRect();
      const exercise = el.querySelector<HTMLElement>('.exercise')!;
      const form = exercise.dataset.form;
      const gone = form === 'gone';
      const extent = document.createRange();
      extent.selectNodeContents(exercise);
      const natural = extent.getBoundingClientRect().width;
      const cap = exercise.style.maxWidth;
      const twin = el.querySelector('.message-rate-twin')!;
      const keys = el.querySelector('button[aria-label="Keys"]') !== null;
      const level = el.querySelector<HTMLElement>('[data-testid="bell"] [data-testid="bell-level"]');
      const counted = el.querySelector('[data-testid="bell"] .count') !== null;
      const rateForm = el.querySelector<HTMLElement>('[data-testid="message-rate"]')!.dataset.form;
      const exercisePx = rect('.exercise').width;
      const cutPx = exercise.scrollWidth - exercise.clientWidth;
      const spacer = rect('.spacer').width;
      const gap = rect('[data-testid="bell"]').left - rect('.fleet').right;
      const yielding = ['exercise', 'spacer', 'message-rate', 'message-rate-twin', 'mesh', 'mesh-twin'];
      // The Mesh, its form, and each form's twin with the strip's gap (what R2 counts); the room the exercise has now (gone, the
      // spare less its own gap), and its floor.
      const meshEl = el.querySelector<HTMLElement>('[data-testid="mesh"]')!;
      const meshForm = meshEl.dataset.form as 'full' | 'compact' | 'icon';
      const columnGap = parseFloat(getComputedStyle(el).columnGap);
      const twinOf = (form: string) => el.querySelector<HTMLElement>(`:scope > .mesh-twin[data-form="${form}"]`)!;
      const meshPx = Object.fromEntries((['full', 'compact', 'icon'] as const).map((f) => [f, twinOf(f).getBoundingClientRect().width + columnGap])) as Record<'full' | 'compact' | 'icon', number>;
      const meshStyle = getComputedStyle(meshEl);
      const floor = Math.min(80, natural);
      const roomNow = gone ? spacer - columnGap : exercisePx + spacer;
      const rateTwinPx = twin.getBoundingClientRect().width + columnGap;
      const problems = [
        el.scrollWidth > el.clientWidth ? `the strip overflows by ${el.scrollWidth - el.clientWidth} px` : '',
        ...(
          [
            ['clock', '[data-testid="clock"]'],
            ['dtg', '[data-testid="dtg"]'],
            ['bell', '[data-testid="bell"]'],
            ['custody', '[data-testid="custody"]'],
          ] as const
        ).map(([name, sel]) => {
          const e = el.querySelector(sel)!;
          return e.scrollWidth > e.clientWidth + 0.5 ? `${name} squeezed: ${e.scrollWidth} in ${e.clientWidth} px` : '';
        }),
        keys ? 'a Keys button in the strip' : '',
        counted !== (level !== null) ? `bell-level ${level === null ? 'missing beside a count' : 'with nothing counted'}` : '',
        level !== null && level.getBoundingClientRect().width !== 16 ? `bell-level ${level.getBoundingClientRect().width} px` : '',
        ...[...el.children]
          .filter((c) => !yielding.some((y) => c.classList.contains(y)))
          .map((c) => {
            const s = getComputedStyle(c);
            return (c as HTMLElement).dataset.strip === 'fixed' && s.flexShrink === '0' && s.flexGrow === '0' ? '' : `${c.className || c.tagName} yields`;
          }),
        !gone && cutPx > 0 && exercisePx < 80 - 0.01 ? `the exercise cut to ${exercisePx} px` : '',
        !gone && cutPx > 0 && spacer > 0.5 ? `the exercise cut by ${cutPx} px with ${spacer} px spare` : '',
        !gone && cutPx > 0 && cap === '' ? 'the exercise cut with no cap' : '',
        !gone && cutPx > 0 && cap !== '' && Math.abs(exercisePx - parseFloat(cap)) > 0.5 ? `the exercise ${exercisePx} px under its cap of ${cap}` : '',
        gone && spacer >= Math.min(80, natural) + 24 - 0.5 ? `the exercise gone with ${spacer} px spare for its ${natural} px and gap` : '',
        gone !== exercise.classList.contains('visually-hidden') ? `the exercise ${form} but ${gone ? 'shown' : 'hidden'}` : '',
        // R2's fold (M2a Task 8): always below 1500 px; at 1500 px and over only where the rate shown would leave the exercise,
        // beside the full Mesh, under its floor.
        w < 1500 ? (rateForm === 'folded' ? '' : `the message rate ${rateForm} at ${w} px`) : '',
        w >= 1500 && rateForm === 'folded' && roomNow - rateTwinPx - (meshPx.full - meshPx[meshForm]) >= floor - 0.5 ? `the message rate folded at ${w} px with room for it` : '',
        rateForm === 'folded' && Math.abs(gap - 24) > 0.5 ? `the folded message rate leaves ${gap} px between the fleet and the bell` : '',
        twin.checkVisibility({ visibilityProperty: true }) ? 'the message rate twin shown' : '',
        rateForm === 'shown' && Math.abs(twin.getBoundingClientRect().width - rect('[data-testid="message-rate"]').width) > 0.5
          ? `the message rate twin ${twin.getBoundingClientRect().width} px against the rate's ${rect('[data-testid="message-rate"]').width} px`
          : '',
        // The Mesh's twins, never shown; the Mesh in its form, as wide as that form's twin and its words, never squeezed.
        [...el.querySelectorAll(':scope > .mesh-twin')].some((t) => t.checkVisibility({ visibilityProperty: true })) ? 'a Mesh twin shown' : '',
        ['full', 'compact', 'icon'].includes(meshForm) ? '' : `the Mesh's form ${meshForm}`,
        Math.abs(meshEl.getBoundingClientRect().width + columnGap - meshPx[meshForm]) > 0.5 ? `the Mesh ${meshEl.getBoundingClientRect().width} px in its ${meshForm} form, its twin ${meshPx[meshForm] - columnGap} px` : '',
        meshEl.textContent === twinOf(meshForm).textContent ? '' : `the Mesh reads "${meshEl.textContent}" in its ${meshForm} form, its twin "${twinOf(meshForm).textContent}"`,
        meshStyle.flexShrink === '0' && meshStyle.flexGrow === '0' ? '' : 'the Mesh yields',
        meshForm !== 'full' && rateForm !== 'folded' ? `the Mesh ${meshForm} with the message rate shown` : '',
        // Each width the most that fits: a Mesh short of a fuller form only where that form would leave the exercise under its
        // floor (gone, the name always leaves last, with the Mesh's icon form).
        !gone && meshForm === 'compact' && roomNow - (meshPx.full - meshPx.compact) >= floor - 0.5 ? `the Mesh compact with room for its full form` : '',
        !gone && meshForm === 'icon' && roomNow - (meshPx.compact - meshPx.icon) >= floor - 0.5 ? `the Mesh icon-only with room for its compact form` : '',
        gone && meshForm !== 'icon' ? `the exercise gone beside the Mesh's ${meshForm} form` : '',
      ].filter((p) => p !== '');
      return {
        problems,
        form,
        exercisePx,
        cutPx,
        spacer,
        rateForm,
        mesh: meshForm,
        meshPx,
        meshText: meshEl.textContent,
        bell: el.querySelector('[data-testid="bell"]')!.getAttribute('aria-label'),
      };
    }, width);
  /** Settled at `width` with R2 holding (the forms follow the strip's size within a frame or two), its reading logged. */
  const r2Read: string[] = [];
  const settled = async (width: number) => {
    await expect.poll(async () => (await r2(width)).problems, { timeout: 20_000 }).toEqual([]);
    const at = await r2(width);
    r2Read.push(`${width}: the exercise ${at.form === 'gone' ? 'gone' : `${at.exercisePx.toFixed(1)} px, ${at.cutPx > 0 ? `cut by ${at.cutPx} px` : 'whole'}`}, the rate ${at.rateForm}, the Mesh ${at.mesh}, ${at.spacer.toFixed(1)} px spare`);
    return at;
  };
  // S10's order, the Mesh readout (M2a) between the custody summary and the fleet.
  const S10 = ['brand', 'exercise', 'clock', 'dtg', 'rate', 'chip', 'custody', 'mesh', 'fleet', 'bell'];
  const DTG_TYPE = { family: '"IBM Plex Mono"', size: '13px', ink: '--muted' };
  const FULL = 'Valley Watch · Valley of Fire, NV';
  /**
   * The exercise name as a screen reader meets the strip (Task 12b review M9), from its ARIA snapshot (the strip's name and
   * the words in it): how often the full name is heard, and how often the scenario's own name, which the full name holds.
   * Once each: the full name once, and the scenario's name nowhere else.
   */
  const heard = async (full: string) => {
    const snap = await strip.ariaSnapshot();
    return { full: snap.split(full).length - 1, scenario: snap.split(full.split(' · ')[0]).length - 1 };
  };
  // Below 720 px tall the event strip folds all its lanes into one 12 px strip (C10), and the timeline, the strip, the
  // slider and the notice line in it, still fits its 56 px.
  const lanesCanvas = page.getByTestId('event-strip');
  await expect(lanesCanvas).toHaveAttribute('data-lanes', '1');
  await expect(lanesCanvas).toHaveAttribute('data-draws', /^[1-9]\d*$/);
  const band = () =>
    page.evaluate(() => {
      const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
      const [timeline, strip, note] = [box('.timeline'), box('[data-testid="event-strip"]'), box('[data-testid="jump-notice"]')];
      return { timeline: timeline.height, strip: strip.height, inside: strip.top >= timeline.top && note.bottom <= timeline.bottom };
    });
  expect(await band()).toEqual({ timeline: 56, strip: 12, inside: true });
  const foldedDraws = Number(await lanesCanvas.getAttribute('data-draws'));
  await expect(dtgShown).toBeVisible();
  const atShort = await settled(1366);
  const short = await fit();
  expect(short).toMatchObject({ type: DTG_TYPE, order: S10, outside: [], hidden: [], past: [], cut: false, dtgCut: false });
  // The Mesh readout (M2a Task 8): Valley Watch's own MESH row, every drone heard and no group out, so its full and compact
  // forms read the same words and are as wide; the icon form is the glyph alone. Full here.
  expect([atShort.mesh, atShort.meshText, Math.abs(atShort.meshPx.full - atShort.meshPx.compact) < 0.01, atShort.meshPx.icon < atShort.meshPx.full], 'premise: Mesh 50/50, its full and compact forms one width').toEqual(['full', 'Mesh 50/50', true, true]);
  // Compact, the strip shows the scenario's name alone: the strip's own name carries the full name, the short words are not
  // read again.
  expect(await heard(FULL)).toEqual({ full: 1, scenario: 1 });
  await page.getByRole('button', { name: 'Keys' }).click();
  await expect(page.getByTestId('keys')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('keys')).toHaveCount(0);
  // The laptop's taller screen: all lanes return, including Exercise. The canvas and its backing pixels
  // use the same derived height; the timeline keeps its strip and notice wholly inside the band.
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(lanesCanvas).toHaveAttribute('data-lanes', String(LANES.length));
  await expect.poll(async () => Number(await lanesCanvas.getAttribute('data-draws'))).toBeGreaterThan(foldedDraws);
  const laneHeight = stripHeightPx(LANES.length);
  expect(await band()).toEqual({ timeline: FRAME.timelinePx, strip: laneHeight, inside: true });
  expect(await lanesCanvas.evaluate((c, h) => (c as HTMLCanvasElement).height === Math.round(h * (window.devicePixelRatio || 1)), laneHeight)).toBe(true);
  await expect(dtgShown).toHaveText(/^\d{6}Z$/);
  await expect(dtgShown).toBeVisible();
  await settled(1366);
  const tall = await fit();
  expect(tall).toMatchObject({ type: DTG_TYPE, order: S10, outside: [], hidden: [], past: [], cut: false, dtgCut: false });
  console.log(`the laptop's strip: ${short.slack} px to spare at 1366 × 630, ${tall.slack} px at 1366 × 768; the bell: ${atShort.bell}`);
  // At 1600 px: the scenario and its place, and the rate in the strip again.
  await page.setViewportSize({ width: 1600, height: 900 });
  await expect(exercise).toHaveText('Valley Watch · Valley of Fire, NV');
  await expect.poll(async () => (await rate.boundingBox())!.width).toBeGreaterThan(40);
  await expect(strip.locator('.fleet')).not.toHaveAttribute('title', /msg\/s·drone/);
  // The full DTG in the strip, the very words its tooltip leads with: read together, so a minute's turn falls on neither.
  await expect(dtgShown).toHaveText(/^\d{6}Z [A-Z]{3} \d\d$/);
  const [full, title] = await dtgShown.evaluate((el) => [el.textContent!, el.getAttribute('title')!]);
  expect(title.startsWith(`${full}: the Zulu date-time group of the playhead. The session began `)).toBe(true);
  // Whole here; the full layout first cuts the exercise where the strip loses what is spare: R2's 1,581 px with its bell (a
  // level icon and a two-digit count), lower with this state's, which counts nothing (Task 7 review m-5), and 52 px lower
  // again since the keys button went to the rail's foot (OD42 3), 1,490.1 px; the Mesh's full form and its gap, here
  // `Mesh 50/50`'s 70.7 + 24 px, put it back within the full layout, at about 1,584.8 px (M2a Task 8).
  const at1600 = await settled(1600);
  const firstCut = 1600 - at1600.spacer;
  // S10's tail, the message rate shown again between the fleet and the bell, the bell last (Task 5 review m-5; Task 7; the
  // keys at the rail's foot since OD42 3); S10's own order where R2 folds the rate.
  const WIDE = [...S10.slice(0, -1), 'message rate', 'bell'];
  const orderOf = (at: { rateForm: string | undefined; form: string | undefined }) => (at.rateForm === 'shown' ? WIDE : S10).filter((p) => at.form !== 'gone' || p !== 'exercise');
  expect(await fit()).toMatchObject({ type: DTG_TYPE, order: orderOf(at1600), outside: [], hidden: [], past: [], gone: false, cut: at1600.form === 'cut', dtgCut: false });
  expect(firstCut, "premise: Valley Watch's first cut, with the Mesh, within the full layout and under 1600 px").toBeGreaterThan(1500);
  expect(firstCut).toBeLessThan(1600);
  // The full name in the strip's words, read there once.
  expect(await heard(FULL)).toEqual({ full: 1, scenario: 1 });
  // At 1500 px, the narrowest width with the full DTG and the message rate, in replay and short of custody, the widest
  // breakdown (`1 unheld · 1 untracked`): 6 px were spare before the bell (Task 5 review) with the keys button in the
  // strip. The bell, T+, the DTG and the chip still fit and show whole, in S10's order, and nothing passes the strip's edge;
  // the Mesh's full form, with the keys button gone to the rail, leaves the exercise cut here, under its first cut, in the
  // forms R2 gives (the slack and the cut are logged).
  await page.setViewportSize({ width: 1500, height: 900 });
  await expect(dtgShown).toHaveText(/^\d{6}Z [A-Z]{3} \d\d$/);
  const at1500 = await settled(1500);
  const replay = await fit();
  expect(at1500.form, 'the exercise cut under its first cut').toBe('cut');
  expect(replay).toMatchObject({ type: DTG_TYPE, order: orderOf(at1500), outside: [], hidden: [], past: [], gone: false, cut: true, dtgCut: false });
  await expect(exercise).toHaveAttribute('title', 'Valley Watch · Valley of Fire, NV');
  const bell = await page.getByTestId('bell').evaluate((el) => `${Math.round(el.getBoundingClientRect().width)} px, ${el.getAttribute('aria-label')}`);
  console.log(`the strip at 1500 × 900 in replay: ${replay.slack} px to spare; the exercise ${replay.cut ? `cut by ${replay.cutPx} px` : 'whole'}; the bell ${bell}`);
  // Below 1500 px the scenario's own name, Valley Watch at 74.9 px, under the 80 px floor, is its own threshold: it stands
  // whole, or leaves the strip (OD42 3), never cut. Where the compact strip runs out of what was spare at 1366 px, the Mesh
  // gives way first, to its icon form (its compact one as wide as its full here); the name leaves where even the icon form
  // would leave it under its floor, the difference between the two forms lower (M2a Task 8).
  const firstIcon = 1366 - atShort.spacer;
  const firstGone = firstIcon - (atShort.meshPx.full - atShort.meshPx.icon);
  // Either side of where the Mesh takes its icon form: full 1 px over, icon-only 1 px under, the name whole at both.
  for (const [width, mesh] of [
    [Math.ceil(firstIcon) + 1, 'full'],
    [Math.floor(firstIcon) - 1, 'icon'],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    const at = await settled(width);
    expect([at.mesh, at.form], `the Mesh and the name at ${width} px`).toEqual([mesh, 'whole']);
    expect(await fit()).toMatchObject({ type: DTG_TYPE, order: S10, outside: [], hidden: [], past: [], gone: false, cut: false, dtgCut: false });
  }
  // The words change with no resize, 2 px under that width (Task 7 review m-1): at T+04:20 the name is gone; at T+04:19 the
  // breakdown is `1 untracked`, so the strip's words are narrower and the name comes back whole; back at T+04:20 it leaves
  // again. The chip keeps its words. Each settles to a reading of its own words, never the last one's.
  const under = Math.floor(firstGone) - 2;
  await page.setViewportSize({ width: under, height: 900 });
  for (const [tick, words, form] of [
    [2600, '1 unheld · 1 untracked', 'gone'],
    [2590, '1 untracked', 'whole'],
    [2600, '1 unheld · 1 untracked', 'gone'],
  ] as const) {
    await page.evaluate((t) => window.__skeinStore.getState().seek(t), tick);
    await page.waitForFunction((t) => window.__skeinStore.getState().landed === t, tick, { timeout: 20_000 });
    if (tick === 2600) await unholdT010(tick);
    await expect(page.getByTestId('custody-breakdown')).toHaveText(words);
    await expect(page.getByTestId('time-chip')).toHaveText(/^REPLAY · head T\+04:21$/);
    expect((await settled(under)).form, `the exercise at ${under} px at tick ${tick}`).toBe(form);
  }
  // Gone, the strip reads its name still, once, and SKEIN's tooltip names it; the parts left keep S10's order.
  await expect(strip).toHaveAttribute('aria-label', 'Valley Watch · Valley of Fire, NV');
  expect(await heard(FULL)).toEqual({ full: 1, scenario: 1 });
  await expect(strip.locator('.brand')).toHaveAttribute('title', 'Valley Watch · Valley of Fire, NV');
  expect(await fit()).toMatchObject({ type: DTG_TYPE, order: S10.filter((p) => p !== 'exercise'), outside: [], hidden: [], past: [], gone: true, cut: false, dtgCut: false });
  // Either side of where it leaves: gone 2 px under (above), whole 1 px over, read from its natural width. Then 1499 px, the
  // compact layout's widest, the rate folded.
  await page.setViewportSize({ width: Math.ceil(firstGone) + 1, height: 900 });
  expect((await settled(Math.ceil(firstGone) + 1)).form).toBe('whole');
  expect(await fit()).toMatchObject({ type: DTG_TYPE, order: S10, outside: [], hidden: [], past: [], gone: false, cut: false, dtgCut: false });
  await page.setViewportSize({ width: 1499, height: 900 });
  await expect(dtgShown).toHaveText(/^\d{6}Z$/);
  await expect(exercise).toHaveText('Valley Watch');
  await settled(1499);
  expect(await fit()).toMatchObject({ type: DTG_TYPE, order: S10, outside: [], hidden: [], past: [], gone: false, cut: false, dtgCut: false });
  await expect(strip.locator('.fleet')).toHaveAttribute('title', / · (—|\d+\.\d) msg\/s·drone: /);
  console.log(
    `the strip under R2 in its reference state, the full layout's first cut below ${firstCut.toFixed(1)} px, the Mesh icon-only below ${firstIcon.toFixed(1)} px, the name gone below ${firstGone.toFixed(1)} px; the Mesh's forms ${JSON.stringify(atShort.meshPx)} px with their gap: ${r2Read.join('; ')}`,
  );
  // Folded again with the log to T+04:21, every mark's button stands in the one 12 px lane, its focus ring on the strip,
  // never below it on the slider (C10; Task 10 review R11).
  await page.setViewportSize({ width: 1366, height: 630 });
  await expect(lanesCanvas).toHaveAttribute('data-lanes', '1');
  const folded = await page.evaluate(() => window.__skeinStore.getState().events as SimEvent[]);
  const foldedButtons = await page
    .getByRole('toolbar', { name: 'Events' })
    .getByRole('button')
    .evaluateAll((els) => els.map((el) => ({ tick: Number((el as HTMLElement).dataset.tick), top: (el as HTMLElement).offsetTop, height: (el as HTMLElement).offsetHeight })));
  const foldedBox = (tick: number) => laneBox(markOf(folded.find((e) => e.tick === tick && markOf(e) !== null)!)!, 1, 12);
  expect(new Set(foldedButtons.map((b) => LANE_OF[markOf(folded.find((e) => e.tick === b.tick && markOf(e) !== null)!)!])), 'premise: Tracks and Custody marks').toEqual(new Set(['tracks', 'custody']));
  expect(foldedButtons.map((b) => [b.tick, b.top, b.height])).toEqual(foldedButtons.map((b) => [b.tick, foldedBox(b.tick).top, foldedBox(b.tick).height]));
  // Where the name is cut (Task 12b review I2): Valley Watch (radio), whose full name is 41.5 px longer, in the same replay,
  // T+04:20 replayed from T+04:21, short of custody by the widest breakdown. Its full layout first cuts it within the full
  // layout, so at 1500 px it stands cut behind its ellipsis, and every cut check of R2's reading (`r2`) reads it: at least its
  // floor, no width spare while cut, its cap set and exactly the width it shows (Task 7 review m-1). SKEIN's tooltip names
  // it: the strip's words hold the full name here, so only the cut says it is not shown whole. Read from 1700 px: the Mesh's
  // full form (`Mesh 50/50` here too) moves its first cut from about 1,531.6 px to about 1,626.3 px (M2a Task 8).
  const RADIO = 'Valley Watch (radio) · Valley of Fire, NV';
  await page.setViewportSize({ width: 1700, height: 900 });
  await page.goto('/?scenario=/valley-watch-radio.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().curr !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(2610);
    await s.seek(2600);
  });
  await expect(page.getByTestId('time-chip')).toHaveText(/^REPLAY · head T\+04:21$/);
  await unholdT010(2600);
  await expect(page.getByTestId('custody-breakdown')).toHaveText('1 unheld · 1 untracked');
  await expect(exercise).toHaveText(RADIO);
  const at1700 = await settled(1700);
  const radioCut = 1700 - at1700.spacer;
  expect(await fit()).toMatchObject({ type: DTG_TYPE, order: orderOf(at1700), outside: [], hidden: [], past: [], gone: false, cut: false, dtgCut: false });
  expect(radioCut, 'the exercise first cut within the full layout').toBeGreaterThan(1503);
  expect(radioCut).toBeLessThan(1697);
  await page.setViewportSize({ width: 1500, height: 900 });
  const cutAt = await settled(1500);
  expect([cutAt.form, cutAt.cutPx > 0], 'premise: the name cut at 1500 px').toEqual(['cut', true]);
  expect(await fit()).toMatchObject({ type: DTG_TYPE, order: orderOf(cutAt), outside: [], hidden: [], past: [], gone: false, cut: true, dtgCut: false });
  await expect(strip.locator('.brand')).toHaveAttribute('title', RADIO);
  await expect(exercise).toHaveAttribute('title', RADIO);
  expect(await heard(RADIO)).toEqual({ full: 1, scenario: 1 });
  // Either side of where it is first cut: cut 2 px under it, whole 1 px over it, the name widening with the strip (its
  // natural width read, not its clipped one), the message rate shown throughout.
  for (const [width, cut] of [
    [Math.floor(radioCut) - 2, true],
    [Math.ceil(radioCut) + 1, false],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    const at = await settled(width);
    expect([at.form, at.rateForm], `the name and the rate at ${width} px`).toEqual([cut ? 'cut' : 'whole', 'shown']);
    expect(await fit()).toMatchObject({ type: DTG_TYPE, order: WIDE, outside: [], hidden: [], past: [], gone: false, cut, dtgCut: false });
  }
  console.log(`Valley Watch (radio) in the same replay: cut to ${cutAt.exercisePx.toFixed(1)} px at 1500 px, first cut below ${radioCut.toFixed(1)} px; ${r2Read.slice(-4).join('; ')}`);
});

test("the strip at 1280 × 720 (a 1920 × 1080 laptop at 150 %): no exercise stub under its floor, SKEIN's tooltip naming the exercise, the strip named by it, the name read once (Task 12b review M9), nothing in its padding; the Keys button at the rail's foot at every width, its name, title and ? key as before, the rail's arrows reaching it, opening the keys list and taking the focus back; at 1366 × 630 every rail button inside the rail and hit at its centre (OD42 3; design §3.1); the Mesh readout in the strip, its twins never in the padding (M2a Task 8)", async ({ page }) => {
  // A load, a seek, three widths and the keys list opened three times: 11.4, 11.5 and 11.4 s over three runs on one worker,
  // the machine at about 50 % CPU from other sessions. Task 12b's fix round reads the strip's ARIA snapshot once: 18.5, 22.5
  // and 35.9 s over three runs on one worker, the machine at 81–93 % CPU from other sessions, so 35.9 s × 5.5 × 1.6 = 316 s.
  // M2a Task 8 waits for the Mesh readout in the strip and reads its form: 9.7 s alone; 28.5, 16.3 and 16.0 s over three runs
  // on one worker beside a second browser running the smoke suite (the QoS watcher on), the loaded rule, so
  // 28.5 s × 5.5 × 1.6 = 251 s.
  test.setTimeout(onCi(ciTimeout(28_500)));
  const poll = { timeout: 20_000 };
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3100);
  });
  const strip = page.locator('.status-strip');
  const full = 'Valley Watch · Valley of Fire, NV';
  /**
   * The strip in one read: the exercise whole, cut (and how wide) or gone from the row (visually hidden, still read out);
   * SKEIN's tooltip; the strip's accessible name; every part shown that reaches into the strip's padding (the measuring
   * twins, the message rate's and the Mesh's, are never shown); any Keys button left in it; the Mesh readout's form (M2a
   * Task 8), none before its words come.
   */
  const read = () =>
    strip.evaluate((el) => {
      const ex = el.querySelector<HTMLElement>('.exercise')!;
      const [box, cs] = [el.getBoundingClientRect(), getComputedStyle(el)];
      const [left, right] = [box.left + parseFloat(cs.paddingLeft), box.right - parseFloat(cs.paddingRight)];
      const gone = ex.classList.contains('visually-hidden');
      return {
        exercise: gone ? 'gone' : ex.scrollWidth > ex.clientWidth ? 'cut' : 'whole',
        exercisePx: Math.round(ex.getBoundingClientRect().width * 10) / 10,
        mesh: el.querySelector<HTMLElement>('[data-testid="mesh"]')?.dataset.form ?? null,
        brandTitle: el.querySelector('.brand')!.getAttribute('title'),
        name: el.getAttribute('aria-label'),
        padding: [...el.children]
          .filter((c) => !c.classList.contains('visually-hidden') && !c.classList.contains('message-rate-twin') && !c.classList.contains('mesh-twin'))
          .filter((c) => {
            const r = c.getBoundingClientRect();
            return r.width > 0 && (r.left < left - 0.5 || r.right > right + 0.5);
          })
          .map((c) => c.className || c.tagName),
        keysInStrip: el.querySelector('[aria-label="Keys"]') !== null,
      };
    });
  // Settled: the strip's forms follow its size within a frame or two, and its words the sample after the landing, the Mesh's
  // among them: read once it stands in the strip, whatever the runner's pace.
  await framesSettled(page);
  await expect.poll(async () => (await read()).mesh, poll).not.toBeNull();
  const at1280 = await read();
  expect(at1280).toMatchObject({ brandTitle: full, name: full, padding: [], keysInStrip: false });
  // The Mesh in the strip in one of its forms; beside the name gone, its last, the icon form (R2; OD42 3).
  expect(['full', 'compact', 'icon']).toContain(at1280.mesh);
  if (at1280.exercise === 'gone') expect(at1280.mesh).toBe('icon');
  // A screen reader meets the name once, in full: the strip's name, the short words not read again (Task 12b review M9).
  const snap = await strip.ariaSnapshot();
  expect([snap.split(full).length - 1, snap.split('Valley Watch').length - 1]).toEqual([1, 1]);
  // No stub: whole, cut no narrower than its 80 px floor, or gone.
  expect(at1280.exercise === 'cut' ? at1280.exercisePx >= 80 : true, `the exercise ${at1280.exercise} at ${at1280.exercisePx} px`).toBe(true);
  console.log(`the strip at 1280 × 720: the exercise ${at1280.exercise}, ${at1280.exercisePx} px; the Mesh ${at1280.mesh}`);
  const rail = page.getByRole('navigation', { name: 'Tools' });
  const keys = rail.getByRole('button', { name: 'Keys', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  /** The rail's buttons in order, the last one's gap to the rail's foot, and those not inside the rail or not hit at their centre. */
  const railRead = () =>
    page.locator('.tool-rail').evaluate((nav) => {
      const box = nav.getBoundingClientRect();
      const buttons = [...nav.querySelectorAll<HTMLElement>('button')];
      const last = buttons[buttons.length - 1].getBoundingClientRect();
      return {
        last: buttons[buttons.length - 1].getAttribute('aria-label'),
        foot: Math.round(box.bottom - parseFloat(getComputedStyle(nav).paddingBottom) - last.bottom),
        unreachable: buttons
          .filter((b) => {
            const r = b.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return r.top < box.top || r.bottom > box.bottom || hit === null || !b.contains(hit);
          })
          .map((b) => b.getAttribute('aria-label')),
      };
    });
  expect(await railRead()).toEqual({ last: 'Keys', foot: 0, unreachable: [] });
  await expect(keys).toHaveAttribute('title', 'Keyboard shortcuts (?)');
  // The rail's arrows reach it: End from the first button.
  await rail.getByRole('button').first().focus();
  await page.keyboard.press('End');
  await expect(keys).toBeFocused();
  // Enter opens the list; Esc closes it and the focus comes back to the button.
  await page.keyboard.press('Enter');
  await expect(dialog).toBeFocused(poll);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(keys).toBeFocused();
  // A click opens it; `?` closes it, the focus back on the button as well.
  await keys.click();
  await expect(dialog).toBeVisible(poll);
  await page.keyboard.press('?');
  await expect(dialog).toHaveCount(0);
  await expect(keys).toBeFocused();
  // At every width: the 1600 desktop and the 1366 × 630 laptop, where the rail is shortest.
  for (const [width, height] of [
    [1600, 900],
    [1366, 630],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(railRead, poll).toEqual({ last: 'Keys', foot: 0, unreachable: [] });
    expect((await read()).keysInStrip).toBe(false);
  }
  // `?` opens it from the page as before.
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('?');
  await expect(dialog).toBeVisible(poll);
});

/** A box on the stage, px: x0, y0, x1, y1. */
type StageBox = readonly [number, number, number, number];

/** Whether (x, y) is inside the outline by the even–odd rule: the test's own reading of an outline, not the label layer's. */
function insideOutline(xy: readonly (readonly [number, number])[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = xy.length - 1; i < xy.length; j = i++) {
    const [xi, yi] = xy[i];
    const [xj, yj] = xy[j];
    if (yi > y !== yj > y && x < xi + ((y - yi) * (xj - xi)) / (yj - yi)) inside = !inside;
  }
  return inside;
}

/** Whether the segment (ax, ay)–(bx, by) meets the closed box: Liang–Barsky's clip, written here for the test. */
function segmentMeetsBox(ax: number, ay: number, bx: number, by: number, [x0, y0, x1, y1]: StageBox): boolean {
  const [dx, dy] = [bx - ax, by - ay];
  let [t0, t1] = [0, 1];
  for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return false;
  }
  return true;
}

/**
 * What is wrong with the solver's record of one area's label (`window.__skeinLabelPlaces`), read against things the record
 * does not decide: the candidate rule and the frame's geometry (the review of v0.3.2, finding 7). Empty where it stands.
 *
 * The places. An area's label is offered the eight slots about its vertex mean, and by each of `points` points along its
 * outline one near and one far place just inside it and one near and one far just outside (`addAreaLabels`; `SLOTS`,
 * `FAR_SLOT` and `MAX_LABEL_ALTS` are the solver's own). A record with fewer was made from a smaller set, and "no place
 * among them" would say less than it seems to.
 *
 * The refusals. Each reason the record gives for a place is checked against the frame, by arithmetic written here:
 * `in a neighbour`, some other area's outline holds the box's centre or one of its corners; `not wholly inside its
 * outline`, the box's centre lies outside its own outline or a side of the outline comes within `STRICT_PX` of the box;
 * `symbol`, the box, or its leader's where the leader is what was refused, overlaps a symbol as drawn (`drawn`: every
 * visible mark's own extents about where it stands, from `window.__skeinMarks`, not the solver's obstacles). And no place is
 * refused by the layer's mask for no reason at all (`not allowed`).
 */
function recordProblems(r: LabelRead, points: number, drawn: readonly StageBox[]): string[] {
  const problems: string[] = [];
  const name = r.text.split(' · ')[0];
  const expected = Math.min(points, MAX_LABEL_ALTS >> 1);
  // Its places, as a list of what stands where: the own anchor's eight slots, then each side of each point, near and far.
  const listed = r.places.map((p) => `${p.by} ${p.point} ${p.far ? 'far' : 'near'}${p.by === 'own' ? ` ${p.slot}` : ''}`).sort();
  const rule = [
    ...Array.from({ length: SLOTS }, (_, slot) => `own -1 ${slot >= FAR_SLOT ? 'far' : 'near'} ${slot}`),
    ...['inside', 'outside'].flatMap((by) => Array.from({ length: expected }, (_, t) => [`${by} ${t} near`, `${by} ${t} far`]).flat()),
  ].sort();
  if (JSON.stringify(listed) !== JSON.stringify(rule)) problems.push(`${name}: ${r.places.length} places in the record, ${SLOTS + 4 * expected} by the candidate rule (${SLOTS} about its vertex mean and 4 by each of ${expected} points)`);
  if (r.area < 0 || r.outlines.length <= r.area) return [...problems, `${name}: the record names no area or no outline for it`];
  const own = r.outlines[r.area];
  const overlaps = (a: StageBox, b: StageBox, slack: number) => a[0] < b[2] + slack && a[2] > b[0] - slack && a[1] < b[3] + slack && a[3] > b[1] - slack;
  for (const p of r.places) {
    const where = `${name}: the place ${p.by} ${p.point} slot ${p.slot}`;
    const [x0, y0, x1, y1] = p.box;
    const corners: [number, number][] = [[(x0 + x1) / 2, (y0 + y1) / 2], [x0, y0], [x1, y0], [x0, y1], [x1, y1]];
    if (p.refused === 'not allowed') problems.push(`${where} is refused by its mask for no reason the rule gives`);
    else if (p.refused === 'in a neighbour') {
      const holds = r.outlines.some((o, k) => k !== r.area && o.shown && corners.some(([x, y]) => insideOutline(o.xy, x, y)));
      if (!holds) problems.push(`${where} is said to stand in a neighbour, and no other area's outline holds its centre or a corner`);
    } else if (p.refused === 'not wholly inside its outline') {
      const grown: StageBox = [x0 - STRICT_PX, y0 - STRICT_PX, x1 + STRICT_PX, y1 + STRICT_PX];
      const crossed = own.xy.some(([ax, ay], q) => segmentMeetsBox(ax, ay, ...own.xy[(q + 1) % own.xy.length], grown));
      if (own.shown && insideOutline(own.xy, corners[0][0], corners[0][1]) && !crossed) problems.push(`${where} is said not to lie wholly inside its outline, and it does`);
    } else if (p.refused === 'symbol') {
      const tried = p.leader ? p.lead : p.box;
      // Half a pixel of slack: the solver holds a symbol's box as float32.
      if (tried === null || !drawn.some((d) => overlaps(tried, d, 0.5))) problems.push(`${where} is said to be over a symbol (${p.blocker.replace(/\s+/g, ' ')}), and no symbol as drawn overlaps ${p.leader ? 'its leader' : 'it'}`);
    }
  }
  return problems;
}

test("where the swarm works is named, with the drones inside: at Valley Watch seed 1's T+01:00 and T+05:10, the 1600 × 900 fit, every area with three or more drones inside, as the Areas list counts them, has its label on screen reading that count, or has no place for it by design §9 rule 4, as the solver's record of the frame shows; every area label's figure is the Areas list's count for its area at the same tick, and a screen reader hears it in words (OD42 1; OD43; design §1 criterion 2)", { tag: '@heavy' }, async ({ page }) => {
  // A load, two seeks, the labels and the Areas list read at each: 14.1, 16.6 and 15.9 s over three runs on one worker, the
  // machine at about 65 % CPU from other sessions, and once 23.8 s, so 23.8 s × 5.5 × 1.6 = 210 s. With every label's
  // figure checked against the list (Task 12d A): 15.3, 16.3 and 15.3 s over three runs on one worker, within it. With the
  // label and the list sampled on every animation frame over four windows (Task 12d fix I1): 33.8, 31.8 and 33.6 s over
  // three runs on one worker, so 33.8 s × 5.5 × 1.6 = 297 s. With the View-as window sampled until its answer lands (Task
  // 12e): 34.8, 33.9 and 33.9 s, the machine shared with another worktree's sweep, so 34.8 s × 5.5 × 1.6 = 307 s. With a
  // drag's landings and figure changes timed (Task 12f): 37.9, 37.8 and 37.7 s over three runs on one worker, so 37.9 s ×
  // 5.5 × 1.6 = 334 s. With a paused seek and a drag under View as (Task 12e+12f fix round): 46.0, 47.1, 46.3 and 46.5 s over
  // four runs on one worker, so 47.1 s × 5.5 × 1.6 = 414 s. M1.5d Task 13 re-timed it by the loaded rule this file keeps (the
  // slowest run while a second browser runs the smoke suite, the QoS watcher on, × 5.5 × 1.6;
  // `docs/perf/m1-5/d-measurements.md`, "The final figures"): 53.4, 52.6 and 54.9 s, then 51.2, 50.9 and 47.8 s, two batches
  // of three runs on one worker, so the slowest of the six, 54.9 s × 5.5 × 1.6 = 483 s; the quiet runs above set nothing.
  // With its two drags at a 4 s figure clock, each until two or three figures change (PR #10's CI fix): 59.5, 59.8 and 59.4 s
  // over three runs on one worker, quiet, and 157.7, 157.1 and 153.8 s with the test run on one efficiency core, the
  // browser's GPU process with it; re-timed by the same loaded rule: 67.6, 66.6 and 64.1 s, then 82.6, 63.9 and 65.0 s, two
  // batches of three runs on one worker, so the slowest of the six, 82.6 s × 5.5 × 1.6 = 727 s.
  test.setTimeout(onCi(ciTimeout(82_600)));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const missing: Record<string, string[]> = {};
  const wrong: Record<string, string[]> = {};
  const unfounded: Record<string, string[]> = {};
  // T+05:10 first, so the sampling below starts from T+01:00 where this leaves the run.
  for (const tick of [3100, 600]) {
    await page.evaluate((t) => window.__skeinStore.getState().seek(t), tick);
    await page.waitForFunction((t) => window.__skeinStore.getState().landed === t, tick, { timeout: 20_000 });
    await framesSettled(page);
    // The area labels shown, read as the visitor sees the scene, with the Tracks list open: the words on screen (line 1's
    // own text), and what a screen reader hears, those and the unseen words after them.
    const labels = await page.evaluate(
      ({ start, span }) =>
        [...document.querySelectorAll<HTMLElement>('.label:not([hidden])')]
          .filter((el) => Number(el.dataset.key) >= start && Number(el.dataset.key) < start + span)
          .map((el) => ({ shown: el.querySelector('.l1')?.firstChild?.textContent ?? '', heard: el.textContent ?? '' })),
      { start: KEY.area, span: KEY_SPAN },
    );
    // The solver's own record of the same frame for every area's label, in the stage's order (`window.__skeinLabelPlaces`, a
    // reading for the tests): each place the label could have stood in and what refused it.
    const records = await page.evaluate((start) => {
      const read = (window as unknown as { __skeinLabelPlaces(key: number): LabelRead | null }).__skeinLabelPlaces;
      return window.__skeinAreas.anchors.map((_, k) => read(start + k));
    }, KEY.area);
    // The record is the solver's word, and the allowance below rests on it, so the word is held to what the record does
    // not decide (`recordProblems`): every area's record, named or not, has the places the candidate rule gives it, from
    // the points along its outline as the stage publishes them, and each reason it gives for a refusal is one the frame's
    // own geometry bears out, the symbols read where they are drawn. Nothing is selected, so no symbol wears a ring.
    const offered = await page.evaluate(() => window.__skeinAreas.anchors.map((a) => a.along.length / 4));
    const drawn = await page.evaluate((extents) => {
      const m = window.__skeinMarks;
      const boxes: [number, number, number, number][] = [];
      for (let i = 0; i < m.count; i++) {
        if (!m.visible[i]) continue;
        const e = m.cell[i] * 4;
        boxes.push([m.x[i] + extents[e], m.y[i] + extents[e + 1], m.x[i] + extents[e + 2], m.y[i] + extents[e + 3]]);
      }
      return boxes;
    }, Array.from(EXTENTS));
    expect([await page.evaluate(() => window.__skeinStore.getState().selection), records.every((r) => r !== null), offered.every((n) => Number.isInteger(n) && n > 0)], `tick ${tick}`).toEqual([null, true, true]);
    unfounded[tick] = records.flatMap((r, k) => (r === null ? [] : recordProblems(r, offered[k], drawn)));
    // Every area's count as the Areas list shows it (`44 inside`), as `d-five-seconds.json` reads it.
    await page.evaluate(() => window.__skeinStore.getState().setListPanel('areas'));
    const rows = page.locator('.list-slot[data-panel="areas"] .list-row');
    await expect(rows.first()).toBeVisible();
    const counts = await rows.evaluateAll((els) => els.map((el) => ({ name: el.querySelector('.name')?.textContent ?? '', aside: el.querySelector('.aside')?.textContent ?? '' })));
    await page.evaluate(() => window.__skeinStore.getState().setListPanel('tracks'));
    const inside = new Map(counts.map((r) => [r.name, Number(/^(\d+) inside$/.exec(r.aside)?.[1] ?? NaN)]));
    const swarm = counts.filter((r) => (inside.get(r.name) ?? 0) >= 3).map((r) => r.name);
    expect(swarm.length, `areas with three or more drones inside at tick ${tick}`).toBeGreaterThan(0);
    // Where the swarm works: named, with its count (`Highway corridor · P2 · 44`).
    const unnamed = swarm.filter((name) =>
      labels.every((l) => {
        const parts = l.shown.split(' · ');
        return parts.length !== 3 || parts[0] !== name || !/^P[12]$/.test(parts[1]) || parts[2] !== String(inside.get(name));
      }),
    );
    // Or left unnamed as design §9 rule 4 allows, and no otherwise (the lead's ruling, 2026-11-28): the frame holds the
    // area's label, written with the list's count, and the solver's record shows no place for it. Every place it could
    // have stood in is refused, the far places with their leaders among them, each for a reason the rule gives: no place of
    // its own (in a neighbour; just inside, where its box does not fit; off the stage or under its chrome; over a symbol,
    // which no label under an alert's rank may cover), or a label, or a label's leader, placed before it at a higher rank.
    // An area the solver could have named and did not has a free place in the record, and is missing. On the default run
    // since v0.3.2 that is Junction watch at T+05:10: three drones inside an outline 70 px across, narrower than its label.
    const outranked = (r: LabelRead) =>
      r.places.every(
        (p) =>
          p.refused !== null &&
          (['in a neighbour', 'not wholly inside its outline', 'point off the stage', 'off the stage', 'chrome', 'symbol'].includes(p.refused) || ((p.refused === 'label' || p.refused === 'leader') && p.rank !== null && p.rank > r.priority)),
      );
    const noPlace = unnamed.filter((name) => {
      const r = records.find((x) => x !== null && new RegExp(`^${name} · P[12] · ${inside.get(name)}$`).test(x.text));
      return r !== undefined && r !== null && !r.shown && r.places.length > 0 && outranked(r);
    });
    missing[tick] = unnamed.filter((name) => !noPlace.includes(name));
    // The swarm is named somewhere on every frame read: the allowance never empties the map of its areas.
    expect(swarm.length - unnamed.length, `areas with three or more drones inside named on the map at tick ${tick}`).toBeGreaterThan(0);
    for (const name of noPlace) {
      const r = records.find((x) => x !== null && x.text.startsWith(`${name} · `))!;
      const held = new Map<string, number>();
      for (const q of r.places) {
        const what = `${q.refused}${q.leader ? ' (its leader)' : ''}${q.blocker === '' ? '' : `: ${q.blocker.replace(/\s+/g, ' ')}${q.rank === null ? '' : `, rank ${q.rank}`}`}`;
        held.set(what, (held.get(what) ?? 0) + 1);
      }
      const description = `tick ${tick}: "${r.text}" (rank ${r.priority}) has no place among ${r.places.length}: ${[...held].map(([what, n]) => `${n} × ${what}`).join('; ')}`;
      test.info().annotations.push({ type: 'an area left unnamed by rule 4', description });
      console.log(description);
    }
    // Every label: its name, priority (or pending) and figure, the figure the list's count for that area, heard in words.
    wrong[tick] = labels.flatMap(({ shown, heard }) => {
      const m = /^(.+) · (P1|P2|pending) · (\d+)$/.exec(shown);
      if (!m) return [`"${shown}": not name · priority · figure`];
      const [, name, , figure] = m;
      const problems: string[] = [];
      if (Number(figure) !== inside.get(name)) problems.push(`"${shown}": the Areas list counts ${inside.get(name)} inside`);
      if (heard !== `${shown} drone${figure === '1' ? '' : 's'} inside`) problems.push(`"${shown}" heard as "${heard}"`);
      return problems;
    });
    console.log(`tick ${tick}: the swarm in ${swarm.join(', ')}; the list ${counts.map((r) => `${r.name} ${r.aside}`).join(', ')}; named ${labels.map((l) => l.shown).join(', ')}`);
    await framesSettled(page);
  }
  expect({ missing, wrong, unfounded }).toEqual({ missing: { 600: [], 3100: [] }, wrong: { 600: [], 3100: [] }, unfounded: { 600: [], 3100: [] } });
  // One figure, one clock (Task 12d fix I1): with the Areas list open, every area label and its row read the same figure and
  // the same status on every painted frame, sampled on each animation frame: playing at 4× from T+01:00, after a paused seek,
  // after a switch to View as with a drone selected, and after a watch area is sent while paused (its `· pending ·` label and
  // its row's `pending` together).
  await page.evaluate(() => window.__skeinStore.getState().setListPanel('areas'));
  await expect(page.locator('.list-slot[data-panel="areas"] .list-row').first()).toBeVisible();
  await framesSettled(page);
  type Act = { kind: 'play' } | { kind: 'seek'; tick: number; answer?: true } | { kind: 'view' } | { kind: 'send'; input: WatchInput };
  /**
   * Each animation frame for `ms` from `act`: the area labels shown (name, status, figure: '' for none yet) and the Areas list's
   * rows, and whether the canvas has drawn since `act`. A switch to View as is sampled on until a figure of 1 or more shows
   * (the viewed drone inside an area), 20 s at most, so its answer lands within the window on any runner (Task 12e); a seek
   * under View as (`answer`), for `ms` from the frame the viewed drone's answer for its tick is in the store, 20 s at most
   * before it (Task 12e+12f review I1).
   */
  const sampled = (ms: number, act: Act) =>
    page.evaluate(
      ({ ms, act, start, span }) =>
        new Promise<{ tick: number; lens: string; drawn: boolean; labels: string[][]; rows: string[][] }[]>((resolve) => {
          const out: { tick: number; lens: string; drawn: boolean; labels: string[][]; rows: string[][] }[] = [];
          const s = window.__skeinStore.getState();
          const f0 = window.__skeinRender.frames;
          if (act.kind === 'play') {
            s.setRate(40);
            s.play();
          } else if (act.kind === 'seek') void s.seek(act.tick);
          else if (act.kind === 'view') s.setLens('view');
          else void s.sendInput(act.input);
          const t0 = performance.now();
          let answeredAt = -1;
          const step = () => {
            const labels = [...document.querySelectorAll<HTMLElement>('.label:not([hidden])')]
              .filter((el) => Number(el.dataset.key) >= start && Number(el.dataset.key) < start + span)
              .map((el) => {
                const shown = el.querySelector('.l1')?.firstChild?.textContent ?? '';
                const m = /^(.+) · (P1|P2|pending)(?: · (\d+))?$/.exec(shown);
                return m ? [m[1], m[2], m[3] ?? ''] : [shown, '?', '?'];
              });
            const rows = [...document.querySelectorAll<HTMLElement>('.list-slot[data-panel="areas"] .list-row')].map((el) => {
              const aside = el.querySelector('.aside')?.textContent ?? '';
              return [el.querySelector('.name')?.textContent ?? '', el.querySelector('.status')?.textContent ?? '', aside === '' ? '' : (/^(\d+) inside$/.exec(aside)?.[1] ?? '?')];
            });
            const st = window.__skeinStore.getState();
            out.push({ tick: st.curr?.tick ?? -1, lens: `${st.lens}:${st.selection?.id ?? ''}`, drawn: window.__skeinRender.frames > f0, labels, rows });
            const elapsed = performance.now() - t0;
            if (act.kind === 'seek' && act.answer && answeredAt < 0 && st.landed === act.tick && st.viewResult?.view.tick === act.tick) answeredAt = elapsed;
            const waiting = act.kind === 'view' && !labels.some(([, , figure]) => /^[1-9]/.test(figure)) && elapsed < 20_000;
            const more = act.kind === 'seek' && act.answer ? (answeredAt < 0 ? elapsed < 20_000 : elapsed - answeredAt < ms) : elapsed < ms || waiting;
            if (more) requestAnimationFrame(step);
            else resolve(out);
          };
          requestAnimationFrame(step);
        }),
      { ms, act, start: KEY.area, span: KEY_SPAN },
    );
  /**
   * What a run of samples shows: each label read on a frame that disagrees with the list (a figure or a status unlike its
   * row's, or no row for it while the list shows rows), how many labels were compared, and the figures each label showed.
   */
  const judged = (samples: Awaited<ReturnType<typeof sampled>>) => {
    const differ: string[] = [];
    let compared = 0;
    const figures = new Map<string, Set<string>>();
    for (const { tick, lens, labels, rows } of samples) {
      if (rows.length === 0) continue;
      const row = new Map(rows.map(([name, status, count]) => [name, `${status} · ${count}`]));
      for (const [name, status, figure] of labels) {
        compared++;
        figures.set(name, (figures.get(name) ?? new Set()).add(figure));
        if (row.get(name) !== `${status} · ${figure}`) differ.push(`tick ${tick} ${lens}: label ${name} · ${status} · ${figure}, row ${row.get(name) ?? 'none'}`);
      }
    }
    return { frames: samples.length, compared, differ: differ.slice(0, 6), differing: differ.length, figures: Object.fromEntries([...figures].map(([k, v]) => [k, [...v]])) };
  };
  const playing = judged(await sampled(3000, { kind: 'play' }));
  await page.evaluate(() => window.__skeinStore.getState().pause());
  await framesSettled(page);
  const seek = judged(await sampled(1500, { kind: 'seek', tick: 300 }));
  await page.waitForFunction(() => window.__skeinStore.getState().landed === 300, null, { timeout: 20_000 });
  // A drag of the timeline lands its seeks (Task 12e measured 119 of 120), yet the area figures change at most once a second
  // (main §9 rule 7; Task 12f): a landing reads them at once only a quiet period of the figure clock after their last
  // reading, else the clock's tick does. The rule is relative: figures change no faster than the clock, whatever its period.
  // So each drag runs with the label layer's figure clock lengthened to `DRAG_CLOCK_MS` (`__skeinFigureClock`; PR #10's CI
  // fix), and put back after: a runner drawing in software lands these seeks 1.45 s apart (PR #10's CI), past FIGURE_MS,
  // which no longer let the drag show the clock holding back landings faster than it; four seconds is 2.8 times CI's gap,
  // past the runners' twofold variation between runs (PR #6), and they come faster here too (about 0.46 s). Paused, from
  // tick `from`, seeks sent each once the one before has landed, for `ms` and on until `want` figures have changed, three
  // times `ms` at most; each change of an area label's figure caught as it is written (a mutation of the labels), never by a
  // sampled frame, whose lag on a slow runner can be a frame, and stamped with its frame's own time (the label driver reads
  // and writes them in the frame's callback; the observer runs after the frame's render, which on a slow runner varies by
  // far more than the gap check's 50 ms: round 4 measured two changes 10,701 ms apart at an 11 s clock, the Truth count's
  // m7 again). On (`on`): 10 s apart, from 10 s past `from` to 250 s past it
  // and back, and so on (T+00:40 to T+04:40: inside the run simulated by T+05:10, and no round as short as the clock's
  // period, so its ticks never keep reading one moment, as a 30 s step round T+01:00 to T+05:00 did here, nine landings to
  // the period). Back and forth (`flip`, under View as D3; Task 12e+12f review I1), where each seek frame drops the viewed
  // drone's answer, so the figures are read only once one stands at a figure tick: two landings on the other side of Highway
  // corridor from the one its label counts (T+00:30 and T+00:40, where D3 is inside it; T+01:10 and T+01:20, where it is
  // outside), then, unless a figure changed since the pair began, a hold until one does, the clock's period and half a
  // second at most, so each pass has a figure to read.
  // The period is this runner's, measured first: four seeks sent each once the one before has landed, as a drag sends them,
  // and the clock at least 4 s and at least three times the slowest gap between their landings, so the landings stay faster
  // than the clock on any runner (round 4's sweep with slow frames landed them 3.6 to 7.3 s apart: a fixed 4 s let the View
  // as drag run out of time with one figure changed). Here it stays 4 s; the premises below still check the landings.
  const landingGaps = await page.evaluate(async () => {
    const at: number[] = [];
    const t0 = performance.now();
    for (const t of [400, 500, 600, 500, 400]) {
      void window.__skeinStore.getState().seek(t);
      while (window.__skeinStore.getState().landed !== t && performance.now() - t0 < 120_000) await new Promise((r) => setTimeout(r, 4));
      at.push(performance.now());
    }
    return at.slice(1).map((t, k) => Math.round(t - at[k]));
  });
  const DRAG_CLOCK_MS = Math.max(4 * FIGURE_MS, Math.ceil((3 * Math.max(...landingGaps)) / FIGURE_MS) * FIGURE_MS);
  console.log(`swarm: test landings ${JSON.stringify(landingGaps)} ms apart, so the drags' figure clock at ${DRAG_CLOCK_MS} ms`);
  await page.evaluate(() => window.__skeinStore.getState().seek(300));
  await page.waitForFunction(() => window.__skeinStore.getState().landed === 300, null, { timeout: 20_000 });
  const dragged = (mode: 'on' | 'flip', from: number, ms: number, want: number) =>
    page.evaluate(
      ({ start, span, mode, from, ms, want, period, figureMs }) =>
        new Promise<{ landed: number[]; changes: number[] }>((resolve) => {
          const figures = () => {
            const out = new Map<string, string>();
            for (const el of document.querySelectorAll<HTMLElement>('.label:not([hidden])')) {
              if (Number(el.dataset.key) < start || Number(el.dataset.key) >= start + span) continue;
              const m = /^(.+) · (?:P1|P2|pending)(?: · (\d+))?$/.exec(el.querySelector('.l1')?.firstChild?.textContent ?? '');
              if (m) out.set(m[1], m[2] ?? '');
            }
            return out;
          };
          window.__skeinFigureClock.ms = period;
          const t0 = performance.now();
          const [landed, changes] = [[] as number[], [] as number[]];
          let last = figures();
          const observer = new MutationObserver(() => {
            const now = figures();
            if ([...now].some(([name, figure]) => last.has(name) && last.get(name) !== figure)) changes.push(Number(document.timeline.currentTime) - t0);
            last = now;
          });
          observer.observe(document.querySelector('[data-testid="labels"]')!, { subtree: true, childList: true, characterData: true });
          const sleep = (n: number) => new Promise((r) => setTimeout(r, n));
          const land = async (t: number) => {
            void window.__skeinStore.getState().seek(t);
            while (window.__skeinStore.getState().landed !== t && performance.now() - t0 < 3 * ms + 20_000) await sleep(4);
            landed.push(performance.now() - t0);
          };
          const more = () => (performance.now() - t0 < ms || changes.length < want) && performance.now() - t0 < 3 * ms;
          void (async () => {
            if (mode === 'on') for (let k = 0; more(); k++) await land(from + 100 * (1 + (k % 48 <= 24 ? k % 48 : 48 - (k % 48))));
            else {
              for (let t = from; more(); ) {
                // The side its label does not count it on (the side of `t` while it shows none yet), never `t` first.
                const inside = figures().get('Highway corridor');
                const side = inside === '1' || (inside !== '0' && t >= 700) ? [700, 800] : [300, 400];
                const seen = changes.length;
                for (const s of side[0] === t ? [side[1], side[0]] : side) await land((t = s));
                const held = performance.now();
                while (changes.length === seen && performance.now() - held < period + 500) await sleep(4);
              }
            }
            observer.disconnect();
            window.__skeinFigureClock.ms = figureMs;
            window.__skeinRender.request();
            resolve({ landed, changes });
          })();
        }),
      { start: KEY.area, span: KEY_SPAN, mode, from, ms, want, period: DRAG_CLOCK_MS, figureMs: FIGURE_MS },
    );
  const gaps = (at: number[]) => at.slice(1).map((t, k) => Math.round(t - at[k]));
  /** A drag's premise, landings closer than the clock's period and figures that change during it; and its rule. */
  const paced = (name: string, d: Awaited<ReturnType<typeof dragged>>) => {
    console.log(`${name}: a drag's landings and area figure changes, the figure clock at ${DRAG_CLOCK_MS} ms, ms: ${JSON.stringify({ landed: d.landed.map(Math.round), changes: d.changes.map(Math.round) })}`);
    expect(Math.min(...gaps(d.landed)), `${name}: gaps between landings: ${gaps(d.landed)}`).toBeLessThan(DRAG_CLOCK_MS);
    expect(d.changes.length, `${name}: area figure changes while dragging`).toBeGreaterThanOrEqual(2);
    expect(Math.min(...gaps(d.changes)), `${name}: gaps between area figure changes: ${gaps(d.changes)}`).toBeGreaterThanOrEqual(DRAG_CLOCK_MS - 50);
  };
  paced('picture', await dragged('on', 300, 2 * DRAG_CLOCK_MS, 2));
  await page.evaluate(() => window.__skeinStore.getState().seek(300));
  await page.waitForFunction(() => window.__skeinStore.getState().landed === 300, null, { timeout: 20_000 });
  await page.evaluate(() => window.__skeinStore.getState().select({ kind: 'drone', id: 1 }));
  await framesSettled(page);
  const viewed = await sampled(1500, { kind: 'view' });
  const view = judged(viewed);
  /** Each label's figures in the order shown, on the frames drawn since the act. */
  const runsOf = (samples: Awaited<ReturnType<typeof sampled>>) => {
    const runs = new Map<string, string[]>();
    for (const { drawn, labels } of samples) {
      if (!drawn) continue;
      for (const [name, , figure] of labels) {
        const run = runs.get(name) ?? [];
        if (run[run.length - 1] !== figure) run.push(figure);
        runs.set(name, run);
      }
    }
    return runs;
  };
  // Under View as, paused, each area's figure shows once (Task 12e; the third cold visitor saw Highway corridor's go 0 → 1):
  // none yet until the display frame holds the viewed drone's answer, then the one figure it gives, never a 0 it does not hold
  // first.
  const runs = runsOf(viewed);
  const shifted = [...runs].filter(([, run]) => run.filter((x) => x !== '').length > 1 || (run.length > 1 && run[0] !== '')).map(([name, run]) => `${name}: ${run.join(' → ')}`);
  // A paused seek under View as (Task 12e+12f review I1: Highway corridor's label went `· 1`, none yet, `· 1` within half a
  // second, its row with it): the landing drops the viewed drone's answer, yet each label keeps the figure last read, never
  // none yet nor a 0, and changes once at most, label and row together, from the seek until FIGURE_MS after the answer for
  // the tick landed is in the store.
  await framesSettled(page);
  const viewSought = await sampled(FIGURE_MS + 300, { kind: 'seek', tick: 400, answer: true });
  const viewSeek = judged(viewSought);
  const seekRuns = runsOf(viewSought);
  const blinked = [...seekRuns].filter(([, run]) => run.includes('') || run.length > 2).map(([name, run]) => `${name}: ${run.join(' → ')}`);
  // A drag under View as, D3 viewed (a switch, whose figures show once its answer is read), back and forth across Highway
  // corridor: its landings drop the answer each time, yet the figures change at most once a second. It starts once D3's own
  // answer is in the store and a frame drawn since the switch has its corridor label read it: D1, viewed before, stands
  // inside the corridor too, and a frame held back can leave D1's label standing beside D3's answer.
  const switched = await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    s.select({ kind: 'drone', id: 3 });
    s.setLens('view');
    return window.__skeinRender.frames;
  });
  const corridor = () =>
    page.evaluate(
      ({ start, span, switched }) => {
        const viewed = (window.__skeinStore.getState().viewResult as { view: { id: number } } | null)?.view.id ?? null;
        const label = [...document.querySelectorAll<HTMLElement>('.label:not([hidden])')]
          .filter((el) => Number(el.dataset.key) >= start && Number(el.dataset.key) < start + span)
          .map((el) => el.querySelector('.l1')?.firstChild?.textContent ?? '')
          .find((t) => t.startsWith('Highway corridor · '));
        return `D${viewed}: ${label ?? 'none'}${window.__skeinRender.frames > switched ? '' : ', no frame drawn since the switch'}`;
      },
      { start: KEY.area, span: KEY_SPAN, switched },
    );
  await expect.poll(corridor, { timeout: 20_000 }).toBe('D3: Highway corridor · P2 · 1');
  paced('under View as D3', await dragged('flip', 400, 2 * DRAG_CLOCK_MS, 3));
  await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    s.select(null);
    s.setLens('picture');
    void s.seek(300);
  });
  await page.waitForFunction(() => window.__skeinStore.getState().landed === 300, null, { timeout: 20_000 });
  await framesSettled(page);
  const wash = watchAreaInput('South wash', [{ e: 7000, n: 600 }, { e: 7800, n: 600 }, { e: 7800, n: 1400 }, { e: 7000, n: 1400 }], 1) as WatchInput;
  const sent = await sampled(1500, { kind: 'send', input: wash });
  const send = judged(sent);
  console.log(`one figure, one clock: ${JSON.stringify({ playing, seek, view, viewSeek, send, seekRuns: Object.fromEntries(seekRuns) })}`);
  // Never apart, and each window non-vacuous: labels compared; playing, a figure that changed; under View as, its rows; sent,
  // the pending area's label beside its pending row.
  expect([playing.differ, seek.differ, view.differ, viewSeek.differ, send.differ]).toEqual([[], [], [], [], []]);
  expect([playing.compared, seek.compared, view.compared, viewSeek.compared, send.compared].every((n) => n > 0)).toBe(true);
  expect(Object.values(playing.figures).some((v) => v.length > 1), 'a figure changed while playing').toBe(true);
  expect(sent.some((f) => f.labels.some(([name, status]) => name === 'South wash' && status === 'pending') && f.rows.some(([name, status]) => name === 'South wash' && status === 'pending'))).toBe(true);
  // Under View as each figure showed once, and the window is not vacuous: D1 stands inside an area there, counted 1.
  expect(shifted).toEqual([]);
  expect([...runs.values()].some((run) => run.includes('1')), 'the viewed drone counted inside its area').toBe(true);
  // The seek under View as: no label blinked, and D1 still counted inside its area on the frames read.
  expect(blinked).toEqual([]);
  expect([...seekRuns.values()].some((run) => run.includes('1')), 'the viewed drone counted inside its area after the seek').toBe(true);
});

test("an area's label never stands in a neighbour: at Valley Watch seed 1's T+01:00 and T+05:10, at the 1280 × 720, 1366 × 768, 1600 × 900 and 1920 × 1080 fits, each from a fresh load and seek, every area label stands by a point of its own (its vertex mean or a point along its outline), and neither its centre nor a corner lies inside another area whose outline does not also hold that point (OD42 1; Task 12b review I1)", { tag: '@heavy' }, async ({ page }) => {
  // Eight loads and seeks: 60 s on one worker, then 134.6 and 98.2 s with the machine at about 93 % CPU from other
  // sessions and this checkout's unit tests, so 134.7 s × 5.5 × 1.6 = 1,186 s. Tagged @heavy: the untagged shards have
  // no room for eight Valley Watch loads.
  test.setTimeout(onCi(ciTimeout(134_700)));
  const found: Record<string, string[]> = {};
  for (const [width, height] of [
    [1280, 720],
    [1366, 768],
    [1600, 900],
    [1920, 1080],
  ] as const) {
    for (const tick of [600, 3100]) {
      // A fresh load and one seek: the slot memory carries no place from another scene.
      await page.setViewportSize({ width, height });
      await page.goto('/?seed=1&lookahead=0');
      await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
      await page.evaluate(async (t) => {
        const s = window.__skeinStore.getState();
        s.pause();
        await s.seek(t);
      }, tick);
      await page.waitForFunction((t) => window.__skeinStore.getState().landed === t, tick, { timeout: 20_000 });
      await framesSettled(page);
      // The label boxes as shown and the area outlines as the camera projects them, both px from the canvas's top-left. A
      // label stands by the point (the vertex mean, or a point along the outline) it lies `NEAR_GAP_PX` or `FAR_GAP_PX` off,
      // centred across; inside means inside by the even–odd rule and more than `STRICT_PX` from every side.
      const read = await page.evaluate(
        ({ start, span, gaps, strict }) => {
          type Areas = { anchors: { text: string; e: number; n: number; u: number; corners: Float32Array; along: Float32Array }[] };
          type Cam = { projectionMatrix: { elements: number[] }; matrixWorldInverse: { elements: number[] } };
          const anchors = (window as unknown as { __skeinAreas: Areas }).__skeinAreas.anchors;
          const camera = (window as unknown as { __skeinView: { camera: Cam } }).__skeinView.camera;
          const canvas = document.querySelector('[data-testid="stage"] canvas')!.getBoundingClientRect();
          const host = document.querySelector('[data-testid="labels"]')!.getBoundingClientRect();
          const [p, v] = [camera.projectionMatrix.elements, camera.matrixWorldInverse.elements];
          /** (x, y, z), three.js axes, on the canvas, px; null behind the camera or past its far plane. */
          const project = (x: number, y: number, z: number): [number, number] | null => {
            const q = [0, 1, 2, 3].map((r) => v[r] * x + v[4 + r] * y + v[8 + r] * z + v[12 + r]);
            const c = [0, 1, 2, 3].map((r) => p[r] * q[0] + p[4 + r] * q[1] + p[8 + r] * q[2] + p[12 + r] * q[3]);
            if (c[3] <= 0 || Math.abs(c[2] / c[3]) > 1) return null;
            return [((c[0] / c[3] + 1) / 2) * canvas.width, ((1 - c[1] / c[3]) / 2) * canvas.height];
          };
          const outlines = anchors.map((a) => {
            const pts: [number, number][] = [];
            for (let q = 0; q < a.corners.length; q += 3) {
              const s = project(a.corners[q], a.corners[q + 1], a.corners[q + 2]);
              if (s) pts.push(s);
            }
            return pts.length === a.corners.length / 3 ? pts : null;
          });
          const within = (poly: [number, number][], x: number, y: number) => {
            let odd = false;
            for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
              const [xi, yi] = poly[i];
              const [xj, yj] = poly[j];
              if (yi > y !== yj > y && x < xi + ((y - yi) * (xj - xi)) / (yj - yi)) odd = !odd;
              const [dx, dy] = [xj - xi, yj - yi];
              const t = Math.max(0, Math.min(1, ((x - xi) * dx + (y - yi) * dy) / (dx * dx + dy * dy || 1)));
              if (Math.hypot(x - xi - t * dx, y - yi - t * dy) <= strict) return false;
            }
            return odd;
          };
          const problems: string[] = [];
          const seen: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>('.label:not([hidden])')) {
            const k = Number(el.dataset.key) - start;
            if (k < 0 || k >= span) continue;
            const a = anchors[k];
            const r = el.getBoundingClientRect();
            const [x0, y0, x1, y1] = [r.left - canvas.left, r.top - canvas.top, r.right - canvas.left, r.bottom - canvas.top];
            const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
            // Its words on screen, line 1's own text: the area's name and priority, then the drones inside (OD43).
            const shown = el.querySelector('.l1')?.firstChild?.textContent ?? '';
            const at = `"${shown}" at (${Math.round(x0)}, ${Math.round(y0)})–(${Math.round(x1)}, ${Math.round(y1)})`;
            seen.push(at);
            if (/^(.+) · \d+$/.exec(shown)?.[1] !== a?.text) {
              problems.push(`${at}: not area ${k}'s label ("${a?.text} · n")`);
              continue;
            }
            // Its points: the vertex mean, then every point along the outline.
            const points: [number, number][] = [];
            const mean = project(a.e, a.u, -a.n);
            if (mean) points.push(mean);
            for (let t = 0; t < a.along.length; t += 4) {
              const s = project(a.along[t], a.along[t + 1], a.along[t + 2]);
              if (s) points.push(s);
            }
            const near = (u: number, w: number) => Math.abs(u - w) <= 1;
            const own = points.filter(([px, py]) =>
              gaps.some((g) => (near(cy, py) && (near(x0, px + g) || near(x1, px - g))) || (near(cx, px) && (near(y1, py - g) || near(y0, py + g)))),
            );
            if (own.length === 0) {
              problems.push(`${at}: by no point of its own`);
              continue;
            }
            const probes: [string, number, number][] = [
              ['centre', cx, cy],
              ['top-left', x0, y0],
              ['top-right', x1, y0],
              ['bottom-left', x0, y1],
              ['bottom-right', x1, y1],
            ];
            outlines.forEach((poly, j) => {
              if (j === k || poly === null) return;
              const into = probes.filter(([, x, y]) => within(poly, x, y)).map(([name]) => name);
              if (into.length > 0 && !own.some(([px, py]) => within(poly, px, py))) {
                problems.push(`${at}: its ${into.join(', ')} inside ${anchors[j].text}, which does not hold its point (${own.map(([px, py]) => `${Math.round(px)}, ${Math.round(py)}`).join(' or ')})`);
              }
            });
          }
          return { problems, seen, aligned: Math.abs(host.left - canvas.left) < 0.5 && Math.abs(host.top - canvas.top) < 0.5 };
        },
        { start: KEY.area, span: KEY_SPAN, gaps: [NEAR_GAP_PX, FAR_GAP_PX], strict: STRICT_PX },
      );
      expect(read.aligned, 'premise: the labels stand on the canvas').toBe(true);
      found[`${width}x${height} T${tick}`] = read.problems;
      console.log(`${width} × ${height}, tick ${tick}: ${read.seen.join('; ')}`);
    }
  }
  expect(found).toEqual(Object.fromEntries(Object.keys(found).map((k) => [k, []])));
});

test('below 1500 px the rates fold into one menu, which , and . still step, and the timeline fits (design §3.2)', async ({ page }) => {
  // About 1.7 s here at its slowest of three: a load, a few keys and reads, no seek; frames drawn in software run ~5.5×
  // slower on CI, so 1.7 s × 5.5 × 1.6 = 15 s, under the 60 s floor. M1.5d Task 8 reads the menu's edge: 8.1, 9.2 and 9.8 s
  // over three runs on one worker with the machine at about 93 % CPU from other sessions (7.9, 8.3 and 9.0 s without the
  // read, so the load, not the read), so 9.8 s × 5.5 × 1.6 = 87 s.
  test.setTimeout(onCi(ciTimeout(9_800)));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await expect(page.getByRole('group', { name: 'Playback speed' })).toHaveCount(0);
  const menu = page.getByRole('combobox', { name: 'Playback speed' });
  // Its edge reads on the panel (WCAG 1.4.11; M1.5a carry): 2 px or more in the muted ink, 6.9:1 there.
  const edge = await menu.evaluate((el) => {
    const s = getComputedStyle(el);
    return { color: s.borderTopColor, width: parseFloat(s.borderTopWidth), muted: getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() };
  });
  const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
  expect([edge.color, edge.width >= 2], JSON.stringify(edge)).toEqual([rgb(edge.muted), true]);
  await menu.selectOption({ label: '8×' });
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().rate)).toBe(80);
  // A pick leaves the focus on the menu, as a mouse pick does. The menu takes no type-ahead (`data-operator-keys`), so
  // every operator key keeps its one meaning while it has the focus (F36): . steps the rate, and the menu shows it; 2 and
  // 1 switch the lens, never the rate; Space plays or pauses.
  await menu.focus();
  await expect(menu).toBeFocused();
  await page.keyboard.press('.');
  await expect(menu).toHaveValue('160');
  const tag = page.getByTestId('lens-tag');
  await page.keyboard.press('2');
  await expect(tag).toHaveAttribute('data-lens', 'truth');
  expect(await page.evaluate(() => window.__skeinStore.getState().rate)).toBe(160);
  await page.keyboard.press('1');
  await expect(tag).toHaveAttribute('data-lens', 'picture');
  expect(await page.evaluate(() => window.__skeinStore.getState().rate)).toBe(160);
  const playing = await page.evaluate(() => window.__skeinStore.getState().playing);
  await page.keyboard.press(' ');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().playing)).toBe(!playing);
  await expect(menu).toBeFocused();
  await expect(menu).toHaveValue('160');
  // The band keeps to its one line with the menu (the status strip's fit is the laptop's strip test's).
  expect(await page.locator('.timeline').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  // Wider again, the rates are buttons again, the rate kept.
  await page.setViewportSize({ width: 1600, height: 900 });
  await expect(page.getByRole('group', { name: 'Playback speed' }).getByRole('button', { name: '16×' })).toHaveAttribute('aria-pressed', 'true');
  await expect(menu).toHaveCount(0);
});

test("the cursor readout: MGRS to 10 m and the elevation under the pointer; a click switches to latitude and longitude; off the map, a dash (F12); the MGRS grid: off by default, on from Layers, its figures the readout's own kilometers, 100 m lines when close, none in 3D (D3); a grid reference typed into the search flies there and keeps the lens (E8; Review Focus 4)", { tag: '@heavy' }, async ({ page }) => {
  // Tagged @heavy by M1.5d Task 11: with it, shard 3 of the untagged tests projected past about 15 min on CI, so it
  // runs on the @heavy runners (`ci.yml`; `docs/perf/m1-5/d-measurements.md`, Step 5).
  // About 13.7 s here at its slowest, over two or more runs on one worker with the machine quiet (Task 8's suite
  // timing, pre-flight M4): a load, eight wheel steps and a few pointer moves on a paused Valley Watch. The larger
  // canvas and the context ring make every Valley Watch frame costlier, and frames drawn in software run ~5.5× slower
  // on CI, so 13.7 s × 5.5 × 1.6 = 121 s. M1.5d Task 4 adds the grid: Layers opened and its checkbox pressed, three
  // settlings of the canvas, the zoom on to 100 m lines, and 3D and back: 21.1, 20.4 and 19.4 s over three runs on one
  // worker at about 56 % CPU from other sessions, so 21.1 s × 5.5 × 1.6 = 186 s. Its fix round (Task 4 review m-2, m-8)
  // pins the lines to the figures' step at three scales, with three zooms in and three out between, docks Layers at the
  // 100 m step and reads the figures' aria-hidden: 33.9, 31.6 and 31.3 s over three runs on one worker at a median
  // 16 % CPU (paired in one session, this version 33.7 and 32.2 s, the one before it 21.7 and 21.3 s), so
  // 33.9 s × 5.5 × 1.6 = 298 s. M1.5d Task 6 adds Go to: View as a drone, a reference typed, two flies, the readout read,
  // a refusal, and the row's fit at 1366 × 630 and 768: 43.3, 38.1 and 40.5 s over three runs on one worker, loaded (a
  // second browser ran the lists-and-instruments test throughout; with none, 38.9 and 40.4 s), so 43.3 s × 5.5 × 1.6 = 381 s.
  // Its fix round adds a 1 km square framed, the exercise area's corner flown to and a square past it refused, the row
  // pressed and the map pressed: 45.3, 42.0 and 41.2 s over three runs on one worker, loaded (a second browser of this
  // checkout ran the lists-and-instruments test throughout, beside another worktree's), so 45.3 s × 5.5 × 1.6 = 399 s.
  // M1.5d Task 8a adds the Go to in 3D, read at the inset centre, and back to the map: 43.7, 47.2 and 46.9 s over three
  // runs on one worker, the machine at about 60 % CPU from other sessions, so 47.2 s × 5.5 × 1.6 = 415 s. Task 8's fix
  // round adds the pressed bars and the tooltips read, and Go to the tile's highest post with a click there (review m-4,
  // m-5, m-6): 48.4, 47.6 and 47.6 s over three runs on one worker at about 13 % CPU, so 48.4 s × 5.5 × 1.6 = 426 s. M1.5d
  // Task 10's fix round adds the readout under a still pointer after the wheel and the Go to, and the dash over the zoom
  // pair after a settle (review I-1, m-1): 44.8, 46.0 and 45.3 s over three runs on one worker, inside the 48.4 s kept.
  test.setTimeout(onCi(ciTimeout(48_400)));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) > 0);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const readout = page.getByTestId('cursor-readout');
  // The MGRS grid (D3; design §4.4 F16) is off by default: no figure on the map.
  expect(await page.evaluate(() => window.__skeinStore.getState().layers.grid)).toBe(false);
  await framesSettled(page);
  expect(await gridFigures(page)).toEqual([]);
  // On from Layers: at the fit, its kilometer lines, each labelled with its two figures where it comes into the visible
  // stage, inside it, clear of the furniture and of every other label.
  await page.keyboard.press('l');
  const gridBox = page.getByTestId('layers-panel').getByRole('checkbox', { name: 'Show MGRS grid' });
  await expect(gridBox).not.toBeChecked();
  await gridBox.check();
  expect(await page.evaluate(() => window.__skeinStore.getState().layers.grid)).toBe(true);
  await framesSettled(page);
  // Each pressed state shows itself by a 3 px bar in the control accent, inset, as drawn (Task 8 review m-5): the View
  // switch's Map on the stage's pill, the lens switch's Picture in the lens bar, Layers' Relief on the panel, and the rail's
  // Layers button beside it.
  const bars = await page.evaluate(() => {
    const hex = getComputedStyle(document.documentElement).getPropertyValue('--control').trim();
    const control = `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
    return ['.mode-switch', '.lens-switch', '.basemap-switch', '.tool-rail'].map((place) => {
      const pressed = document.querySelector(`${place} button[aria-pressed="true"]`);
      const m = pressed ? /^(rgb\([^)]+\)) (-?[\d.]+)px (-?[\d.]+)px 0px 0px inset$/.exec(getComputedStyle(pressed).boxShadow) : null;
      return [place, m !== null && m[1] === control && Math.max(Math.abs(Number(m[2])), Math.abs(Number(m[3]))) === 3];
    });
  });
  expect(bars).toEqual([['.mode-switch', true], ['.lens-switch', true], ['.basemap-switch', true], ['.tool-rail', true]]);
  // The lines drawn are the step the figures show (Task 4 review m-2): that step's lines (`gridStep`), as many segments as
  // lie on the ground the canvas shows (culled to the view: M1.5d Task 10), the tile's eastings and northings each in
  // pieces of `GRID_SAMPLE_M`, as `gridSegments` drapes them. At the fit the whole tile is in view: every kilometer segment.
  const header = await page.evaluate(() => (window.__skeinStore.getState().session as unknown as { terrain: { header: TerrainHeader } }).terrain.header);
  const segmentsAt = (step: number) => {
    const lines = gridLines(header, utmFrameOf(header)!, step);
    const pieces = (extent: number) => Math.ceil(extent / GRID_SAMPLE_M);
    return lines.e.length * pieces((header.rows - 1) * header.cell_m) + lines.n.length * pieces((header.cols - 1) * header.cell_m);
  };
  // Valley of Fire's: 20 kilometer lines in 205 pieces each, and 206 lines every 100 m.
  expect([segmentsAt(1000), segmentsAt(100)]).toEqual([4100, 42230]);
  const gridDrawn = () => page.evaluate(() => window.__skeinSceneStats.gridSegments);
  const gridStepDrawn = () => page.evaluate(() => window.__skeinSceneStats.gridStep);
  expect([await gridDrawn(), await gridStepDrawn()]).toEqual([segmentsAt(1000), 1000]);
  const fit = await gridFigures(page);
  expect(fit.length, JSON.stringify(fit)).toBeGreaterThanOrEqual(6);
  expect(fit.length, JSON.stringify(fit)).toBeLessThanOrEqual(30);
  expect(fit.filter((f) => !/^\d{2}$/.test(f.text))).toEqual([]);
  // Both axes labeled.
  expect([...new Set(fit.map((f) => f.axis))].sort(), JSON.stringify(fit)).toEqual(['e', 'n']);
  // Out of the accessibility tree, every figure and no other label (Task 4 review m-8).
  const ariaHidden = () =>
    page.evaluate((start) => [...document.querySelectorAll<HTMLElement>('.label:not([hidden])[aria-hidden="true"]')].filter((el) => Number(el.dataset.key) < start).length, KEY.grid);
  expect(await ariaHidden()).toBe(0);
  expect(await page.locator('.label:not([hidden])[aria-hidden="true"]').count()).toBe(fit.length);
  expect(await labelsOutside(page)).toEqual([]);
  expect(await labelOverlaps(page)).toBe(0);
  // Its figures are the readout's own kilometers: under the visible stage's center, the readout's easting begins with an
  // easting shown, or the one just west of it.
  const v = await page.evaluate(() => ({ ...window.__skeinStage }));
  await page.mouse.move(stage.x + (v.left + v.right) / 2, stage.y + (v.top + v.bottom) / 2);
  await expect(readout).toHaveText(/^11S QA \d{4} \d{4} · \d+ m MSL$/);
  const km = Number(/^11S QA (\d{2})/.exec((await readout.textContent())!)![1]);
  const eastings = fit.filter((f) => f.axis === 'e').map((f) => Number(f.text));
  expect(eastings.length).toBeGreaterThan(0);
  expect(eastings.flatMap((f) => [f, (f + 99) % 100]), `the readout's ${km} among the eastings shown`).toContain(km);
  await page.keyboard.press('l');
  await expect(page.getByTestId('layers-panel')).toHaveCount(0);
  // Just above the switch the lines and the figures are still the kilometer step's, together (Task 4 review m-2): three
  // presses of Zoom in from the fit, a factor of 2 each, land about 1.93 m per px, between `GRID_FINE_MPP` and 2; three of
  // Zoom out return to the fit for the steps below.
  const zoomBy = async (name: 'Zoom in' | 'Zoom out') => {
    const done = await page.evaluate(() => window.__skeinFlight.doneAt);
    await page.getByRole('button', { name }).click();
    await expect
      .poll(() => page.evaluate((d) => window.__skeinFlight.doneAt !== d && window.__skeinFlight.goal === null && window.__skeinFlight.asked === null, done), FRAME_WAIT)
      .toBe(true);
  };
  for (let i = 0; i < 3; i++) await zoomBy('Zoom in');
  await framesSettled(page);
  const above = await page.evaluate(() => window.__skeinView.mpp);
  expect([above > GRID_FINE_MPP, above < 2], `${above} m per px`).toEqual([true, true]);
  // The kilometer step's lines, those in view: some of the tile's.
  const kmDrawn = await gridDrawn();
  expect([await gridStepDrawn(), kmDrawn > 0, kmDrawn < segmentsAt(1000)], `${kmDrawn} segments`).toEqual([1000, true, true]);
  const kilometers = await gridFigures(page);
  expect(kilometers.length).toBeGreaterThan(0);
  expect(kilometers.filter((f) => !/^\d{2}$/.test(f.text)), `${above} m per px`).toEqual([]);
  for (let i = 0; i < 3; i++) await zoomBy('Zoom out');
  /** The pointer onto the ground station's symbol: waited for, since the marks are published with the frames drawn. */
  const station = async () => {
    const found = await page.waitForFunction((kind) => {
      const m = window.__skeinMarks;
      for (let i = 0; i < (m?.count ?? 0); i++) if (m.kind[i] === kind) return { x: m.x[i], y: m.y[i] };
      return null;
    }, MARK.station);
    const at = (await found.jsonValue())!;
    await page.mouse.move(stage.x + at.x, stage.y + at.y);
    return { x: stage.x + at.x, y: stage.y + at.y };
  };
  // Zoom about the ground station until a pixel is under 2 m: polled, since the scale bar follows a frame later.
  const resting = await station();
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -600);
  await expect.poll(async () => Number(await page.getByTestId('scale-bar').getAttribute('data-mpp'))).toBeLessThan(2);
  // The wheel moved the camera under a still pointer: the readout followed the frames it drew, so it already reads what a
  // move of the pointer to the same spot reads (Task 10 review I-1: the readout steps after every canvas frame).
  await framesSettled(page);
  const [afterWheel, moved] = await page.evaluate(([x, y]) => {
    const el = document.querySelector('[data-testid="cursor-readout"]')!;
    const before = el.textContent ?? '';
    document.querySelector('[data-testid="stage"] canvas')!.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true }));
    return [before, el.textContent ?? ''];
  }, [resting.x, resting.y]);
  expect([afterWheel, /^11S QA \d{4} \d{4} · \d+ m MSL$/.test(afterWheel)]).toEqual([moved, true]);
  await station();
  await expect(readout).toHaveAttribute('data-grid', 'utm');
  await expect(readout).toHaveText(/^11S QA \d{4} \d{4} · \d+ m MSL$/);
  // Its name says what it is and what a click does, whatever its text (Task 6 review M1).
  await expect(readout).toHaveAccessibleName('Coordinates as a grid reference (MGRS): switch to latitude and longitude');
  // Its tooltip names the datum the readout prints, `m MSL` (Task 8 review m-6).
  await expect(readout).toHaveAttribute('title', /^Grid reference \(MGRS, to 10 m\) and elevation above mean sea level \(MSL\) under the pointer/);
  const [, e, n] = /^11S QA (\d{4}) (\d{4})/.exec((await readout.textContent())!)!;
  // The station stands at (5115, 5115), 11S QA 2231 3450, exactly on 10 m lines: a pixel off reads one less.
  expect([Math.abs(Number(e) - 2231) <= 1, Math.abs(Number(n) - 3450) <= 1]).toEqual([true, true]);
  // A coordinate, so set in Plex Mono, and drawn in it (design §4.2).
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => platformFonts(page, '[data-testid="cursor-readout"] span'), { timeout: 20_000 }).toEqual([expect.stringMatching(/^IBM Plex Mono/)]);
  // A click moves nothing: the readout keeps its box in either form, its longer one, with the datum, inside the width it
  // holds (`app.css`; M1.5d Task 8).
  const box = await readout.boundingBox();
  await readout.click();
  await station();
  await expect(readout).toHaveText(/^36\.\d{5}° N 114\.\d{5}° W · \d+ m MSL$/);
  expect(await readout.boundingBox()).toEqual(box);
  await expect(readout).toHaveAccessibleName('Coordinates as latitude and longitude: switch to the grid reference (MGRS)');
  await expect(readout).toHaveAttribute('title', /^Latitude and longitude, degrees, and elevation above mean sea level \(MSL\) under the pointer/);
  // GDAL puts the station at 36.429986° N, 114.520083° W (web/src/ui/fixtures/utm-reference.json, its (5115, 5115)): the
  // pointer stands within a pixel of it, under 2 m, some 2e-5°.
  const [, lat, lon] = /^([\d.]+)° N ([\d.]+)° W/.exec((await readout.textContent())!)!;
  expect([Math.abs(Number(lat) - 36.429986) < 5e-5, Math.abs(Number(lon) - 114.520083) < 5e-5]).toEqual([true, true]);
  await readout.click();
  await station();
  await expect(readout).toHaveText(/^11S QA \d{4} \d{4} · \d+ m MSL$/);
  // Closer, once 100 m spans 64 px, the grid steps by 100 m: three figures each, still clear and apart (D3).
  const mpp = () => page.evaluate(() => window.__skeinView.mpp);
  for (let before = await mpp(); before > GRID_FINE_MPP; before = await mpp()) {
    await page.mouse.wheel(0, -600);
    await expect.poll(mpp, FRAME_WAIT).toBeLessThan(before);
  }
  await framesSettled(page);
  const close = await gridFigures(page);
  expect(close.length, JSON.stringify(close)).toBeGreaterThan(0);
  expect(close.filter((f) => !/^\d{3}$/.test(f.text))).toEqual([]);
  // The 100 m step's lines, only those in view: well under its 42,230 segments, which took a frame in software from 152 to
  // 383 ms when all were drawn (M1.5d Task 10; Task 4 review m-6).
  const fineDrawn = await gridDrawn();
  expect([await gridStepDrawn(), fineDrawn > 0, fineDrawn < segmentsAt(100) / 10], `${fineDrawn} segments`).toEqual([100, true, true]);
  expect(await labelsOutside(page)).toEqual([]);
  expect(await labelOverlaps(page)).toBe(0);
  // The figures come in from the visible stage, not the canvas (Task 4 review m-2): with Layers docked over the canvas's
  // left, the northings stand at the visible stage's left edge, and both axes keep their figures.
  await page.keyboard.press('l');
  await expect(page.getByTestId('layers-panel')).toBeVisible();
  await framesSettled(page);
  const docked = await gridFigures(page);
  const left = await page.evaluate(() => window.__skeinStage.left);
  expect([...new Set(docked.map((f) => f.axis))].sort(), JSON.stringify(docked)).toEqual(['e', 'n']);
  expect(docked.filter((f) => f.axis === 'n' && !(f.x >= left && f.x <= left + 60)), `the visible stage's left at ${left} px`).toEqual([]);
  expect(await labelsOutside(page)).toEqual([]);
  await page.keyboard.press('l');
  await expect(page.getByTestId('layers-panel')).toHaveCount(0);
  // On the tactical map only (E7): 3D draws neither its lines nor its figures, and the map brings both back.
  await page.keyboard.press('p');
  await expect.poll(() => page.evaluate(() => window.__skeinView.mode === '3d' && !window.__skeinView.moving), FRAME_WAIT).toBe(true);
  await framesSettled(page);
  expect([await page.evaluate(() => window.__skeinSceneStats.gridSegments), (await gridFigures(page)).length]).toEqual([0, 0]);
  await page.keyboard.press('m');
  await expect.poll(() => page.evaluate(() => window.__skeinView.mode === 'map' && !window.__skeinView.moving), FRAME_WAIT).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__skeinSceneStats.gridSegments), FRAME_WAIT).toBeGreaterThan(0);
  await expect.poll(async () => (await gridFigures(page)).length, FRAME_WAIT).toBeGreaterThan(0);
  await page.mouse.move(24, stage.y + 200); // over the tool rail: off the map
  await expect(readout).toHaveText('—');
  // Onto the map, then onto the stage's own furniture, the pointer still inside the stage: a dash there too, since the move
  // itself steps the readout, whatever it lands on (Task 10 review m-1).
  const mapAt = await insetCentreOf(page);
  await page.mouse.move(stage.x + mapAt.x, stage.y + mapAt.y);
  await expect(readout).toHaveText(/^11S QA \d{4} \d{4} · \d+ m MSL$/);
  // The canvas still, so no frame steps the readout but the move itself.
  await framesSettled(page);
  const zoomInBox = (await page.getByRole('button', { name: 'Zoom in' }).boundingBox())!;
  await page.mouse.move(zoomInBox.x + zoomInBox.width / 2, zoomInBox.y + zoomInBox.height / 2);
  await expect(readout).toHaveText('—');
  // A grid reference typed into the search flies there and keeps the lens (E8; Review Focus 4). Go to keeps the zoom, here
  // under 2 m per px, where the 10 m square it names spans five pixels or more: at the fit a pixel spans more than the
  // square, and the readout at its centre could name a neighbor. The readout is read where a fly centers, the visible
  // stage's inset centre (`insetCentreOf`: the lens bar's row off its top), and under View as, the lens a Go to keeps.
  expect(Number(await page.getByTestId('scale-bar').getAttribute('data-mpp'))).toBeLessThanOrEqual(2);
  await page.evaluate(() => window.__skeinStore.getState().select({ kind: 'drone', id: 1 }));
  await page.keyboard.press('3');
  const tag = page.getByTestId('lens-tag');
  await expect(tag).toHaveAttribute('data-lens', 'view');
  await page.keyboard.press('/');
  const search = page.getByTestId('list-search');
  await expect(search).toBeFocused();
  await page.keyboard.type('2231 3450');
  const goto = page.getByTestId('grid-goto');
  await expect(goto).toHaveText('Go to 11S QA 2231 3450');
  await expect(goto).toHaveAccessibleName('Go to 11S QA 2231 3450');
  /** Press `key` (or click the row) and wait for the fly it asks for to end. */
  const flyBy = async (key: string | 'click') => {
    const flown = await page.evaluate(() => window.__skeinFlight.doneAt);
    await (key === 'click' ? goto.click() : page.keyboard.press(key));
    await expect
      .poll(() => page.evaluate((d) => window.__skeinFlight.doneAt !== d && window.__skeinFlight.goal === null && window.__skeinFlight.asked === null, flown), FRAME_WAIT)
      .toBe(true);
  };
  /** The readout with the pointer at the inset centre, where a fly ends. */
  const atCentre = async () => {
    const centre = await insetCentreOf(page);
    await page.mouse.move(stage.x + centre.x, stage.y + centre.y);
    return readout;
  };
  // The pointer rests at the inset centre before the fly and stays there: the camera moving under a still pointer steps the
  // readout with the frames it draws, so it names the square flown to with no move of the mouse (Task 10 review I-1). The
  // search keeps the focus through the mouse's move.
  await atCentre();
  await expect(search).toBeFocused();
  await flyBy('Enter');
  await expect(readout).toHaveText(/^11S QA 2231 3450 · \d+ m MSL$/);
  // The query, the lens and the selection stay as they were, and nothing is marked on the map; the search's title offers
  // the forms it reads with no station number under View as (the Lenses constraint).
  await expect(search).toHaveValue('2231 3450');
  await expect(search).toBeFocused();
  expect(await page.evaluate(() => [window.__skeinStore.getState().lens, window.__skeinStore.getState().selection])).toEqual(['view', { kind: 'drone', id: 1 }]);
  await expect(tag).toHaveAttribute('data-lens', 'view');
  await expect(search).toHaveAttribute('title', 'D12·#26 or a grid reference such as 11S QA 2231 3450');
  expect(await search.getAttribute('title')).not.toMatch(/\bT\d{3}\b/);
  // In 3D, at the map's scale, the same Go to names the same square at the inset centre: there the ground rises about
  // 1.4 m per metre away from the camera, and the readout's pick once read it 70 m short (`2230 3443`). It now follows the
  // ray to the first ground it meets (Task 8a; Task 6 review). Then back to the map for the squares below.
  const viewMode = (mode: '3d' | 'map') =>
    page.evaluate((m) => (window.__skeinStore.getState() as unknown as { setViewMode: (to: '3d' | 'map') => void }).setViewMode(m), mode);
  await viewMode('3d');
  await expect.poll(() => page.evaluate(() => window.__skeinView.mode === '3d' && !window.__skeinView.moving), FRAME_WAIT).toBe(true);
  await expect(search).toBeFocused();
  await flyBy('Enter');
  expect(await page.evaluate(() => window.__skeinView.mpp)).toBeLessThanOrEqual(2);
  await expect(await atCentre()).toHaveText(/^11S QA 2231 3450 · \d+ m MSL$/);
  await viewMode('map');
  await expect.poll(() => page.evaluate(() => window.__skeinView.mode === 'map' && !window.__skeinView.moving), FRAME_WAIT).toBe(true);
  // The readout holds its width for a four-figure elevation (Task 8 review m-4). On the tile's highest post, 1,133.8 m,
  // flown to by Go to, its longest form, latitude and longitude with `1134 m MSL` or so, stands in the box the grid
  // reference does, so a click moves nothing.
  const peak = await page.evaluate(() => {
    const t = (window.__skeinStore.getState().session as unknown as { terrain: { header: { cols: number; rows: number; cell_m: number }; heights: Uint16Array } }).terrain;
    const { cols, rows, cell_m: cell } = t.header;
    let best = cols + 1;
    for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) if (t.heights[r * cols + c] > t.heights[best]) best = r * cols + c;
    return { e: (best % cols) * cell, n: Math.floor(best / cols) * cell };
  });
  await search.fill(gridText(peak.e, peak.n, utmFrameOf(header)!, 'mgrs'));
  await flyBy('Enter');
  await expect(await atCentre()).toHaveText(/^11S QA \d{4} \d{4} · 1\d{3} m MSL$/);
  const gridBox4 = await readout.boundingBox();
  await readout.click();
  await atCentre();
  await expect(readout).toHaveText(/^36\.\d{5}° N 114\.\d{5}° W · 1\d{3} m MSL$/);
  expect(await readout.boundingBox()).toEqual(gridBox4);
  await readout.click();
  // A kilometer square is framed, its side and a margin across the inset's shorter side, and centred (E8; review m-4): its
  // centre, 722,500 / 4,034,500, lies on 10 m lines, so a pixel either side reads one less.
  await search.fill('22 34');
  await expect(goto).toHaveText('Go to 11S QA 22 34');
  await flyBy('Enter');
  const framed = await page.evaluate((inset) => {
    const v = window.__skeinStage;
    const [w, h] = [v.right - inset.right - (v.left + inset.left), v.bottom - inset.bottom - (v.top + inset.top)];
    return { mpp: window.__skeinView.mpp, want: (1.25 * 1000) / Math.min(w, h) };
  }, FIT_INSET);
  expect(Math.abs(framed.mpp / framed.want - 1), JSON.stringify(framed)).toBeLessThan(0.01);
  await expect.poll(async () => (await atCentre()).textContent(), FRAME_WAIT).toMatch(/^11S QA 22(49|50) 34(49|50) · \d+ m MSL$/);
  // The exercise area is what Go to reads, all of it within the camera's reach (Task 6 review I-1): its north-east corner's
  // square is flown to and named at the centre; a square on the context ring beyond it is refused, read back.
  await search.fill('2742 3961');
  await flyBy('Enter');
  await expect(await atCentre()).toHaveText(/^11S QA 2742 3961 · \d+ m MSL$/);
  await search.fill('3764 3450');
  await expect(goto).toHaveText('11S QA 3764 3450: outside the exercise area');
  await expect(goto).toHaveClass('grid-goto-refused');
  // Tab reaches the row, which flies there too, keeps the lens and keeps the focus; Esc there clears the search, the row
  // leaves with the query, and the focus goes to the list (R1; review m-5).
  await search.fill('2231 3450');
  await page.keyboard.press('Tab');
  await expect(goto).toBeFocused();
  await flyBy('Enter');
  await expect(tag).toHaveAttribute('data-lens', 'view');
  await expect(goto).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('');
  await expect(goto).toHaveCount(0);
  await expect(page.locator('#list-body')).toBeFocused();
  // A press on the map ends the row's hold on the focus: clicked, then the map pressed, Esc clears the search and leaves the
  // focus where the press put it, never pulled into the list (review m-5).
  await page.keyboard.press('/');
  await page.keyboard.type('2231 3450');
  await flyBy('click');
  const ground = (await openGround(page))!;
  await page.mouse.click(stage.x + ground.x, stage.y + ground.y);
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('');
  await expect(goto).toHaveCount(0);
  await expect(page.locator('#list-body')).not.toBeFocused();
  // An unequal pair is refused, with why, in a muted line in the row's place that flies nowhere.
  await page.keyboard.press('/');
  await page.keyboard.type('2231 345');
  await expect(goto).toHaveText('2231 345: a grid reference has as many easting digits as northing digits');
  await expect(goto).toHaveClass('grid-goto-refused');
  await expect(page.getByRole('button', { name: /^Go to / })).toHaveCount(0);
  // On the laptop, with the list in the slot (no card: nothing selected), the longest Go to fits the 272 px slot whole on
  // its 28 px row, and a refusal wraps inside it, the longest and one typed as a single run of digits (Review Focus 6): the
  // row inside the slot, its words inside the row and none cut.
  await page.evaluate(() => window.__skeinStore.getState().select(null));
  const fits = () =>
    page.evaluate(() => {
      const slot = document.querySelector('[data-testid="list-slot"]')!.getBoundingClientRect();
      const row = document.querySelector<HTMLElement>('[data-testid="grid-goto"]')!;
      // The Go to button's words, or the refusal's line itself.
      const words = row.tagName === 'BUTTON' ? row.querySelector<HTMLElement>('.grid-goto-text')! : row;
      const [r, w] = [row.getBoundingClientRect(), words.getBoundingClientRect()];
      const within = (a: DOMRect, b: DOMRect) => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
      return { slot: slot.width, inside: within(r, slot) && within(w, r), height: r.height, cut: words.scrollWidth > words.clientWidth };
    });
  for (const height of [630, 768]) {
    await page.setViewportSize({ width: 1366, height });
    await search.fill('22310 34500');
    await expect(goto).toHaveText('Go to 11S QA 22310 34500');
    expect(await fits(), `the Go to row at 1366 × ${height}`).toEqual({ slot: 272, inside: true, height: 28, cut: false });
    for (const [typed, why] of [
      ['12S QA 22310 34500', 'zone 12S is off this map, which lies in 11S'],
      ['223103450022310345002', 'a grid reference has as many easting digits as northing digits'],
    ]) {
      await search.fill(typed);
      await expect(goto).toHaveText(`${typed}: ${why}`);
      expect(await fits(), `the refusal of ${typed} at 1366 × ${height}`).toMatchObject({ slot: 272, inside: true, cut: false });
    }
  }
  expect(errors).toEqual([]);
});

test('on a test world with no place on the earth the readout gives the tile’s own metres, and never throws, and the MGRS grid’s checkbox is off and says why (pre-flight H4; E7)', async ({ page }) => {
  // About 0.74 s here at its slowest of three (one worker): Test Ridges loads, paused, and the pointer crosses it; frames
  // drawn in software run ~5.5× slower on CI, so 0.74 s × 5.5 × 1.6 = 6.5 s, under the 60 s floor. M1.5d Task 4 adds the
  // grid's checkbox in Layers: 0.6 s in each of three runs on one worker at about 56 % CPU, still under the floor.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(740 * 5.5 * 1.6))));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 900 });
  // Its tile carries a provenance, the generator's, with no UTM frame in it.
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) > 0);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  // The worker can reach a tick before the stage draws its first frame. Until the camera rig frames the stage (the scale
  // bar is written only then), the canvas may not yet be under the pointer, and a pointer that moves no more reads a dash.
  await expect(page.getByTestId('scale-bar')).toHaveAttribute('data-mpp', /^\d/);
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const readout = page.getByTestId('cursor-readout');
  const side = 127 * 20;
  for (const [fx, fy] of [[0.5, 0.5], [0.4, 0.6], [0.6, 0.45]]) {
    await page.mouse.move(stage.x + fx * stage.width, stage.y + fy * stage.height);
    // Polled with the page's errors, so a readout that throws each frame fails here with its error in view.
    await expect
      .poll(async () => ({ errors: [...errors], text: await readout.textContent() }))
      .toEqual({ errors: [], text: expect.stringMatching(/^E \d+ m N \d+ m · \d+ m MSL$/) });
    const [, e, n] = /^E (\d+) m N (\d+) m/.exec((await readout.textContent())!)!;
    // On the map the fit frames, 2,540 m a side.
    expect([Number(e) >= 0 && Number(e) <= side, Number(n) >= 0 && Number(n) <= side]).toEqual([true, true]);
  }
  // No other form to switch to, so no button.
  await expect(readout).toHaveAttribute('data-grid', 'local');
  // No UTM frame, so no MGRS grid (E7; M1.5d Task 4): its checkbox is off, says why in its row's caption, which is its
  // description and its title, keeps the focus, and a press changes nothing.
  await page.keyboard.press('l');
  const gridRow = page.getByTestId('layers-panel').locator('[data-row="grid"]');
  const gridBox = gridRow.getByRole('checkbox', { name: 'Show MGRS grid' });
  await expect(gridBox).toHaveAttribute('aria-disabled', 'true');
  const why = (await gridRow.locator('.layer-caption').textContent())!;
  expect(why).toMatch(/no UTM frame/);
  await expect(gridBox).toHaveAccessibleDescription(why);
  await expect(gridBox).toHaveAttribute('title', why);
  // A real press at the checkbox (forced: Playwright waits for an `aria-disabled` control to turn on, which this one must not).
  await gridBox.click({ force: true });
  await expect(gridBox).toBeFocused();
  await expect(gridBox).not.toBeChecked();
  expect(await page.evaluate(() => window.__skeinStore.getState().layers.grid)).toBe(false);
  await page.keyboard.press('l');
  // Its title says what the figures are, and claims nothing of the tile: a real one with a frame the view does not read,
  // a southern zone's, reads the same way (Task 6 review M3).
  await expect(readout).toHaveAttribute('title', /^Meters east and north of the map’s south-west corner, and elevation above mean sea level \(MSL\), under the pointer · no earth grid is available for this map$/);
  expect(await readout.evaluate((el) => el.tagName)).toBe('SPAN');
  await page.mouse.move(24, stage.y + 200); // over the tool rail: off the map
  await expect(readout).toHaveText('—');
  expect(errors).toEqual([]);
});

test('the exercise boundary is labelled at the lowest priority: EXERCISE AREA · 10.24 KM on the default map, in Plex Sans (F15)', async ({ page }) => {
  // About 2.6 s here alone, 4.8 s beside two other workers; frames drawn in software run ~5.5× slower on CI.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(4_800 * 5.5 * 1.6))));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) > 0);
  const label = page.locator(`.label:not([hidden])[data-key="${KEY.boundary}"]`);
  await expect(label).toHaveText('EXERCISE AREA · 10.24 KM');
  await expect(label).toHaveAttribute('data-priority', String(PRIORITY.boundary));
  // Not an identifier, so in Sans, 12 px on a 16 px line, as every map label (design §4.2).
  const selector = `.label:not([hidden])[data-key="${KEY.boundary}"] .l1`;
  // Paused, so the label stands still: on CI's software-drawing runners the font list read empty on two runs of three,
  // with the drones moving (PR #6). Polled, and an empty read logs what the node held. A fallback font never passes.
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const fonts = async () => {
    const found = await platformFonts(page, selector);
    if (found.length === 0) {
      const seen = await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        if (!el) return { matches: 0 };
        const style = (e: Element) => `${getComputedStyle(e).display}/${getComputedStyle(e).visibility}/${getComputedStyle(e).opacity}`;
        return {
          matches: document.querySelectorAll(sel).length,
          text: el.textContent,
          nodes: Array.from(el.childNodes, (n) => n.nodeType),
          l1: style(el),
          label: style(el.parentElement!),
          box: el.getBoundingClientRect().toJSON(),
          fontsReady: document.fonts.status,
        };
      }, selector);
      console.log(`boundary label: no platform fonts read; ${JSON.stringify(seen)}`);
    }
    return found;
  };
  await expect.poll(fonts, { timeout: 20_000 }).toEqual([expect.stringMatching(/^IBM Plex Sans/)]);
  expect(await page.locator(selector).evaluate((el) => [getComputedStyle(el).fontSize, getComputedStyle(el).lineHeight])).toEqual(['12px', '16px']);
});

test('the context ring loads once, after the first frame; at the farthest zoom-out it covers the canvas, and still does in a larger window, turned and tilted (TR6, R5); Imagery: nothing fetched at load, B fetches the header and four tiles once and draws them, contours off; a failed tile keeps Relief and says so, as does a stalled one once it times out, and the next B loads it (design §4.4 F14; Review Focus 1)', { tag: '@heavy' }, async ({ page }) => {
  // Tagged @heavy by M1.5d Task 11: with it, shard 3 of the untagged tests projected past about 15 min on CI, so it
  // runs on the @heavy runners (`ci.yml`; `docs/perf/m1-5/d-measurements.md`, Step 5).
  // About 16.9 s here at its slowest, over two or more runs on one worker with the machine quiet (Task 8's suite
  // timing, pre-flight M4): a load until the ring, a zoom all the way out, a resize and a turn, each polled on frames
  // drawn in software. The larger canvas and the context ring make every Valley Watch frame costlier, and frames drawn
  // in software run ~5.5× slower on CI. M1.5d Task 3 adds the Imagery passes (a held and failed load, a second load of
  // the four tiles, three settled waits): 17.8, 19.7 and 17.1 s in three runs on one worker on a loaded machine (another
  // lane's suites alongside). Its fix round adds the stalled file's pass (m-4: a 1.5 s bound, a third load): 20.8, 21.4 and
  // 20.0 s on one worker at about 90 % CPU from other processes, so 21.4 s × 5.5 × 1.6 = 189 s. M1.5d Task 8's fix round
  // (review I-1, m-3) adds Zoom out spent on the turned map, a keyboard press, a wheel step in and a step out, and settled
  // waits: 28.9, 27.8 and 27.1 s on one worker at about 20 % CPU, so 28.9 s × 5.5 × 1.6 = 255 s. PR #10's CI fix (round
  // 2) waits out an 8 s bound on the stalled file, not 1.5 s: re-timed by the loaded rule this file keeps (two batches of
  // three runs on one worker while a second browser runs the smoke suite, the QoS watcher on), 40.9, 39.3, 40.4, 40.3,
  // 35.5 and 39.4 s, so 40.9 s × 5.5 × 1.6 = 360 s, which `onCi` doubles on CI.
  test.setTimeout(onCi(ciTimeout(40_900)));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // The north-east tile fails once (Review Focus 1), held until the test lets it go, so the map is read while the drape loads.
  let [failNe, neAsked] = [true, false];
  let releaseNe = () => {};
  const neHeld = new Promise<void>((resolve) => (releaseNe = resolve));
  await page.route('**/imagery-ne.jpg', async (route) => {
    if (!failNe) return route.continue();
    [failNe, neAsked] = [false, true];
    await neHeld;
    await route.fulfill({ status: 404, body: '' });
  });
  // The south-west tile stalls while `stallSw` holds (m-4): its request is never answered, and the page gives it up.
  let [stallSw, swStalled] = [false, false];
  await page.route('**/imagery-sw.jpg', async (route) => {
    if (!stallSw) return route.continue();
    swStalled = true;
  });
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().context !== null);
  // The notices held from here (`holdNotices`): the drape's failure notice clears itself after 4 s, and both reads of it
  // below come some steps after it shows, which a slow runner can stretch past 4 s. A shown notice still replaces the one
  // kept, and the store's count still moves with each one shown.
  await holdNotices(page);
  const timing = await page.evaluate(() => {
    const fetched = performance.getEntriesByType('resource').filter((r) => r.name.endsWith('/context.u16'));
    return { first: performance.getEntriesByName('skein-first-frame')[0]?.startTime ?? NaN, count: fetched.length, start: fetched[0]?.startTime ?? NaN };
  });
  expect(timing.count).toBe(1);
  expect(timing.start).toBeGreaterThanOrEqual(timing.first);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const stage = (await page.getByTestId('stage').boundingBox())!;
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 800);
  // The ring's outermost samples, ENU m: `ringSquare` of the Valley of Fire tile (contextRing.test.ts). The footprint holds
  // the canvas's four corners on the ground at its lowest level, then at its highest.
  const outside = () =>
    page.evaluate(() => {
      const f = window.__skeinView.footprint;
      return [0, 2, 4, 6, 8, 10, 12, 14].filter((k) => f[k] < -10225.5 || f[k] > 20455.5 || f[k + 1] < -10225.5 || f[k + 1] > 20455.5).map((k) => [f[k], f[k + 1]]);
    });
  /** The footprint's span east, m: the ring's 30,680 m at the farthest zoom-out, north up. */
  const span = () => page.evaluate(() => Math.round(window.__skeinView.footprint[2] - window.__skeinView.footprint[0]));
  // Polled, not slept on (pre-flight H7): the footprint follows the frame drawn at the new zoom. All the way out, the
  // canvas's longer side spans the ring, and no corner lies past it.
  await expect.poll(span).toBe(30680);
  expect(await outside()).toEqual([]);
  // Over the ring, beyond the exercise area, the readout gives the ring's ground (Task 6 review, amended into Task 8):
  // west of the tile, which spans the middle 517 px of the canvas here, in the visible stage beside the list.
  const left = await page.evaluate(() => window.__skeinStage.left);
  await page.mouse.move(stage.x + left + 120, stage.y + stage.height / 2 + 100);
  await expect(page.getByTestId('cursor-readout')).toHaveText(/^11S QA \d{4} \d{4} · \d+ m MSL$/);
  // A larger window: the canvas widens (the rail stays 48 px), and the limit follows it.
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect.poll(() => page.evaluate(() => window.__skeinView.width)).toBe(1872);
  await expect.poll(span).toBe(30680);
  expect(await outside()).toEqual([]);
  // At the farthest zoom Zoom out is spent. From here on, each change to either zoom button's `aria-disabled` is recorded:
  // it is written only when it changes (Task 8 review m-3).
  const zoomOut = page.getByRole('button', { name: 'Zoom out' });
  await expect(zoomOut).toHaveAttribute('aria-disabled', 'true');
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __zoomWrites: string[] }).__zoomWrites = seen;
    new MutationObserver((list) => {
      for (const m of list) seen.push(`${(m.target as HTMLElement).getAttribute('aria-label')}: ${(m.target as HTMLElement).getAttribute('aria-disabled')}`);
    }).observe(document.querySelector('.zoom')!, { attributes: true, attributeFilter: ['aria-disabled'], subtree: true });
  });
  // Turned and tilted by a right-drag: the corners' box grows, so the map zooms in and moves until it fits again.
  const big = (await page.getByTestId('stage').boundingBox())!;
  await page.mouse.move(big.x + big.width / 2, big.y + big.height / 2);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(big.x + big.width / 2 + 160, big.y + big.height / 2 - 120, { steps: 8 });
  await page.mouse.up({ button: 'right' });
  await expect.poll(() => page.evaluate(() => Math.abs(window.__skeinView.azimuth))).toBeGreaterThan(0.1);
  await expect.poll(outside).toEqual([]);
  // Turned, its east span is no longer the canvas's side along a grid line: the footprint moved with the view.
  expect(await span()).not.toBe(30680);
  // Turned, the clamp stops the zoom-out short of the north-up limit, and Zoom out is spent where it stops (Task 8 review
  // I-1): pressed until the scale stops changing, it reads spent, and one more press, from the keyboard, flies nothing.
  await framesSettled(page);
  const scaleNow = () => page.evaluate(() => window.__skeinView.mpp);
  for (let k = 0; k < 6 && (await zoomOut.getAttribute('aria-disabled')) !== 'true'; k++) {
    const [was, done] = [await scaleNow(), await page.evaluate(() => window.__skeinFlight.doneAt)];
    await zoomOut.click();
    await expect.poll(() => page.evaluate((d) => window.__skeinFlight.doneAt !== d && window.__skeinFlight.goal === null && window.__skeinFlight.asked === null, done)).toBe(true);
    await framesSettled(page);
    if (Math.abs((await scaleNow()) / was - 1) < 1e-6) break;
  }
  await expect(zoomOut).toHaveAttribute('aria-disabled', 'true');
  await zoomOut.focus();
  const spentAt = await page.evaluate(() => window.__skeinFlight.doneAt);
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => [window.__skeinFlight.asked, window.__skeinFlight.goal]), 'a spent Zoom out asks no fly').toEqual([null, null]);
  await framesSettled(page);
  expect(await page.evaluate(() => window.__skeinFlight.doneAt)).toBe(spentAt);
  await zoomOut.blur();
  // From a little short of the turned limit, a step out aims at that limit, not past it into the clamp: the fly's scale is
  // the pose's farthest (I-1). The turned limit stands at any scale and place: the levels' reaches scale, their centres hold.
  const turnedLimit = await page.evaluate(() => window.__skeinView.maxMpp);
  await page.mouse.move(big.x + big.width / 2, big.y + big.height / 2);
  for (let k = 0; k < 4 && (await scaleNow()) > turnedLimit * 0.99; k++) {
    await page.mouse.wheel(0, -200);
    await framesSettled(page);
  }
  await expect(zoomOut).not.toHaveAttribute('aria-disabled', 'true');
  const stepFrom = await page.evaluate(() => window.__skeinFlight.doneAt);
  await zoomOut.click();
  await expect.poll(() => page.evaluate((d) => window.__skeinFlight.doneAt !== d && window.__skeinFlight.goal === null && window.__skeinFlight.asked === null, stepFrom)).toBe(true);
  const aimed = await page.evaluate(() => (window.__skeinFlight as unknown as { toMpp: number }).toMpp);
  expect(Math.abs(aimed / turnedLimit - 1), `aimed at ${aimed}, the turned limit ${turnedLimit}`).toBeLessThan(1e-6);
  await framesSettled(page);
  await expect(zoomOut).toHaveAttribute('aria-disabled', 'true');
  // Through all of it each zoom button's `aria-disabled` was written only when its state changed (m-3): every record flips
  // its button, none repeats the state it had (Zoom out spent and Zoom in available when the recording began).
  const writes = await page.evaluate(() => (window as unknown as { __zoomWrites: string[] }).__zoomWrites);
  const state: Record<string, string> = { 'Zoom out': 'true', 'Zoom in': 'null' };
  const repeats = writes.filter((w) => {
    const [name, value] = w.split(': ');
    const same = state[name] === value;
    state[name] = value;
    return same;
  });
  expect(repeats, writes.join(', ')).toEqual([]);
  expect(writes.length, writes.join(', ')).toBeGreaterThan(0);
  // Imagery (design §4.4 F14; notes §6): fetched on the first switch only.
  expect(await drapeRequests(page)).toBe(0);
  await page.keyboard.press('b');
  // While it loads, its last tile held, the map stays Relief, its contours with it (E6): no drape half drawn or black.
  await expect.poll(() => neAsked, { timeout: 20_000 }).toBe(true);
  await framesSettled(page);
  expect(await page.evaluate(() => [window.__skeinStore.getState().basemap, window.__skeinStore.getState().imagery, window.__skeinSceneStats.imageryOn, window.__skeinSceneStats.contourAlpha > 0])).toEqual(['imagery', null, 0, true]);
  releaseNe();
  // The pill (the live region speaks the same words, hidden).
  await expect(page.getByTestId('toast')).toHaveText('Imagery could not be loaded: the map stays on Relief', { timeout: 20_000 });
  expect(await page.evaluate(() => [window.__skeinStore.getState().basemap, window.__skeinSceneStats.imageryOn])).toEqual(['relief', 0]);
  await framesSettled(page);
  const ground = await stageCrop(page);
  // A file that stalls (m-4): the load gives it up after the loader's bound, shortened here from `IMAGERY_FETCH_MS` so the
  // test need not wait it out; the map stays Relief and says so again, and the control leaves "loading…" for the failure.
  // The bound is each file's, the header's before the stalled tile's: short enough to save the test its 30 s, long enough
  // that the header, read between frames drawn in software, never meets it first (at 1.5 s, on a runner drawing a frame
  // about every 1.9 s, the load gave up after 2,005 ms without asking for the tile). The stalled tile asked for is asserted.
  const STALL_BOUND_MS = 8_000;
  await page.evaluate((ms) => (window.__skeinImagery.fetchMs = ms), STALL_BOUND_MS);
  stallSw = true;
  // Each state the load passes through, as the store sets it, timed in the page from before the press: read after the press
  // instead, a runner drawing in software can find the stalled file already given up (PR #10's CI read `failed` where the
  // load had to say `loading`). The state stood at `failed` from the failure above, so only a recorded change counts.
  type Recorded = { __imageryStates: [string, number][]; __imageryOff: () => void };
  await page.evaluate(() => {
    const w = window as unknown as Recorded;
    w.__imageryStates = [];
    w.__imageryOff = window.__skeinStore.subscribe((next, prev) => {
      if (next.imageryState !== prev.imageryState) w.__imageryStates.push([next.imageryState, performance.now()]);
    });
  });
  const seq = await page.evaluate(() => window.__skeinStore.getState().toastSeq);
  await page.keyboard.press('b');
  const states = () => page.evaluate(() => (window as unknown as Recorded).__imageryStates.map(([state]) => state));
  await expect.poll(states, { timeout: 20_000 }).toEqual(['loading', 'failed']);
  const recorded = await page.evaluate(() => {
    const w = window as unknown as Recorded;
    w.__imageryOff();
    return w.__imageryStates;
  });
  // The stalled tile asked for, so the files are fetched in turn and nothing after it was, and given up no sooner than the
  // bound: its fetch began at or after `loading`.
  expect([swStalled, recorded[1][1] - recorded[0][1] >= STALL_BOUND_MS], `loading at ${recorded[0][1]} ms, failed at ${recorded[1][1]} ms`).toEqual([true, true]);
  // Said again: the words shown anew (the count also moves when the last notice's time clears it).
  expect(
    await page.evaluate((was) => {
      const s = window.__skeinStore.getState();
      return [s.basemap, s.toast, s.toastSeq > was, window.__skeinSceneStats.imageryOn];
    }, seq),
  ).toEqual(['relief', 'Imagery could not be loaded: the map stays on Relief', true, 0]);
  stallSw = false;
  await page.evaluate((ms) => (window.__skeinImagery.fetchMs = ms), IMAGERY_FETCH_MS);
  // And the next B loads it.
  await page.keyboard.press('b');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().imagery !== null), { timeout: 20_000 }).toBe(true);
  await framesSettled(page);
  expect(
    await page.evaluate(() => {
      const s = window.__skeinStore.getState();
      return [s.basemap, s.layers.contours, window.__skeinSceneStats.imageryOn];
    }),
  ).toEqual(['imagery', false, 1]);
  expect(await stageCrop(page)).not.toEqual(ground);
  const fetched = await drapeRequests(page);
  await page.keyboard.press('b');
  await page.keyboard.press('b');
  expect(await drapeRequests(page)).toBe(fetched);
  // Each tile decoded as its JPEG stores it, row 0 the north, no orientation option asked of the decoder (m-6): the
  // south-west texture's first row is its JPEG's first, read again here (after the count above, which this fetch would
  // change). The shader runs each tile's v from its north edge (`imageryAt`): paused-and-still's readback proves the drape
  // north up on screen.
  expect(
    await page.evaluate(async () => {
      const drape = window.__skeinStore.getState().imagery as unknown as { tileUrl: string; textures: { image: ImageBitmap }[] };
      const blob = await (await fetch(new URL('imagery-sw.jpg', drape.tileUrl).href)).blob();
      const raw = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const row = (b: ImageBitmap, y: number) => {
        const g = new OffscreenCanvas(b.width, 1).getContext('2d')!;
        g.drawImage(b, 0, -y);
        return Array.from(g.getImageData(0, 0, b.width, 1).data.filter((_, i) => i % 4 === 0));
      };
      const [first, top, bottom] = [row(drape.textures[0].image, 0), row(raw, 0), row(raw, raw.height - 1)];
      const apart = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
      return [apart(first, top), apart(first, bottom) > 8];
    }),
  ).toEqual([0, true]);
  expect(errors).toEqual([]);
});

test("a drape that takes longer than 100 ms says so: Loading imagery… in the stage's bottom-centre status slot, neutral, announced politely, with the Layers panel closed; gone on the fallback to Relief, the failure's toast as before, none for a load that ends within its 100 ms, each later load waiting its own 100 ms, and gone once the drape draws (Q17; spec §7's 100 ms; Task 12c review M2)", async ({ page }) => {
  // 4.5, 4.6 and 4.6 s in three runs on one worker at about 64 % CPU (other sessions alongside): a Valley Watch load, three
  // drape loads, two of them held, and a test clock for the 100 ms. 4.6 s × 5.5 × 1.6 is under the 60 s floor.
  test.setTimeout(onCi(ciTimeout(4_600)));
  // The south-west tile, held until the test lets it go or answered at once: failed the first two times, answered the third.
  let [fail, hold, asked] = [true, true, false];
  let release = () => {};
  await page.route('**/imagery-sw.jpg', async (route) => {
    const held = new Promise<void>((resolve) => (release = resolve));
    asked = true;
    if (hold) await held;
    if (fail) await route.fulfill({ status: 404, body: '' });
    else await route.continue();
  });
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  expect(await page.getByTestId('layers-panel').count(), 'the Layers panel closed').toBe(0);
  const cue = page.getByTestId('imagery-status');
  const announce = page.getByTestId('imagery-announce');
  // The polite region is on the page, empty, before anything loads: one that mounts with its words may never be read.
  await expect(announce).toHaveText('');
  expect([await announce.getAttribute('role'), await announce.getAttribute('aria-live')]).toEqual(['status', null]);
  // The page's timers on a test clock from the press, so the 100 ms is read exactly whatever the machine's load (a busy
  // main thread would let any shorter wait pass on the wall clock): none at 99 ms, the cue at 100.
  await page.clock.install();
  // Paused a minute past the page's own clock as read: the clock runs on from `install` until the pause is applied, and a
  // slow runner's round trips there outlasted a second ("Cannot fast-forward to the past", the sweep with slow frames). The
  // jump fires each due timer once, before the press; the 100 ms is then read on the paused clock alone.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
  await page.keyboard.press('b');
  expect(await page.evaluate(() => window.__skeinStore.getState().imageryState)).toBe('loading');
  await page.clock.runFor(99);
  expect([await cue.count(), await announce.textContent()], 'nothing yet, 99 ms on').toEqual([0, '']);
  await page.clock.runFor(1);
  await expect(cue).toHaveText('Loading imagery…');
  await expect(announce).toHaveText('Loading imagery…');
  await page.clock.resume();
  // The slot a long seek's status takes, bottom centre of the visible stage, in its neutral pill: the text ink, no hue.
  expect(await page.locator('.stage-bottom [data-testid="imagery-status"]').count()).toBe(1);
  const look = await cue.evaluate((el) => {
    const s = getComputedStyle(el);
    const root = getComputedStyle(document.documentElement);
    const r = el.getBoundingClientRect();
    const stage = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
    const v = (window as unknown as { __skeinStage: { left: number; right: number; bottom: number } }).__skeinStage;
    const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.trim().slice(i, i + 2), 16)).join(', ')})`;
    return { ink: s.color === rgb(root.getPropertyValue('--text')), centre: Math.abs((r.left + r.right) / 2 - (stage.left + (v.left + v.right) / 2)), bottom: Math.round(stage.top + v.bottom - r.bottom), hidden: el.getAttribute('aria-hidden') };
  });
  expect(look.ink, 'the text ink').toBe(true);
  expect(look.centre, 'centred in the visible stage').toBeLessThanOrEqual(1);
  expect(look.bottom, '16 px over its foot').toBe(16);
  expect(look.hidden, 'the pill hidden from assistive technology, which hears the region').toBe('true');
  // The drape fails: the map stays Relief, the failure's neutral toast says so as before, and the cue goes with the load.
  await expect.poll(() => asked).toBe(true);
  release();
  await expect(page.getByTestId('toast')).toHaveText('Imagery could not be loaded: the map stays on Relief', { timeout: 20_000 });
  await expect(cue).toHaveCount(0);
  await expect(announce).toHaveText('');
  // Asked again and failed at once, the page's clock still: a load that ends within its 100 ms shows nothing, and its timer
  // goes with it, so nothing shows once the 100 ms is past either.
  [fail, hold, asked] = [true, false, false];
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
  await page.keyboard.press('b');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().imageryState)).toBe('failed');
  expect([await cue.count(), await announce.textContent()], 'a load ended within its 100 ms').toEqual([0, '']);
  await page.clock.runFor(200);
  expect([await cue.count(), await announce.textContent()], 'its timer gone with it').toEqual([0, '']);
  // Asked a third time and held: a later load waits its own 100 ms, whatever the loads before it left; then answered, the
  // cue goes once the drape is drawn.
  [fail, hold, asked] = [false, true, false];
  await page.keyboard.press('b');
  expect(await page.evaluate(() => window.__skeinStore.getState().imageryState)).toBe('loading');
  await page.clock.runFor(99);
  expect([await cue.count(), await announce.textContent()], 'a later load: nothing yet, 99 ms on').toEqual([0, '']);
  await page.clock.runFor(1);
  await expect(cue).toHaveText('Loading imagery…');
  await expect(announce).toHaveText('Loading imagery…');
  await page.clock.resume();
  await expect.poll(() => asked).toBe(true);
  release();
  await expect.poll(() => page.evaluate(() => window.__skeinSceneStats.imageryOn), { timeout: 20_000 }).toBe(1);
  await expect(cue).toHaveCount(0);
  await expect(announce).toHaveText('');
});

/** How many of the drape's files the page has fetched: its header and its four tiles (resource timing). */
function drapeRequests(page: Page): Promise<number> {
  return page.evaluate(() => performance.getEntriesByType('resource').filter((e) => /\/imagery(-(sw|se|nw|ne)\.jpg|\.json)$/.test(new URL(e.name).pathname)).length);
}

/** The mean luminance of a 64 × 64 px crop at the visible stage's centre, to 0.1: what the ground there draws. */
async function stageCrop(page: Page): Promise<number> {
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const v = await page.evaluate(() => window.__skeinStage);
  const [x, y] = [stage.x + (v.left + v.right) / 2, stage.y + (v.top + v.bottom) / 2];
  const { data } = decodePng(await page.screenshot({ clip: { x: x - 32, y: y - 32, width: 64, height: 64 } }));
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  return Math.round((sum / (data.length / 4)) * 10) / 10;
}

// Rendering on demand (Task 8b, controller ruling CD1): the canvas draws a frame only when what it shows changes, and frame
// after frame only while something moves (`scene/pace.ts`). `window.__skeinRender.frames` counts the frames it draws.

/** A wait for what a frame drawn in software shows: about a second a frame on CI, and a shader compiled for a new mesh. */
const FRAME_WAIT = { timeout: 20_000 };

/** The frames the canvas has drawn so far. */
const framesDrawn = (page: Page) => page.evaluate(() => window.__skeinRender.frames);

/** One frame's time here, ms: a frame asked for, timed until it is drawn. */
function frameMs(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const f0 = window.__skeinRender.frames;
    const t0 = performance.now();
    window.__skeinRender.request();
    while (window.__skeinRender.frames === f0) await new Promise((resolve) => setTimeout(resolve, 2));
    return performance.now() - t0;
  });
}

/**
 * The frames drawn over a still window, once the canvas has had time to settle: the last span's interpolation and the
 * labels' owed frames, at most two within their next text read (`FIGURE_MS`: a furniture read, then the figures' refresh),
 * a few frames each. The window is 1 s, or four frames where a frame takes longer: on CI a frame drawn in software takes
 * about a second, where a 1 s window would pass a canvas drawing continuously.
 */
async function framesWhileStill(page: Page, frame: number, windowMs = 1000): Promise<number> {
  await page.waitForTimeout(FIGURE_MS + 3 * frame + 500);
  const before = await framesDrawn(page);
  await page.waitForTimeout(Math.max(windowMs, 4 * frame));
  return (await framesDrawn(page)) - before;
}

/**
 * Over one still window, waited for as `framesWhileStill` waits: the frames the canvas drew, and the animation frames the
 * page asked for (`__rafCalls`, which an init script counts).
 */
async function stillCounts(page: Page, frame: number, windowMs: number): Promise<{ frames: number; rafs: number }> {
  const read = () => page.evaluate(() => [window.__skeinRender.frames, (window as unknown as { __rafCalls: number }).__rafCalls]);
  await page.waitForTimeout(FIGURE_MS + 3 * frame + 500);
  const [frames, rafs] = await read();
  await page.waitForTimeout(Math.max(windowMs, 4 * frame));
  const [framesAfter, rafsAfter] = await read();
  return { frames: framesAfter - frames, rafs: rafsAfter - rafs };
}

/**
 * The paused-and-still test's window, ms: a redraw at 1 Hz (a label's second ticking) draws at least twice in it, and one at
 * 0.4 Hz at least once; a slower one may draw none (Task 5 review m-7; Task 8 review m-6). With the labels' owed frames
 * waited out before it (`framesWhileStill`), the canvas then draws nothing at all.
 */
const STILL_WINDOW_MS = 2500;

/**
 * Keep the red toast up from now on (its 8 s time, which CI's pace can outlast, closes nothing): only its closing call is
 * swallowed, a swap of the action, which draws nothing (`drawnChange`); an acknowledgment still drops its entries. The
 * function returned lets it go.
 */
async function holdAlertToast(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(() => {
    const w = window as unknown as { __skeinShowAlertToast: (t: unknown) => void };
    const show = window.__skeinStore.getState().showAlertToast;
    w.__skeinShowAlertToast = show;
    window.__skeinStore.setState({ showAlertToast: (t: unknown) => (t === null ? undefined : show(t)) });
  });
  return async () => {
    await page.evaluate(() => {
      const w = window as unknown as { __skeinShowAlertToast: (t: unknown) => void };
      window.__skeinStore.setState({ showAlertToast: w.__skeinShowAlertToast });
    });
  };
}

/** How many of a PNG's pixels are near white (each channel at least 235), and its mean channel value. */
function pixels(png: Buffer): { white: number; mean: number } {
  const { data } = decodePng(png);
  let white = 0;
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] >= 235 && data[i + 1] >= 235 && data[i + 2] >= 235) white++;
    sum += data[i] + data[i + 1] + data[i + 2];
  }
  return { white, mean: sum / ((data.length / 4) * 3) };
}

/** The readback's samples (`drapeReference`): where, which quadrant, on a seam or not, the color each should be, and the other mappings' green. */
type DrapeRef = { x: number[]; y: number[]; quad: number[]; seam: number[]; want: number[][]; alt: number[][]; mpp: number; buffer: number[] };

/**
 * In the page: the samples of the drape on screen, masked, and what each should show, from the JPEGs the drape was decoded
 * from (M1.5d Task 3 review I-1). Each sample bilinear between texel centres, clamped at its tile's edges, through the
 * header's tone into Relief's linear mix of `terrainBase` and `terrainLit`, sRGB-encoded once: the shader's path, computed
 * apart from it. Every mark within 28 px and every element over the stage is masked; inside the visible stage less 80 px, a
 * px in every 5 × 5 and every px within 3 px of the seams. For each, the green channel the other mappings would draw: the
 * four tiles, and its own turned north to south.
 */
async function drapeReference({ base, lit }: { base: string; lit: string }): Promise<DrapeRef> {
  const drape = window.__skeinStore.getState().imagery as unknown as {
    tileUrl: string;
    header: { origin_e: number; origin_n: number; size_m: number; px: number; tone: { lo: number; hi: number; gamma: number }; tiles: { file: string }[] };
  };
  const h = drape.header;
  const at = new URL('imagery.json', drape.tileUrl).href;
  // Each tile's luma as its file stores it, row 0 the north, decoded here without the app's decoder; kept for the next pass.
  const kept = window as unknown as { __skeinDrapeLumas?: Uint8Array[] };
  kept.__skeinDrapeLumas ??= await Promise.all(
    h.tiles.map(async (t) => {
      const bmp = await createImageBitmap(await (await fetch(new URL(t.file, at).href)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const g = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
      g.drawImage(bmp, 0, 0);
      const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
      const out = new Uint8Array(bmp.width * bmp.height);
      for (let i = 0; i < out.length; i++) out[i] = d[i * 4];
      return out;
    }),
  );
  const lumas = kept.__skeinDrapeLumas;
  const lin = (hex: string) =>
    [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
  const enc = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255;
  const [b, l] = [lin(base), lin(lit)];
  const tone = (v: number) => Math.min(1, Math.max(0, (v - h.tone.lo) / (h.tone.hi - h.tone.lo))) ** h.tone.gamma;
  const [px, half] = [h.px, h.size_m / 2];
  // Tile k at (u, v), v northward here, bilinear between texel centres, clamped at its edges.
  const sample = (k: number, u: number, v: number) => {
    const L = lumas[k];
    const sx = Math.min(px - 1, Math.max(0, u * px - 0.5));
    const sy = Math.min(px - 1, Math.max(0, v * px - 0.5));
    const [x0, y0] = [Math.floor(sx), Math.floor(sy)];
    const [x1, y1] = [Math.min(px - 1, x0 + 1), Math.min(px - 1, y0 + 1)];
    const [fx, fy] = [sx - x0, sy - y0];
    const row = (y: number) => (px - 1 - y) * px;
    const s0 = L[row(y0) + x0] * (1 - fx) + L[row(y0) + x1] * fx;
    const s1 = L[row(y1) + x0] * (1 - fx) + L[row(y1) + x1] * fx;
    return s0 * (1 - fy) + s1 * fy;
  };
  const color = (luma: number) => {
    const t = tone(luma);
    return b.map((bb, i) => enc(bb + (l[i] - bb) * t));
  };
  const stage = document.querySelector('[data-testid="stage"]')!;
  const canvas = stage.querySelector('canvas')!;
  const [cr, sr] = [canvas.getBoundingClientRect(), stage.getBoundingClientRect()];
  const f = window.__skeinView.footprint;
  // The canvas's corners on the ground (`footprintInto`): bottom left, bottom right, top right, top left.
  const [tle, tln, tre, trn, ble, bln] = [f[6], f[7], f[4], f[5], f[0], f[1]];
  const ground = (x: number, y: number) => {
    const [a, c] = [(x - cr.left + 0.5) / cr.width, (y - cr.top + 0.5) / cr.height];
    return [tle + a * (tre - tle) + c * (ble - tle), tln + a * (trn - tln) + c * (bln - tln)];
  };
  const m = window.__skeinMarks;
  const marks = Array.from({ length: m.count }, (_, i) => [sr.left + m.x[i], sr.top + m.y[i]]);
  const big = sr.width * sr.height * 0.25;
  const overlays = [...stage.querySelectorAll('*')]
    .filter((el) => el !== canvas && !el.contains(canvas) && getComputedStyle(el).visibility !== 'hidden')
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0 && r.width * r.height < big);
  const clear = (x: number, y: number) =>
    marks.every(([mx, my]) => Math.hypot(mx - x, my - y) > 28) && overlays.every((r) => x < r.left - 4 || x > r.right + 4 || y < r.top - 4 || y > r.bottom + 4);
  const mpp = window.__skeinView.mpp;
  const out: DrapeRef = { x: [], y: [], quad: [], seam: [], want: [], alt: [], mpp, buffer: [canvas.width, canvas.height, cr.width, cr.height, cr.left, cr.top] };
  const v = window.__skeinStage;
  const [x0, x1, y0, y1] = [Math.ceil(sr.left + v.left + 80), Math.floor(sr.left + v.right - 80), Math.ceil(sr.top + v.top + 80), Math.floor(sr.top + v.bottom - 80)];
  const add = (x: number, y: number, seam: number) => {
    if (!clear(x + 0.5, y + 0.5)) return;
    const [e, n] = ground(x, y);
    const [gx, gy] = [(e - h.origin_e) / half, (n - h.origin_n) / half];
    if (!(gx >= 0 && gx <= 2 && gy >= 0 && gy <= 2)) return;
    const [qx, qy] = [Math.min(1, Math.floor(gx)), Math.min(1, Math.floor(gy))];
    const [q, u, vv] = [qy * 2 + qx, gx - qx, gy - qy];
    out.x.push(x);
    out.y.push(y);
    out.quad.push(q);
    out.seam.push(seam);
    out.want.push(color(sample(q, u, vv)));
    out.alt.push([0, 1, 2, 3].map((k) => color(sample(k, u, vv))[1]).concat(color(sample(q, u, 1 - vv))[1]));
  };
  for (let y = y0; y <= y1; y += 5) for (let x = x0; x <= x1; x += 5) add(x, y, 0);
  // Every px within 3 of the seams, where the tiles meet: e or n at origin + half.
  const mid = [h.origin_e + half, h.origin_n + half];
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const [e, n] = ground(x, y);
      if (Math.abs(e - mid[0]) <= 3 * mpp || Math.abs(n - mid[1]) <= 3 * mpp) add(x, y, 1);
    }
  return out;
}

const median = (a: number[]) => {
  const s = [...a].sort((p, q) => p - q);
  return s.length === 0 ? NaN : s[Math.floor(s.length / 2)];
};
const percentile = (a: number[], p: number) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length === 0 ? NaN : s[Math.min(s.length - 1, Math.floor(s.length * p))];
};

/**
 * The drape on screen read back against its JPEGs' own bytes (M1.5d Task 3 review I-1), from a flat map north up with the
 * drape loaded: every toggled layer off, zoomed about the drape's centre, where its four tiles meet, until a px is under 2 m.
 * Twice: north up, then turned about 39° by a right-drag, not tilted, so the seams cross the GPU's 2 × 2 derivative quads in
 * every parity and a seam a quad straddles cannot hide between quads (the `fract` atlas seam does, north up). Each quadrant
 * shows its own tile and no other, rows north (the least error of the five mappings), through the header's tone into
 * Relief's range: median error at most 1 of 255, p90 at most 3; along the seams, median at most 1 and p99 at most 3. It
 * leaves the map zoomed, turned and its layers off.
 */
async function drapeReadback(page: Page): Promise<void> {
  await page.evaluate(() => {
    const s = window.__skeinStore;
    s.setState({ layers: Object.fromEntries(Object.keys(s.getState().layers).map((k) => [k, false])) as ReturnType<TestStore['getState']>['layers'] });
  });
  await framesSettled(page);
  const centre = await page.evaluate(([e, n]) => {
    const f = window.__skeinView.footprint;
    const r = document.querySelector('[data-testid="stage"] canvas')!.getBoundingClientRect();
    const [tle, tln, tre, trn, ble, bln] = [f[6], f[7], f[4], f[5], f[0], f[1]];
    const [ax, ay, bx, by] = [tre - tle, trn - tln, ble - tle, bln - tln];
    const det = ax * by - ay * bx;
    const [dx, dy] = [e - tle, n - tln];
    return { x: r.left + ((dx * by - dy * bx) / det) * r.width, y: r.top + ((ax * dy - ay * dx) / det) * r.height };
  }, [5115, 5115]);
  await page.mouse.move(centre.x, centre.y);
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -600);
  await expect.poll(() => page.evaluate(() => window.__skeinView.mpp), FRAME_WAIT).toBeLessThan(2);
  await framesSettled(page);
  expect(await page.evaluate(() => [window.__skeinView.mode, Math.abs(window.__skeinView.azimuth) < 1e-9, window.__skeinSceneStats.imageryOn])).toEqual(['map', true, 1]);
  for (const pass of ['north up', 'turned']) {
    if (pass === 'turned') {
      const st = (await page.getByTestId('stage').boundingBox())!;
      await page.mouse.move(st.x + st.width / 2 + 100, st.y + st.height / 2 + 100);
      await page.mouse.down({ button: 'right' });
      await page.mouse.move(st.x + st.width / 2 + 180, st.y + st.height / 2 + 100, { steps: 8 });
      await page.mouse.up({ button: 'right' });
      await page.mouse.move(centre.x, centre.y);
      await framesSettled(page);
      // Turned, not tilted: the footprint's two levels lie within 0.25 m of each other.
      const turn = await page.evaluate(() => {
        const v = window.__skeinView;
        return { azimuth: v.azimuth, apart: Math.max(...Array.from({ length: 8 }, (_, i) => Math.abs(v.footprint[i] - v.footprint[i + 8]))), mode: v.mode };
      });
      expect([Math.abs(turn.azimuth) > 0.05, turn.apart < 0.25, turn.mode], `turned ${((turn.azimuth * 180) / Math.PI).toFixed(1)}°, levels ${turn.apart.toFixed(2)} m apart`).toEqual([true, true, 'map']);
    }
    const shot = decodePng(await page.screenshot());
    const ref = await page.evaluate(drapeReference, { base: COLORS.terrainBase, lit: COLORS.terrainLit });
    // The drawing buffer is the CSS canvas, px for px, at whole page px.
    expect([ref.buffer[0], ref.buffer[1], ref.buffer.slice(4).every(Number.isInteger)]).toEqual([ref.buffer[2], ref.buffer[3], true]);
    const got = ref.x.map((x, i) => {
      const o = (ref.y[i] * shot.width + x) * 4;
      return [shot.data[o], shot.data[o + 1], shot.data[o + 2]];
    });
    const err = got.map((g, i) => Math.max(...g.map((c, ch) => Math.abs(c - ref.want[i][ch]))));
    const quads = [0, 1, 2, 3].map((q) => {
      const idx = ref.quad.flatMap((qq, i) => (qq === q && ref.seam[i] === 0 ? [i] : []));
      const e = idx.map((i) => err[i]);
      const altP90 = [0, 1, 2, 3, 4].map((k) => Math.round(percentile(idx.map((i) => Math.abs(got[i][1] - ref.alt[i][k])), 0.9) * 100) / 100);
      return { n: idx.length, median: median(e), p90: percentile(e, 0.9), altP90 };
    });
    const se = ref.seam.flatMap((s, i) => (s === 1 ? [err[i]] : []));
    const seam = { n: se.length, median: median(se), p90: percentile(se, 0.9), p99: percentile(se, 0.99), over3: se.filter((x) => x > 3).length };
    console.log(`drape readback, ${pass} (${ref.mpp.toFixed(3)} m per px): ${JSON.stringify({ quads, seam })}`);
    quads.forEach((r, q) => {
      expect(r.n, `${pass}: quadrant ${q}'s samples`).toBeGreaterThan(500);
      // Its own tile, and none other, nor itself turned north to south: the least error of the five.
      expect(r.altP90.indexOf(Math.min(...r.altP90)), `${pass}: quadrant ${q}'s best match among ${JSON.stringify(r.altP90)}`).toBe(q);
      expect([r.median <= 1, r.p90 <= 3], `${pass}: quadrant ${q}'s error, median ${r.median.toFixed(2)}, p90 ${r.p90.toFixed(2)}`).toEqual([true, true]);
    });
    // No line along a seam: even 1 px of a 7 px band drawn wrong shows in its 99th percentile.
    expect([seam.n > 500, seam.median <= 1, seam.p99 <= 3], `${pass}: the seams, ${seam.n} px, median ${seam.median.toFixed(2)}, p99 ${seam.p99.toFixed(2)}`).toEqual([true, true, true]);
  }
}

test('paused and still, the canvas draws nothing, a drone selected, in Truth, the Alerts panel, a lost square and the red toast up too, Imagery on, its drape then read back against its JPEGs north up and turned, then the MGRS grid on; playing, it draws frame after frame (Task 8b, CD1; M1.5c Review Focus 3; M1.5d Review Focus 5; M1.5d Task 3 review I-1)', { tag: '@heavy' }, async ({ page }) => {
  // A Valley Watch load until the ring, and five still windows of 2.5 s (Task 5 review m-7; M1.5c Task 8 added the one
  // with the Alerts panel, a lost square and the red toast; Task 11 the one in Truth), their waits scaling with the
  // frame's time: 27.4–30.6 s in three runs on one worker on a loaded machine (Task 11). Frames drawn in software run ~5.5×
  // slower on CI: 30.6 s × 5.5 × 1.6 = 270 s. M1.5d Task 2's waits before each window are 0.5 s longer (`FIGURE_MS` 1000):
  // 27.9, 29.1 and 27.9 s in three runs on one worker at about 40 % CPU, so the budget keeps the 30.6 s measured under load.
  // M1.5d Task 3 adds the drape's load and a sixth window, about 6.4 s of the run: 42.4, 44.5 and 42.6 s in three runs on
  // one worker on a loaded machine (another lane's suites alongside; a frame took 525 ms, so each window's waits about
  // 5.6 s), so 44.5 s × 5.5 × 1.6 = 392 s. Its fix round adds the drape's readback (a zoom, a turn, two screenshots read
  // against the decoded JPEGs, five settled waits): 56.0, 59.6 and 57.1 s on one worker at about 90 % CPU from other
  // processes, so 59.6 s × 5.5 × 1.6 = 525 s. M1.5d Task 4 adds a seventh window after the readback, the MGRS grid on:
  // without the readback, 41.1, 40.1 and 40.1 s in three runs on one worker at about 56 % CPU; with it, 59.4, 55.1 and
  // 53.7 s at about 45 % CPU. The budget keeps the readback's 59.6 s at 90 % CPU and the window's 5.6 s at that load:
  // 65.2 s, so 65.2 s × 5.5 × 1.6 = 574 s.
  test.setTimeout(onCi(ciTimeout(65_200)));
  await page.setViewportSize({ width: 1600, height: 900 });
  // Every animation frame the page asks for, counted (M1.5d Task 10): the stage chrome steps with the canvas's frames and the
  // pointer, so a still page runs no loop of its own.
  await page.addInitScript(() => {
    const w = window as unknown as { __rafCalls: number };
    const raf = window.requestAnimationFrame.bind(window);
    w.__rafCalls = 0;
    window.requestAnimationFrame = (cb) => (w.__rafCalls++, raf(cb));
  });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().context !== null && (window.__skeinStore.getState().curr?.tick ?? 0) > 30);
  // The positive control: playing, the counter counts frame after frame.
  const playing = await framesDrawn(page);
  await expect.poll(async () => (await framesDrawn(page)) - playing, { timeout: 30_000 }).toBeGreaterThanOrEqual(4);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const frame = await frameMs(page);
  // Nothing at all once the labels' owed frame is drawn, over a window a 1 Hz redraw would draw in twice (Task 5 review m-7).
  // And no animation frame asked for in it beyond the labels' owed frame and its echo, the pointer off the stage (it has not
  // moved onto it): the compass, the scale bar, the zoom pair and the cursor readout once ran a loop each, about 120 asks a
  // second each (M1.5a carry; M1.5d Task 10).
  const still = await stillCounts(page, frame, STILL_WINDOW_MS);
  expect(still.frames, 'frames paused and still').toBe(0);
  expect(still.rafs, 'animation frames asked for, paused and still').toBeLessThanOrEqual(4);
  // A drone selected: its query and its footprint answer twice a second, for the same tick, and draw nothing new.
  await page.evaluate(() => window.__skeinStore.getState().select({ kind: 'drone', id: 1 }));
  await page.waitForFunction(() => window.__skeinStore.getState().droneInfo?.id === 1);
  expect(await framesWhileStill(page, frame, STILL_WINDOW_MS), 'frames paused, a drone selected').toBe(0);
  // Nothing selected and still again, then played: the store's change alone starts it drawing frame after frame.
  await page.evaluate(() => window.__skeinStore.getState().select(null));
  expect(await framesWhileStill(page, frame, STILL_WINDOW_MS), 'frames paused, the selection cleared').toBe(0);
  // Truth (M1.5c Task 11; design §4.5): the untracked vehicles' bold ghosts over the picture, labeled NOT IN PICTURE, and
  // the lens bar's count, which the label layer writes only when it changes: none asks for a frame once drawn. Before the
  // alerts' window: the red toast raised there, once let go, closes 8 s after its raise, a drawn change that would land in
  // a window after it. Then back to the operator picture.
  await page.evaluate(() => window.__skeinStore.getState().setLens('truth'));
  await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'truth');
  await expect(page.getByTestId('untracked-count')).toHaveCount(1);
  await expect(page.locator('.label:not([hidden])').filter({ hasText: 'NOT IN PICTURE' }).first()).toBeVisible(FRAME_WAIT);
  expect(await framesWhileStill(page, frame, STILL_WINDOW_MS), 'frames paused in Truth, its untracked ghosts and the count drawn').toBe(0);
  await page.evaluate(() => window.__skeinStore.getState().setLens('picture'));
  await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'picture');
  // The alerts drawn and the chrome that reads them (M1.5c Task 8; Review Focus 3): the Alerts panel open (its read at `FIGURE_HZ`),
  // a lost track's square on the map with its label, and the red toast raised through the store and held up past its 8 s.
  // None of them asks for a frame once drawn, and no frame loop writes the store. Valley Watch loses no track with no
  // neighbor (Task 1 review), so the loss is put in the log by hand, at the tick shown, beside the ground station.
  await page.keyboard.press('n');
  await expect(page.getByTestId('alerts-panel')).toBeVisible();
  const release = await holdAlertToast(page);
  await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    const { e, n } = (s.session as unknown as { scenario: { ground_station: { e: number; n: number } } }).scenario.ground_station;
    const tick = s.curr!.tick;
    const drop = { tick, kind: { TrackDropped: { track: { origin: 99, seq: 99 }, number: 999, last_measured: { e: e + 600, n: n + 600, tick: tick - 1 }, neighbor: null } } };
    window.__skeinStore.setState({ events: [...s.events, drop] });
    s.showAlertToast({ entries: [{ ackKey: 'lost:1:1@1', key: 'lost:1:1', number: 1, track: { origin: 1, seq: 1 }, e: 0, n: 0 }], onset: 1 });
  });
  await expect(page.getByTestId('alert-toast')).toBeVisible();
  await expect
    .poll(() => page.evaluate((lost) => Array.from({ length: window.__skeinMarks.count }, (_, i) => i).some((i) => window.__skeinMarks.kind[i] === lost && window.__skeinMarks.a[i] === 999), MARK.lost), FRAME_WAIT)
    .toBe(true);
  await expect(page.locator(`.label:not([hidden])[data-key="${KEY.lost + 999}"]`)).toHaveText('T999LOST · LAST MEASURED ' + formatClock((await page.evaluate(() => window.__skeinStore.getState().curr!.tick)) - 1, 10), FRAME_WAIT);
  expect(await framesWhileStill(page, frame, STILL_WINDOW_MS), 'frames paused, the Alerts panel, a lost square and a toast up').toBe(0);
  // Imagery on (M1.5d Task 3; Review Focus 5), the red toast still held: the drape's arrival and the contours it turns off
  // draw their frames, then the canvas draws at most the labels' owed frame. No loop runs for the drape.
  await page.keyboard.press('b');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().imagery !== null), FRAME_WAIT).toBe(true);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  expect(await page.evaluate(() => window.__skeinStore.getState().basemap)).toBe('imagery');
  expect(await framesWhileStill(page, frame, STILL_WINDOW_MS), 'frames paused, Imagery on').toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => window.__skeinSceneStats.imageryOn), 'the drape drawn').toBe(1);
  // What the drape draws, read back against its JPEGs (Task 3 review I-1): the view is the flat, north-up map here, and
  // nothing after the readback needs it back (the grid's window and the play below take the view it leaves).
  await drapeReadback(page);
  // The MGRS grid on (M1.5d Task 4; Review Focus 5), after the readback, which masks no grid line and leaves every layer
  // off: its lines and figures draw their frame, then the canvas draws at most the labels' owed frame. No loop runs for the
  // grid; its figures move with the camera alone.
  await page.evaluate(() => window.__skeinStore.getState().toggleLayer('grid'));
  await expect.poll(() => page.evaluate(() => window.__skeinSceneStats.gridSegments), FRAME_WAIT).toBeGreaterThan(0);
  expect(await framesWhileStill(page, frame, STILL_WINDOW_MS), 'frames paused, the MGRS grid on').toBeLessThanOrEqual(1);
  await release();
  const paused = await framesDrawn(page);
  await page.evaluate(() => window.__skeinStore.getState().play());
  await expect.poll(async () => (await framesDrawn(page)) - paused, { timeout: 30_000 }).toBeGreaterThanOrEqual(4);
});

test('after a paused seek lands, the labels show its figures within FIGURE_MS and a frame or two (Task 8b)', async ({ page }) => {
  // About 5.9 s here at its slowest of three (5.9 s each, one worker, about 40 % CPU; 2.4 s while the figures' read was
  // 500 ms: its waits and its quiet tick follow `FIGURE_MS`); frames drawn in software run ~5.5× slower on CI, so
  // 5.9 s × 5.5 × 1.6 = 52 s, under the 60 s floor.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(5_900 * 5.5 * 1.6))));
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const labels = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>('.label:not([hidden])')].map((e) => [e.dataset.key!, e.textContent!])));
  /** Seek, paused, and read the labels once the figures are read again: in a frame asked for past their next read (`FIGURE_MS`). */
  const settledAt = async (tick: number) => {
    await page.evaluate(async (t) => {
      const s = window.__skeinStore.getState();
      s.pause();
      await s.seek(t);
    }, tick);
    await page.waitForTimeout(FIGURE_MS + 100);
    const f = await framesDrawn(page);
    await page.evaluate(() => window.__skeinRender.request());
    await expect.poll(() => framesDrawn(page), FRAME_WAIT).toBeGreaterThan(f);
    return labels();
  };
  // At tick 100 the badge by the ground station reads 5 SEARCHING; at 200, under the same key, 3 SEARCHING (measured).
  const at100 = await settledAt(100);
  const at200 = await settledAt(200);
  const key = Object.keys(at100).find((k) => k in at200 && at100[k] !== at200[k]);
  expect(key, 'a label that keeps its key and changes its words between the two ticks').toBeDefined();
  // A whole figures' tick (`FIGURE_MS`) after the last read, a frame asked for reads the figures again; the seek back lands
  // within the next tick, so its figures wait for the next read: a frame the canvas must ask for itself, with nothing moving
  // (a furniture read, owed at `QUERY_MS`, may come first and keeps the old words). The landing's own frame still shows the
  // old words, which pins that premise (Task 8b review M3), where the runner draws that frame within the tick. Times are
  // taken in the page, from a task just after each frame's work (its labels placed).
  const shown = await page.evaluate(
    async ({ key, want, figureMs }) => {
      const store = window.__skeinStore;
      const render = window.__skeinRender;
      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const text = () => document.querySelector(`.label:not([hidden])[data-key="${key}"]`)?.textContent;
      /** When the canvas has drawn past `frames`. */
      const drawnAfter = async (frames: number) => {
        while (render.frames <= frames) await sleep(2);
        return performance.now();
      };
      // Quiet for a whole tick, no frame drawn (an owed one included), so the next frame reads the figures.
      for (let quiet = -1; quiet !== render.frames; ) {
        quiet = render.frames;
        await sleep(figureMs + 50);
      }
      // Two frames asked for back to back: the first reads the figures; the second waits for the first to be drawn, so the
      // time between them is this runner's frame, drawing included (a frame asked for after a rest is only the wait for the
      // next animation frame).
      let f = render.frames;
      render.request();
      const read = await drawnAfter(f);
      f = render.frames;
      render.request();
      const frame = (await drawnAfter(f)) - read;
      const landed = new Promise<{ at: number; frames: number }>((resolve) => {
        const off = store.subscribe((next, prev) => {
          if (next.seeks === prev.seeks) return;
          off();
          resolve({ at: performance.now(), frames: render.frames });
        });
      });
      void store.getState().seek(100);
      const { at, frames } = await landed;
      const landing = await drawnAfter(frames);
      const early = text();
      while (text() !== want && performance.now() - at < 30_000) await sleep(2);
      return { ms: performance.now() - at, frame, gap: landing - read, early, text: text() };
    },
    { key: key!, want: at100[key!], figureMs: FIGURE_MS },
  );
  // On any runner, the landed words show.
  expect(shown.text).toBe(at100[key!]);
  test.info().annotations.push({ type: 'timing', description: `read to the landing's frame ${Math.round(shown.gap)} ms; a frame ${Math.round(shown.frame)} ms; landed words after ${Math.round(shown.ms)} ms` });
  // The premise and the bound, where the landing's frame came well inside the tick after the read (50 ms spare for the
  // times taken just after each frame). A runner slower than that draws the landing's frame on or past the next read, so
  // that frame reads the figures itself: noted, and the owed frame left to the unit replay (LabelLayer.test.ts, C1).
  const spare = 50;
  if (shown.gap < FIGURE_MS - spare) {
    expect(shown.early, `the landing's own frame, ${Math.round(shown.gap)} ms after the read, keeps the words read before it`).toBe(at200[key!]);
    expect(shown.ms, `landed figures after ${Math.round(shown.ms)} ms (a frame: ${Math.round(shown.frame)} ms)`).toBeLessThanOrEqual(FIGURE_MS + 2 * shown.frame + 50);
  } else {
    test.info().annotations.push({
      type: 'note',
      description: `the landing's frame came ${Math.round(shown.gap)} ms after the figures' read (a frame: ${Math.round(shown.frame)} ms), not within FIGURE_MS less ${spare} ms: it could read them itself, so only the landed words are checked`,
    });
  }
});

// Task 8b review C1: a card that opens or closes reads the furniture off the figures' tick. Read on two clocks, the label
// layer owed a frame to each by turns, and a paused canvas drew about 4 frames a second for as long as it stayed. With two
// rates (D4) the furniture is read with every figure refresh and every `QUERY_MS` besides: at most two owed frames, then
// none, which `framesWhileStill` waits out.
test('play, click a drone (the card opens), pause: the canvas settles and draws at most 2 frames a second; so does Esc just after a paused selection (Task 8b review C1)', { tag: '@heavy' }, async ({ page }) => {
  // Tagged @heavy by M1.5d Task 11: with it, shard 3 of the untagged tests projected past about 15 min on CI, so it
  // runs on the @heavy runners (`ci.yml`; `docs/perf/m1-5/d-measurements.md`, Step 5).
  // About 15.1 s here at its slowest of three (14.8–15.1 s, one worker, about 40 % CPU; 13.9 s while the figures' read was
  // 500 ms): a Valley Watch load until the ring and two still windows, each waited for 0.5 s longer now (`FIGURE_MS`).
  // Frames drawn in software run ~5.5× slower on CI: 15.1 s × 5.5 × 1.6 = 133 s.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(15_100 * 5.5 * 1.6))));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().context !== null && (window.__skeinStore.getState().curr?.tick ?? 0) > 50);
  const stage = (await page.getByTestId('stage').boundingBox())!;
  // Playing, at 1× so the drones barely move between the marks read and the frame that picks (a runner at about a second a
  // frame): the drone nearest the stage's middle, clicked where it stands now, again until a drone is picked (Task 8b
  // review N2).
  await page.evaluate(() => window.__skeinStore.getState().setRate(10));
  await expect(async () => {
    const at = await page.evaluate(
      ({ width, height }) => {
        const m = window.__skeinMarks;
        let best: { x: number; y: number; d: number } | null = null;
        for (let i = 0; i < m.count; i++) {
          if (m.kind[i] !== 1 || !m.visible[i]) continue;
          const d = Math.hypot(m.x[i] - width / 2, m.y[i] - height / 2);
          if (!best || d < best.d) best = { x: m.x[i], y: m.y[i], d };
        }
        return best;
      },
      { width: stage.width, height: stage.height },
    );
    expect(at).not.toBeNull();
    await page.mouse.click(stage.x + at!.x, stage.y + at!.y);
    await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', /^drone:/, { timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const frame = await frameMs(page);
  expect(await framesWhileStill(page, frame), 'frames paused after a click while playing').toBeLessThanOrEqual(2);
  // Paused: another drone selected, then Esc a moment later, within the figures' tick (`FIGURE_MS`): the card closes off it.
  await page.evaluate(() => window.__skeinStore.getState().select({ kind: 'drone', id: 1 }));
  await page.waitForTimeout(250);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('panel')).toBeHidden();
  expect(await framesWhileStill(page, frame), 'frames paused after Esc').toBeLessThanOrEqual(2);
});

test('a click on a drone while paused draws its selection ring at once (Task 8b)', async ({ page }) => {
  // About 8.6 s here at its slowest of four, on one worker: three still windows and a screenshot per poll. Frames drawn in
  // software run ~5.5× slower on CI: 8.6 s × 5.5 × 1.6 = 76 s.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(8_600 * 5.5 * 1.6))));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(200);
    // No footprint: it would draw a frame of its own once the selected drone's query lands, and the ring must not wait.
    s.toggleFootprint();
  });
  // The canvas's own pixels: the labels (the selected one in the ring's white) hidden.
  await page.addStyleTag({ content: '.labels { visibility: hidden !important; }' });
  const frame = await frameMs(page);
  expect(await framesWhileStill(page, frame), 'frames paused and still').toBeLessThanOrEqual(2);
  const stage = (await page.getByTestId('stage').boundingBox())!;
  // Two drones 120 px clear of the visible stage's edges (the list open at its left) and of the card's 320 px at its
  // right, where the card opens, far apart.
  const [a, b] = await page.evaluate(
    ({ width, height }) => {
      const [m, v] = [window.__skeinMarks, window.__skeinStage];
      const clear: { x: number; y: number }[] = [];
      for (let i = 0; i < m.count; i++) {
        const [x, y] = [m.x[i], m.y[i]];
        if (m.kind[i] === 1 && m.visible[i] && x >= v.left + 120 && x <= width - 440 && y >= 120 && y <= height - 120) clear.push({ x, y });
      }
      const far = clear.reduce((best, p) => (Math.hypot(p.x - clear[0].x, p.y - clear[0].y) > Math.hypot(best.x - clear[0].x, best.y - clear[0].y) ? p : best), clear[0]);
      return [clear[0], far];
    },
    { width: stage.width, height: stage.height },
  );
  expect(Math.hypot(a.x - b.x, a.y - b.y), 'two drones apart, so one ring never reaches the other').toBeGreaterThan(80);
  const ringAt = async (at: { x: number; y: number }) =>
    pixels(await page.screenshot({ clip: { x: stage.x + at.x - 24, y: stage.y + at.y - 24, width: 48, height: 48 } })).white;
  // The first click opens the card, and the visible stage with it; the second only moves the selection, a change to the
  // store alone. Each draws its ring: a 13 px circle, 2 px wide, in white, about 150 px of it clear of the symbol.
  for (const target of [a, b]) {
    const before = await ringAt(target);
    await page.mouse.click(stage.x + target.x, stage.y + target.y);
    const id = await page.evaluate(() => window.__skeinStore.getState().selection?.id);
    expect(id).toBeDefined();
    const selected = await droneAt(page, id!);
    await expect.poll(() => ringAt(selected), FRAME_WAIT).toBeGreaterThan(before + 40);
    expect(await framesWhileStill(page, frame), 'frames once the ring is drawn').toBeLessThanOrEqual(2);
  }
});

test('the context ring, arriving while paused, is drawn when it lands (Task 8b)', async ({ page }) => {
  // About 8.6 s here at its slowest of four, on one worker: a Valley Watch load, the ring's build, and two still windows.
  // Frames drawn in software run ~5.5× slower on CI: 8.6 s × 5.5 × 1.6 = 76 s.
  test.setTimeout(onCi(Math.max(60_000, Math.ceil(8_600 * 5.5 * 1.6))));
  await page.setViewportSize({ width: 1600, height: 900 });
  // The ring's heights are held until the view is paused and still.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/context.u16', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().curr !== null);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const frame = await frameMs(page);
  expect(await framesWhileStill(page, frame), 'frames paused and still').toBeLessThanOrEqual(2);
  expect(await page.evaluate(() => window.__skeinStore.getState().context)).toBeNull();
  // West of the exercise area, in the visible stage beside the list and clear of the furniture: the stage's own ground
  // until the ring is drawn there.
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const left = await page.evaluate(() => window.__skeinStage.left);
  const ground = async () => pixels(await page.screenshot({ clip: { x: stage.x + left + 100, y: stage.y + stage.height / 2 - 40, width: 80, height: 80 } })).mean;
  const bare = await ground();
  const before = await framesDrawn(page);
  release();
  await page.waitForFunction(() => window.__skeinStore.getState().context !== null);
  // The ring at half luminance, lighter than the stage's ground.
  await expect.poll(ground, FRAME_WAIT).toBeGreaterThan(bare + 8);
  expect(await framesDrawn(page)).toBeGreaterThan(before);
  expect(await framesWhileStill(page, frame), 'frames once the ring is drawn').toBeLessThanOrEqual(2);
});

// The contested scenes (M2a Task 13): M2a's exit criteria in the browser and the only page loads M2a adds to the shards, Cut
// Off at the cut and Far Valleys across the raise. They use the render-on-demand helpers above.

/**
 * Pause, seek, and wait for the landed frame, drawn and still. The app plays from the start and a seek does not pause, so a
 * test that waits for still frames pauses first (M1.5c's rule; `atFiveTen`'s `s.pause(); await s.seek(…)`): playing,
 * `framesSettled` would never settle and `curr.tick` would race playback.
 */
async function seekTo(page: Page, tick: number): Promise<void> {
  await page.evaluate(async (t) => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(t);
  }, tick);
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().curr?.tick), { timeout: 120_000 }).toBe(tick);
  await framesSettled(page);
}

/**
 * No station number on screen under View as (M1.5c's Lenses constraint), over every visible text on the page, live regions
 * included, and every visible element's placeholder, title and accessible name, which show as text too (M1.5c Task 13
 * review I-2); the glossary's fixed examples are legend text, so `[data-glossary]` is left out. The read M1.5c's
 * three-lenses test made inline (`onScreen`), moved here so both tests call one rule.
 */
async function noStationNumberShown(page: Page): Promise<void> {
  const shown = await page.evaluate(() => {
    const parts: string[] = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement;
      if (el && !el.closest('[data-glossary]') && el.checkVisibility()) parts.push(n.textContent ?? '');
    }
    for (const el of document.body.querySelectorAll('[placeholder], [title], [aria-label]')) {
      if (el.closest('[data-glossary]') || !el.checkVisibility()) continue;
      for (const name of ['placeholder', 'title', 'aria-label']) parts.push(el.getAttribute(name) ?? '');
    }
    return parts.join(' ');
  });
  expect(shown).not.toMatch(/\bT\d{3}\b/);
}

/**
 * The two checks `a11y.spec.ts` makes in each of its states, within `selector`: axe's color-contrast rule, no violation, and
 * muted text at 1472H's 6:1 on its ground (`mutedText`, moved from `a11y.spec.ts` into `e2e/frame.ts` unchanged, both specs
 * importing it), with words read (ruling 7).
 */
async function contrastOk(page: Page, selector: string): Promise<void> {
  const r = await new AxeBuilder({ page }).include(selector).withRules(['color-contrast']).analyze();
  expect(r.violations, selector).toEqual([]);
  const muted = await mutedText(page, selector);
  expect(muted.below, `${selector}: muted text under 6:1`).toEqual([]);
}

/**
 * R2's measured widths as the strip reads them (`useStripForms`, Task 8), at the full layout (1600 px) and the compact one
 * (1499 px), each once its strip has settled (its DTG in that layout's form, then two readings alike): the parts that never
 * yield (`data-strip="fixed"`) with the strip's two paddings and its gaps, one between each pair of the row's items (the
 * fixed parts, the exercise and the spacer); the exercise's natural width, a Range over its words; the message rate's twin
 * with its gap, in the full layout only (below 1500 px it always folds); and the Mesh's three twins, each with its gap.
 */
async function stripReading(page: Page): Promise<{ full: StripWidths; compact: StripWidths }> {
  const at = async (width: number, compact: boolean): Promise<StripWidths> => {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByTestId('dtg')).toHaveText(compact ? /^\d{6}Z$/ : /^\d{6}Z [A-Z]{3} \d\d$/, FRAME_WAIT);
    const read = () =>
      page.locator('.status-strip').evaluate((el, compact) => {
        const style = getComputedStyle(el);
        const gap = parseFloat(style.columnGap) || 0;
        const parts = el.querySelectorAll<HTMLElement>(':scope > [data-strip="fixed"]');
        let fixed = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + gap * (parts.length + 1);
        for (const part of parts) fixed += part.getBoundingClientRect().width;
        const extent = document.createRange();
        extent.selectNodeContents(el.querySelector(':scope > .exercise')!);
        const twin = (sel: string) => el.querySelector(sel)!.getBoundingClientRect().width + gap;
        const mesh = (form: string) => twin(`:scope > .mesh-twin[data-form="${form}"]`);
        return {
          fixed,
          exercise: extent.getBoundingClientRect().width,
          messageRate: compact ? 0 : twin(':scope > .message-rate-twin'),
          mesh: { full: mesh('full'), compact: mesh('compact'), icon: mesh('icon') },
        };
      }, compact);
    let last = await read();
    await expect
      .poll(async () => {
        const now = await read();
        const same = JSON.stringify(now) === JSON.stringify(last);
        last = now;
        return same;
      }, FRAME_WAIT)
      .toBe(true);
    return last;
  };
  return { full: await at(1600, false), compact: await at(1499, true) };
}

/**
 * Each width, px, from `from` to 1800, at which `stripLayout`'s forms change over `widths` (the full layout's at 1500 px and
 * over, the compact one's below, as the strip reads them): every whole-pixel step whose forms differ, bisected to its edge.
 */
function formEdges(widths: { full: StripWidths; compact: StripWidths }, from: number): number[] {
  const forms = (w: number) => {
    const f: StripForms = stripLayout(w, widths[w >= 1500 ? 'full' : 'compact']);
    return `${f.exercise} ${f.messageRate} ${f.mesh}`;
  };
  const edges: number[] = [];
  for (let w = from; w < 1800; w++) {
    if (forms(w) === forms(w + 1)) continue;
    let [lo, hi] = [w, w + 1];
    for (let i = 0; i < 40 && hi - lo > 1e-6; i++) {
      const mid = (lo + hi) / 2;
      if (forms(mid) === forms(lo)) lo = mid;
      else hi = mid;
    }
    edges.push(hi);
  }
  return edges;
}

test('contested, Cut Off at the cut: the group out, outlined and counted, Mesh amber, the silence alert, the station card in both slots and the focus across its swap, no station number under View as, Truth comms and ghosts, contrast; paused, nothing redraws (M2a UI)', { tag: '@heavy' }, async ({ page }) => {
  // Four seeks of Cut Off with no look-ahead (295 s, 360 s, and replay's 361 s and back), five contrast checks, the Mesh's
  // forms at 18 widths read from the page and the laptop's resize, the View-as read, the Comms layer's three frames and two
  // still windows: 50.0 s alone; by the loaded rule this file keeps (the slowest of three runs on one worker beside a second
  // browser running the smoke suite, the QoS watcher on) 61.9, 59.3 and 63.4 s, so 63.5 s × 5.5 × 1.6 = 559 s
  // (`ciTimeout`), doubled on CI (`onCi`). Tagged `@heavy` by the rule `ci.yml`'s comment states: about 311 s on CI at a
  // frame-bound test's own ratio (the lens bar's 6.22, `docs/perf/m1-5/d-measurements.md`), heavier than the tests already
  // tagged (68 s and 67 s there). M2a Task 14's tilt check (two right-drags and their frames) ran it in 52.6 s alone, inside
  // that budget's margin.
  test.setTimeout(onCi(ciTimeout(63_500)));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?scenario=/cut-off.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  // Before the cut (300 s) D36 is heard: its own card, the focus on Center on. Across the cut the card swaps for the
  // station's (Task 9), unmounting that button; M1.5b's `rescuesFocus` hands the focus to the card's heading, never the page.
  await seekTo(page, 2950);
  await page.evaluate(() => window.__skeinStore.getState().select({ kind: 'drone', id: 36 }));
  await expect(page.getByTestId('center-on')).toBeVisible(FRAME_WAIT);
  await expect(page.getByTestId('contact-banner')).toHaveCount(0);
  // Heard, in Picture, its card carries the Radio facts once the station answers: the positive control for the View-as read
  // below (Task 13 review m-1).
  await expect(page.getByTestId('radio-facts')).toBeVisible(FRAME_WAIT);
  await page.getByTestId('center-on').focus();
  await seekTo(page, 3600);
  await expect(page.getByTestId('contact-banner')).toBeVisible(FRAME_WAIT);
  await expect(page.locator('[data-testid="panel"] h2')).toBeFocused(FRAME_WAIT);
  await page.evaluate(() => window.__skeinStore.getState().select(null));
  // The cut's 15 drones are silent a minute in (check-contact: silent 4.9 s after the cut, no other silence): one display
  // group, its longest silence 1:00 or 1:01 (the cut runs from 300 s, so a minute at T+06:00).
  const mesh = page.getByTestId('mesh');
  expect(await page.evaluate(() => window.__skeinStore.getState().curr!.mesh[2]), 'one group out of contact').toBe(1);
  // Every form carries the full words on its tooltip; at 1600 R2 shows the full or the compact text, never the icon (that
  // form is only below 1500 px), amber with its triangle beside the words.
  const title = /^35 of 50 drones heard · 1 group out of contact · longest silent 1:0[01]$/;
  await expect(mesh).toHaveAttribute('title', title, FRAME_WAIT);
  await expect(mesh).toHaveText(/^Mesh 35\/50( · 1 group out)?$/);
  await expect(mesh).toHaveClass(/attention/);
  await expect(mesh.locator('svg.severity.attention')).toHaveCount(1);
  const silent = () =>
    page.evaluate(() => {
      const c = window.__skeinStore.getState().curr!.contact;
      const ids: number[] = [];
      for (let o = 0; o < c.length; o += 8) if (c[o + 1] === 1) ids.push(c[o]);
      return ids;
    });
  const cut = Array.from({ length: 15 }, (_, i) => 36 + i);
  expect(await silent()).toEqual(cut);
  // No custody link reaches a silent drone (departure 5 retired): the frame's links name none of them.
  const linked = await page.evaluate(() => {
    const l = window.__skeinStore.getState().curr!.links;
    const d: number[] = [];
    for (let i = 0; i < l.length; i += 4) d.push(l[i]);
    return d;
  });
  expect(linked.filter((d) => d >= 36)).toEqual([]);
  // The group's label with nothing selected (Task 7 review (d)), its outline drawn.
  await expect.poll(() => page.locator('.label:not([hidden])', { hasText: /^\d+ OUT/ }).count(), FRAME_WAIT).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__skeinSceneStats.outlineSegments), 'the outline drawn in Picture').toBeGreaterThan(0);
  expect(await labelsOutside(page)).toEqual([]);
  // Only the top-down map draws the outline (the controller's ruling on Task 13's review): tilted, its discs, laid flat at the
  // group's mean height, cross members' frames and badges. A right-drag of a few px up the stage tilts the map (about
  // 7e-3 rad a px, far past `TOP_DOWN_MAX_POLAR`) and the outline goes; dragged back down past straight down, where the
  // controls stop the tilt, the map rests untilted and the outline returns. The tilt itself is read only after the outline's
  // answer, so a rig that reports no tilt fails on the outline (Task 13 re-review m-6).
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const [sx, sy] = [stage.x + stage.width / 2, stage.y + stage.height / 2];
  const outlineDrawn = () => page.evaluate(() => window.__skeinSceneStats.outlineSegments);
  const tiltBy = async (dy: number) => {
    await page.mouse.move(sx, sy);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(sx, sy + dy, { steps: 4 });
    await page.mouse.up({ button: 'right' });
  };
  await tiltBy(-4);
  await expect.poll(outlineDrawn, FRAME_WAIT).toBe(0);
  expect(await page.evaluate(() => window.__skeinView.polar), 'the map tilted by the drag').toBeGreaterThan(0.01);
  await tiltBy(40);
  await expect.poll(outlineDrawn, FRAME_WAIT).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__skeinView.polar), 'the map untilted again').toBeLessThan(1e-4);
  await page.mouse.move(0, 0);
  // The silence alert (Task 12): the queue naming the cut's drones. M1.5c's Alerts panel is its own section
  // (`alerts-panel`), not the list slot.
  await page.keyboard.press('n');
  const panel = page.getByTestId('alerts-panel');
  await expect(panel).toContainText(/out of contact for 1:0\d · 15 drones/, FRAME_WAIT);
  await expect(panel.locator('[data-testid="alert-row"][data-level="attention"][data-state="active"]', { hasText: /out of contact for/ })).toHaveCount(1);
  // The bell shows the worst unacknowledged level (M1.5c Task 7). Since a claim is read by position (v0.3.2) this scene
  // has no loss: seed 1 drops no track in its whole run, where T006's loss at 3,299 (M1.5c Task 8's real case) stood
  // unacknowledged here and the bell read `alert` until it was acknowledged. That reading is the red toast test's now, on
  // seed 10's loss. Here no row is at the alert level, and the silence alert's is the worst there is: `attention`.
  const losses = panel.locator('[data-testid="alert-row"][data-level="alert"][data-state="active"]');
  await expect(losses).toHaveCount(0);
  await expect(page.getByTestId('bell')).toHaveClass(/attention/, FRAME_WAIT);
  // The silence alert's row and the queue around it, and the strip with Mesh in attention: contrast.
  await contrastOk(page, '[data-testid="alerts-panel"]');
  await mesh.focus();
  await contrastOk(page, '.status-strip');
  // R2 with a group out (Task 8; Global Constraints), at widths read from the page, so every form is reached and pinned on
  // any runner (the M1.5d carries: every Mesh form, the rate folded at 1500 px or over beside the full Mesh, the exercise
  // leaving under its floor). At the head the strip is too narrow for that (`AT HEAD`, a one-digit bell: its fixed parts
  // 1,061.4 px in the full layout and 1,006.8 px in the compact one, about 172 px under R2's reference state), so its Mesh
  // stays full down to 1,242 px and the rate never folds at 1500 px or over. So the strip goes into replay first, a seek ahead
  // and back (`REPLAY · head T+06:01`, the state M1.5d's laptop test reads), and the widths are read from 1180 px (the
  // controller's ruling on Task 13: the icon form comes below about 1,267.5 px there, so not at 1280 in Cut Off, which
  // `stripLayout.test.ts` pins at R2's reference widths). The strip's own reading at 1600 px (the full layout) and at
  // 1499 px (the compact): the parts `useStripForms` sums (`data-strip="fixed"`, the gaps and paddings), the exercise's
  // natural width (a Range over its words), the rate's twin and the Mesh's three twins; then `stripLayout` itself gives the
  // widths where its forms change, found by bisection over whole pixels, so the test reads the rule the strip runs, never a
  // width measured in another state. Each side of every edge, 1 px off (the icon form's lower side, `floor(firstIcon) − 1`,
  // fails a twin measured without its gap: Task 8's R5), and the Global Constraints' own widths: 1280, 1366, 1499, 1500 and
  // 1550.
  await seekTo(page, 3610);
  await seekTo(page, 3600);
  await expect(page.getByTestId('time-chip')).toHaveText(/^REPLAY · head T\+06:01$/, FRAME_WAIT);
  const widths = await stripReading(page);
  const edges = formEdges(widths, 1180);
  const seen = new Set<string>();
  const tested = [...new Set([...edges.flatMap((e) => [Math.floor(e) - 1, Math.ceil(e) + 1]), 1280, 1366, 1499, 1500, 1550])].sort((a, b) => b - a);
  for (const width of tested) {
    await page.setViewportSize({ width, height: 900 });
    const want = stripLayout(width, widths[width >= 1500 ? 'full' : 'compact']);
    // Settled: the strip shows the forms the rule gives at this width, all three (the last width's forms can match two of
    // them before the strip reads again, as the full layout's first reading after the compact one does), nothing past its
    // edge.
    const forms = (el: Element) => [
      el.querySelector('[data-testid="mesh"]')!.getAttribute('data-form'),
      el.querySelector('.exercise')!.getAttribute('data-form'),
      el.querySelector('[data-testid="message-rate"]')!.getAttribute('data-form'),
      el.scrollWidth - el.clientWidth,
    ];
    await expect.poll(() => page.locator('.status-strip').evaluate(forms), FRAME_WAIT).toEqual([want.mesh, want.exercise, want.messageRate, 0]);
    const r2 = await page.locator('.status-strip').evaluate((el) => {
      const ex = el.querySelector<HTMLElement>('.exercise')!;
      const gone = ex.dataset.form === 'gone';
      const cut = !gone && ex.scrollWidth > ex.clientWidth;
      const whole = (sel: string) => {
        const e = el.querySelector<HTMLElement>(sel)!;
        return e.checkVisibility() && e.scrollWidth <= e.clientWidth;
      };
      const m = el.querySelector<HTMLElement>('[data-testid="mesh"]')!;
      return {
        // Cut only down to its 80 px floor (`EXERCISE_FLOOR_PX`), never a stub: under it, gone (OD42 3).
        floorKept: gone || !cut || ex.clientWidth >= 80 - 0.5,
        rateFolded: el.querySelector('[data-testid="message-rate"]')!.getAttribute('data-form') === 'folded',
        whole: ['[data-testid="bell"]', '[data-testid="clock"]', '[data-testid="dtg"]'].every(whole),
        // The Mesh's words in its form (Task 8 review m-1's content reads): the full or compact text with the amber triangle
        // beside it; the icon form, the glyph and the count of groups out, its words in its accessible name.
        mesh: { text: m.textContent, name: m.getAttribute('aria-label'), title: m.getAttribute('title'), triangles: m.querySelectorAll('svg.severity.attention').length, glyphs: m.querySelectorAll('svg').length },
      };
    });
    expect([r2.floorKept, r2.whole, r2.rateFolded], `${width} px`).toEqual([true, true, want.messageRate === 'folded']);
    expect(r2.mesh.title, `${width} px: the Mesh's tooltip`).toMatch(title);
    if (want.mesh === 'icon') expect([r2.mesh.text, r2.mesh.name, r2.mesh.triangles, r2.mesh.glyphs], `${width} px: the icon form`).toEqual(['1', 'Mesh 35/50 · 1 group out', 0, 1]);
    else expect([r2.mesh.text, r2.mesh.name, r2.mesh.triangles], `${width} px: the ${want.mesh} form`).toEqual([want.mesh === 'full' ? 'Mesh 35/50 · 1 group out' : 'Mesh 35/50', null, 1]);
    seen.add(`mesh ${want.mesh}`).add(`exercise ${want.exercise}`);
    if (want.messageRate === 'folded' && width >= 1500) seen.add('rate folded at 1500 px or over');
    if (width === 1280) seen.add(`1280: mesh ${want.mesh}`);
  }
  // Every Mesh form reached, the compact among them, which Valley Watch's strip cannot reach, the rate's fold in the full
  // layout beside the amber Mesh (Task 8), and the exercise leaving under its floor; 1280 px in whatever form the rule gives
  // there, logged.
  console.log(`R2 in Cut Off at the cut, in replay: ${[...seen].sort().join(', ')}; edges ${edges.map((e) => e.toFixed(1)).join(', ')}; widths ${JSON.stringify(widths)}`);
  expect([...seen].sort()).toEqual(expect.arrayContaining(['exercise gone', 'mesh compact', 'mesh full', 'mesh icon', 'rate folded at 1500 px or over']));
  await page.setViewportSize({ width: 1600, height: 900 });
  // The Mesh readout opens the Drones list at Out of contact, 15 rows (M1.5c's `openPanel('drones')`).
  await mesh.click();
  const slot = page.getByTestId('list-slot');
  await expect(slot).toHaveAttribute('data-panel', 'drones', FRAME_WAIT);
  await expect(slot.locator('.list-group h3').first()).toHaveText(/^Out of contact 15$/, FRAME_WAIT);
  await contrastOk(page, '[data-testid="list-slot"]');
  // Each row reads how long since the station heard the drone and what it was doing, `1:00 · searching`, its group's header
  // saying the rest, and the words are whole at 1280 and 1600 px (the final review's F-6: `last 1:00 · was s…` before).
  const outStatuses = () =>
    slot
      .locator('.list-group')
      .first()
      .locator('.list-row .status')
      .evaluateAll((els) => els.map((el) => `${el.textContent} ${el.scrollWidth <= el.clientWidth ? 'whole' : 'cut'}`));
  for (const width of [1280, 1600]) {
    await page.setViewportSize({ width, height: 900 });
    const odd = async () => {
      const all = await outStatuses();
      return [all.length, all.filter((s) => !/^1:0[01] · (holding|searching) whole$/.test(s))];
    };
    await expect.poll(odd, { ...FRAME_WAIT, message: `${width} px` }).toEqual([15, []]);
  }
  // A silent drone's card is the station's, frozen; its live record only in View as.
  await slot.locator('button.list-row', { hasText: /^D36/ }).click();
  await expect(page.getByTestId('contact-banner')).toHaveText(/^Out of contact · last 1:0[01] — as last heard at the station$/, FRAME_WAIT);
  await expect(page.getByTestId('last-report')).toHaveText(/^T\+0[45]:\d\d · \d+:\d\d ago$/, FRAME_WAIT);
  await contrastOk(page, '[data-testid="panel"]');
  // The laptop (S2): the card takes the list slot, its contrast there; the Mesh takes the form R2 gives 1366 px in this strip
  // (by the reading above; never assumed from the width alone, since the Mesh may show fuller just below 1500 px than at
  // it), its full words on its tooltip in every form, and in its accessible name as the icon; back hands the focus to D36's
  // row.
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.getByTestId('panel')).toHaveAttribute('data-slot', 'slot', FRAME_WAIT);
  await expect(mesh).toHaveAttribute('data-form', stripLayout(1366, widths.compact).mesh!, FRAME_WAIT);
  await expect(mesh).toHaveAttribute('title', title);
  const laptopForm = await mesh.getAttribute('data-form');
  if (laptopForm === 'icon') await expect(mesh).toHaveAccessibleName(/^Mesh 35\/50 · 1 group out$/);
  else await expect(mesh).toHaveText(laptopForm === 'compact' ? /^Mesh 35\/50$/ : /^Mesh 35\/50 · 1 group out$/);
  await contrastOk(page, '[data-testid="panel"]');
  await page.getByTestId('back').click();
  const row = slot.locator('.list-row[data-sel="drone:36"]');
  await expect(row).toBeFocused(FRAME_WAIT);
  await page.setViewportSize({ width: 1600, height: 900 });
  await row.click();
  // The station's answer about D36 in Picture, kept for the View-as read below.
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().stationInfo?.id ?? null), FRAME_WAIT).toBe(36);
  await page.evaluate(() => {
    (window as unknown as { __stationAnswer: unknown }).__stationAnswer = window.__skeinStore.getState().stationInfo;
  });
  await page.keyboard.press('3');
  // Under View as the card is D36's own record (D12): no station banner, its summary, and its own radio observations.
  await expect(page.getByTestId('contact-banner')).toHaveCount(0, FRAME_WAIT);
  await expect(page.getByTestId('summary')).toBeVisible(FRAME_WAIT);
  const ownRadio = page.getByTestId('radio-facts');
  await expect(ownRadio).toBeVisible(FRAME_WAIT);
  const ownRadioBefore = await ownRadio.innerText();
  // Poison the station answer under View as. Across the next figure samples the card must keep its own
  // measurements, never fallback to station knowledge merely because a station answer remains available.
  await page.evaluate(() => {
    const answer = (window as unknown as { __stationAnswer: StationDroneInfo }).__stationAnswer;
    const poisoned: StationDroneInfo = {...answer, radio: {...answer.radio!, noise_dbm: 777777}};
    window.__skeinStore.getState().setStationInfo(poisoned);
  });
  expect(await page.evaluate(() => window.__skeinStore.getState().stationInfo?.id ?? null), 'the poisoned answer handed back').toBe(36);
  await page.waitForTimeout(2 * FIGURE_MS + 500);
  expect(await ownRadio.innerText(), 'own Radio facts with a poisoned station answer in the store').toBe(ownRadioBefore);
  await expect(ownRadio).not.toContainText('777777');
  // Under View as D36 with the Alerts panel open beside its card: the queue stays the operator's (its comms row names
  // drones), and no station number shows anywhere on the page (the Lenses constraint).
  await page.keyboard.press('n');
  await expect(page.getByTestId('alerts-panel')).toContainText(/out of contact for/, FRAME_WAIT);
  await noStationNumberShown(page);
  // Truth with the Comms layer, D36 selected: the lens bar's words count the weak links left undrawn and the cut (the
  // owner's weak-link rule, design batch Q12, the same with or without a selection). D36's links draw at the selection: of
  // its 49 rows at tick 3600, 35 are cut, drawn broken (`commsBroken`), and 14 are not, 5 healthy and 9 weak two-way links,
  // all to fellow members of its group. No outline in that frame (the design lead's ruling (c): C swaps hulls and links
  // within one frame). The three read in one evaluate, so in one frame.
  await page.keyboard.press('2');
  await page.keyboard.press('c');
  // M2c Task 12: 313 weak where M2a read 316, after the engine's healed coverage changed the run; the premise (a cut group, 533 cut links by script at T+06:00) holds, read at tick 3,600 by this assertion
  // (docs/perf/m2c/repins.md). Since a claim is read by position (v0.3.2) the drones stand elsewhere at T+06:00: 289 weak
  // and 536 cut by script, the cut group as it was.
  await expect(page.getByTestId('comms-count')).toHaveText('COMMS · 289 weak · 536 cut by script', FRAME_WAIT);
  const drawn = () =>
    page.evaluate(() => {
      const st = window.__skeinSceneStats;
      return { comms: st.commsSegments > 0, broken: st.commsBroken > 0, outline: st.outlineSegments > 0 };
    });
  await expect.poll(drawn, FRAME_WAIT).toEqual({ comms: true, broken: true, outline: false });
  // Truth's drone ghosts (Task 10): one at each silent drone's true position, all 15, and their error lines. At this fit's
  // middle tier each drone is grouped, and its group's `15 OUT` stands for it (design batch Q9): no `TRUE POSITION`
  // label but the selected drone's, which follows its drone's own label, shown for a selection at every tier, and reads
  // its true height beside the words (the heal console: a climb the station has not heard of shows there).
  const ghosts = () =>
    page.evaluate((kind) => {
      const m = window.__skeinMarks;
      const ids: number[] = [];
      for (let i = 0; i < m.count; i++) if (m.kind[i] === kind) ids.push(m.a[i]);
      return ids.sort((a, b) => a - b);
    }, MARK.droneGhost);
  await expect.poll(ghosts, FRAME_WAIT).toEqual(cut);
  expect(await page.evaluate(() => window.__skeinSceneStats.errorLineSegments), 'error lines drawn').toBeGreaterThan(0);
  await expect(page.getByTestId('labels')).toHaveAttribute('data-tier', 'mid');
  await expect(page.locator('.label:not([hidden])', { hasText: /TRUE POSITION/ })).toHaveText([/^D36TRUE POSITION · \d+ M AGL$/]);
  // The layer off: the outline back in the same frame as the links leave. On again, with nothing selected no link draws, a
  // broken one least of all (Q12: every drone here has a healthy two-way link, and no row is one-way; a cut link draws only
  // at the selection), so the links and the broken halves above were D36's (the frame step reads the selection: Task 11's
  // R4; carry 9).
  await page.keyboard.press('c');
  await expect.poll(drawn, FRAME_WAIT).toEqual({ comms: false, broken: false, outline: true });
  await page.keyboard.press('c');
  await expect.poll(drawn, FRAME_WAIT).toEqual({ comms: true, broken: true, outline: false });
  await page.evaluate(() => window.__skeinStore.getState().select(null));
  await expect.poll(drawn, FRAME_WAIT).toEqual({ comms: false, broken: false, outline: false });
  await expect(page.getByTestId('comms-count')).toHaveText('COMMS · 289 weak · 536 cut by script');
  await page.evaluate(() => window.__skeinStore.getState().select({ kind: 'drone', id: 36 }));
  await expect.poll(drawn, FRAME_WAIT).toEqual({ comms: true, broken: true, outline: false });
  // Paused since the first seek, and still with every new layer on, the station card polling: nothing redraws beyond the
  // labels' owed frame.
  const frame = await frameMs(page);
  expect(await framesWhileStill(page, frame), 'frames paused: Truth, Comms, ghosts, a silent drone selected').toBeLessThanOrEqual(2);
  // Picture, the Comms layer still on: the bar identifies station-known links, without any true-link counts.
  await page.keyboard.press('1');
  await expect(page.getByTestId('comms-count')).toHaveText('COMMS · station-known links', FRAME_WAIT);
  expect(await framesWhileStill(page, frame), 'frames paused: Picture, outlines, the station card').toBeLessThanOrEqual(2);
});

test('Far Valleys: with the mast down a group is out, outlined and counted; raised, the station hears it within 5 s and shows its mast; a seek back brings the group back (M2a exit criterion)', async ({ page }) => {
  // Two seeks of Far Valleys, 6 drones, no look-ahead, and a seek back: 10.5 s alone; by the loaded rule this file keeps
  // 11.9, 11.6 and 11.1 s, so 11.9 s × 5.5 × 1.6 = 105 s, doubled on CI (`onCi`). About 65 s on CI at the lens
  // bar's 6.22, under the lightest tests tagged `@heavy` (67 s), so untagged. Every check reads the landed tick's state,
  // never a time.
  test.setTimeout(onCi(ciTimeout(11_900)));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?scenario=/far-valleys.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const raise = await page.evaluate(() => Math.round(window.__skeinStore.getState().session!.scenario.mast!.up_at_s * 10));
  const mesh = page.getByTestId('mesh');
  const groups = () => page.evaluate(() => window.__skeinStore.getState().curr!.mesh[2]);
  await seekTo(page, raise - 100);
  expect(await groups()).toBeGreaterThanOrEqual(1);
  // The groups out read from the tooltip every R2 form carries; the text is the full or the compact form at 1600.
  await expect(mesh).toHaveAttribute('title', / · \d+ groups? out of contact/, FRAME_WAIT);
  await expect(mesh).toHaveText(/^Mesh \d+\/\d+( · \d+ groups? out)?$/);
  await expect.poll(() => page.locator('.label:not([hidden])', { hasText: /^\d+ OUT/ }).count(), FRAME_WAIT).toBeGreaterThan(0);
  await expect(page.locator('.label:not([hidden])', { hasText: /MAST 90 M/ })).toHaveCount(0);
  // Raised: every drone heard within MAST_BOUND_S (check-mast's out_after), the outline gone, the mast on the station's label.
  await seekTo(page, raise + 50);
  expect(await groups()).toBe(0);
  await expect(mesh).toHaveText(/^Mesh \d+\/\d+$/, FRAME_WAIT);
  await expect(mesh).not.toHaveAttribute('title', /out of contact/);
  await expect(page.locator('.label:not([hidden])', { hasText: /^\d+ OUT/ })).toHaveCount(0);
  await expect(page.locator('.label:not([hidden])', { hasText: /MAST 90 M/ })).toHaveCount(1, FRAME_WAIT);
  // A seek back across the raise: the landed frame's contact again, no answer from the later tick drawn (Review Focus 4):
  // the group counted, outlined and labeled, the mast down.
  await seekTo(page, raise - 100);
  expect(await groups()).toBeGreaterThanOrEqual(1);
  await expect(mesh).toHaveAttribute('title', / · \d+ groups? out of contact/, FRAME_WAIT);
  await expect.poll(() => page.locator('.label:not([hidden])', { hasText: /^\d+ OUT/ }).count(), FRAME_WAIT).toBeGreaterThan(0);
  await expect(page.locator('.label:not([hidden])', { hasText: /MAST 90 M/ })).toHaveCount(0);
});

/** Per card kind: the answers that landed on a card still asking, and how many it showed by the next task. */
type Landings = Record<'drone' | 'track', { landed: number; shownAtOnce: number }>;

/**
 * Watch the drone query's answers (`setDroneInfo`, swapped in the store as `holdAlertToast` swaps the toast's): for each
 * drawable answer that lands while the card still asks, whether the card shows it by the next task. A drone card asks with
 * no facts at all; a track card asks its custodian, its Filter reading `asking D7…`, and the poller delivers only answers
 * about that custodian. A card reads its figures once a second (D4) but again at once when its answers change, so
 * "asking…" ends as the answer lands, paused too, never up to a second later. The function returned stops watching and
 * gives each kind's landings and how many its card showed at once.
 */
async function watchAnswers(page: Page): Promise<() => Promise<Landings>> {
  type Watch = { __answers: Landings; __skeinSetDroneInfo: (info: { id: number; tick: number } | null) => void };
  await page.evaluate(() => {
    const w = window as unknown as Watch;
    const set = window.__skeinStore.getState().setDroneInfo;
    w.__skeinSetDroneInfo = set;
    w.__answers = { drone: { landed: 0, shownAtOnce: 0 }, track: { landed: 0, shownAtOnce: 0 } };
    const asking = (kind: string | undefined) =>
      kind === 'drone'
        ? document.querySelector('[data-testid="panel"] [data-testid="facts"]') === null
        : (document.querySelector('[data-testid="panel"] [data-fact="Filter"] dd')?.textContent ?? '').startsWith('asking');
    window.__skeinStore.setState({
      setDroneInfo: (info) => {
        const kind = window.__skeinStore.getState().selection?.kind;
        const wasAsking = kind !== undefined && asking(kind);
        set(info);
        const s = window.__skeinStore.getState();
        const drawable = info !== null && s.curr !== null && info.tick <= s.curr.tick && (kind === 'track' || (s.selection?.kind === 'drone' && s.selection.id === info.id));
        if (!wasAsking || !drawable || (kind !== 'drone' && kind !== 'track')) return;
        const tally = w.__answers[kind];
        tally.landed++;
        setTimeout(() => {
          if (!asking(kind)) tally.shownAtOnce++;
        });
      },
    });
  });
  return () =>
    page.evaluate(() => {
      const w = window as unknown as Watch;
      window.__skeinStore.setState({ setDroneInfo: w.__skeinSetDroneInfo });
      return w.__answers;
    });
}

test("the cards: a track is named by its station number in its label, its card and the jump notice (F38, cold visitor #2); the drone card: summary first, six facts, WHY's choice first and its math behind Show factors, which stays open for the next drone (F20, F21); the track card: summary, eight facts, a filled Set high priority (F20, F22); the footprint outlined (F19)", async ({ page }) => {
  // About 20.4 s here at its slowest of three (16.5–20.4 s, one worker, Task 7's fix round 1; 16.1–18.3 s before it, and
  // 9.5–9.9 s before M1.5b Task 6): the load, one seek, then a track's card, two drones' cards, each with a still window of
  // about 2 s, Space on a card button and the rail, the track card (M1.5b Task 7), a jump in a paused scene, then Space after
  // a click on the rail and on the map, playing and pausing twice. The footprint's checks (M1.5b Task 9) add no wait of their
  // own (the outline lands with the query the summary waits for): 16.3–17.8 s with them, 16.7–17.5 s without, on a quiet
  // machine, so the budget keeps the 20.4 s measured under load. The final review's I-1 steps (a seek to the tick shown,
  // `3` and `1` on Footprint, a seek to tick 1 and back) took it from 18.8–18.9 s (two runs) to 22.8–23.8 s (three), one worker.
  // M1.5d Task 2 adds the answers watched as they land (no wait of their own), the drone card's 5 s window at 16× and its
  // still windows' 0.5 s longer waits: 30.1, 28.8 and 30.0 s in three runs, one worker, about 40 % CPU; 30.1 s × 5.5 × 1.6 =
  // 265 s. Its fix round adds a held track's card with its custodian's answer and an unheld track's paused seek (about
  // 2.5 s): 38.1 s estimated, the reviewer's single run under load, so 38.1 s × 5.5 × 1.6 = 336 s. Its own runs, 49.7, 52.3
  // and 52.7 s, were taken at 100 % CPU while another task's suites ran, before the QoS watcher, a load nobody controlled,
  // so they set nothing. The budget follows the loaded rule this file keeps (the M1.5d plan's "Timeouts under load";
  // `docs/perf/m1-5/d-measurements.md`, "Loaded"): the slowest of three runs taken while a second browser runs the smoke
  // suite, the QoS watcher on, × 5.5 × 1.6 (`ciTimeout`). M1.5d Task 11 timed it so: 39.488, 34.5 and 37.4 s over three runs
  // on one worker, the processor near 100 %; its quiet runs, 31.5, 31.2 and 30.8 s, are recorded beside them and set
  // nothing. So the loaded 39.488 s, taken as 39.5 s: 39.5 s × 5.5 × 1.6 = 347.6 s, which `onCi` doubles on CI. PR #10's
  // CI fix (round 2) mounts the drone card again with its clock at 8 s and runs the window for two periods and on until the
  // position has changed twice (about 16.5 s, from 5 s): re-timed by the same rule, two batches of three runs, 52.6, 48.3,
  // 45.4, 52.8, 50.1 and 45.9 s, so 52.8 s × 5.5 × 1.6 = 464.7 s. Its round 3 plays the card's clock by hand and waits
  // on answers, not a period: 12 answers in about 7 s here (34.4, 35.6 and 33.9 s for the test, quiet). Re-timed by the
  // same rule, 43.7, 42.9, 63.9, 42.5, 46.3 and 40.7 s (the window 8.2 to 9.3 s in each), so 63.9 s × 5.5 × 1.6 = 562.3 s.
  // On a runner whose answers land 6 s apart the window takes about 72 s (17.6 s on CI's third run). PR #12's CI fix waits
  // for the drone card's Radio section before its facts are counted, up to a second more: by the same rule 51.1, 38.9 and
  // 58.7 s, the slowest under the 63.9 s kept, so the budget stands (32.7 s quiet).
  test.setTimeout(onCi(ciTimeout(63_900)));
  const poll = { timeout: 20_000 };
  await atFiveTen(page);
  const release = await holdNotices(page);
  const first = await page.evaluate(
    ([stride, at]) => {
      const t = window.__skeinStore.getState().curr!.tracks;
      const numbers = Array.from({ length: t.length / stride }, (_, i) => t[i * stride + at.number]);
      return { numbers, origin: t[at.origin], seq: t[at.seq] };
    },
    [TRACK_STRIDE, { number: TRACK.number, origin: TRACK.origin, seq: TRACK.seq }] as const,
  );
  expect(first.numbers.length > 0 && first.numbers.every((n) => n > 0)).toBe(true);
  // Once, on 2026-11-28, a whole-suite run found no track label here in the 20 s, on a frame that had tracks. Its cause was
  // not found: the test then passed alone four times, and this opening 38 times more (quiet, with the main thread slowed
  // 6×, and with every core busy), nine track labels each time at 15.6 m/px, the middle tier. A paused canvas draws no
  // frame of its own, so a frame that left no label stays so, and a longer wait would not help. So a failure here says what
  // the page held (`labelScene`): the frame, the scale and the tier the labels were placed for, and the labels shown.
  await expect
    .poll(async () => (await labelKeys(page, 'track')).length, poll)
    .toBeGreaterThan(0)
    .catch(async (e: Error) => {
      throw new Error(`no track label at T+05:10; the page held ${JSON.stringify(await labelScene(page))}\n${e.message}`);
    });
  for (const key of await labelKeys(page, 'track')) await expect(page.locator(`.label:not([hidden])[data-key="${key}"]`)).toHaveText(/^T\d{3,}/);
  await page.evaluate(([origin, seq]) => window.__skeinStore.getState().select({ kind: 'track', origin, seq }), [first.origin, first.seq]);
  await expect(page.getByTestId('panel').locator('h2')).toHaveText(`T${String(first.numbers[0]).padStart(3, '0')}`, poll);
  // The drone card: two custodians, handovers apart.
  const two = await page.evaluate(() => {
    const l = window.__skeinStore.getState().curr!.links;
    const out: number[] = [];
    for (let i = 0; i < l.length; i += 4) if (l[i + 3] === 0 && !out.includes(l[i])) out.push(l[i]);
    return out.slice(0, 2);
  });
  // Paused, each answer that lands on a card still asking shows at once, though the card reads its figures once a second
  // (D4): the custodian's on the card of the track the first drone holds, then the first drone's own, the next drone's
  // below, and the one after the seek to the tick shown.
  const answers = await watchAnswers(page);
  const held = await page.evaluate((d) => {
    const l = window.__skeinStore.getState().curr!.links;
    for (let i = 0; i < l.length; i += 4) if (l[i] === d && l[i + 3] === 0) return { origin: l[i + 1], seq: l[i + 2] };
    return null;
  }, two[0]);
  expect(held, `a track D${two[0]} holds`).not.toBeNull();
  await page.evaluate((t) => window.__skeinStore.getState().select({ kind: 'track', ...t }), held!);
  await expect(page.getByTestId('panel').locator('[data-fact="Filter"] dd')).toHaveText(/^NIS (\d+\.\d|—) at D\d+/, poll);
  await page.evaluate((d) => window.__skeinStore.getState().select({ kind: 'drone', id: d }), two[0]);
  // Its footprint outlined (F19): loops drawn once its query lands, none left out of the outline's buffer (L15).
  await expect.poll(() => page.evaluate(() => window.__skeinSceneStats.footprintLoops), poll).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__skeinSceneStats.footprintClipped)).toBe(0);
  const card = page.getByTestId('panel');
  await expect(card.getByTestId('summary')).toHaveText(/^Holding T\d{3,} since T\+\d\d:\d\d/, poll);
  // Its six facts in the card's facts block, and the Radio section's four, each block counted alone.
  // The Radio section shows once the station's answer about the drone lands, at the card's next read after it (`answersKey`
  // reads no station answer), so up to a second after the facts. A count of every fact on the card raced that answer:
  // 6 before it, 7 after, which PR #12's first CI run read on every poll. So the section is awaited first.
  const radio = card.getByTestId('radio-facts');
  await expect(radio.locator('[data-fact="Heard GS"] dd')).toHaveText(/^(T\+[\d:]+|never)$/, poll);
  const facts = card.getByTestId('facts');
  await expect(facts.locator('[data-fact]')).toHaveCount(6);
  await expect(facts.locator('[data-fact] dt')).toHaveText(['Position', 'Altitude', 'Speed', 'Task', 'From GS', 'Last report']);
  await expect(radio.locator('[data-fact]')).toHaveCount(4);
  await expect(radio.locator('[data-fact] dt')).toHaveText(['Heard GS', 'Noise + interference', 'Classification', 'Neighbors heard']);
  await expect(card.locator('.card-head h2')).toHaveAccessibleDescription(/^operator picture$/i);
  await expect(card.locator('.alternatives li').first()).toHaveClass(/chosen/, poll);
  await expect(card.locator('.factors').first()).toBeHidden();
  // The card draws nothing on the paused canvas: open, its factors closed, then open on the next drone's (render on demand).
  // Nor does its footprint, shown: the drone's query answers twice a second for the tick shown, and builds nothing.
  const frame = await frameMs(page);
  const builds = await page.evaluate(() => window.__skeinSceneStats.footprintBuilds);
  expect(await framesWhileStill(page, frame), 'frames paused, a drone card open, its factors closed').toBe(0);
  expect(await page.evaluate(() => window.__skeinSceneStats.footprintBuilds), 'footprint builds paused').toBe(builds);
  await card.getByTestId('show-factors').click();
  await expect(card.locator('.factors').first()).toHaveText(/^weight \d\.\d × visibility/, poll);
  await page.evaluate((d) => window.__skeinStore.getState().select({ kind: 'drone', id: d }), two[1]);
  await expect(card.locator('.card-head h2')).toHaveText(`D${two[1]}`, poll);
  await expect(card.locator('.factors').first()).toBeVisible(poll);
  expect(await framesWhileStill(page, frame), 'frames paused, the next drone card open, its factors shown').toBe(0);
  // Space on a control the keyboard reached presses it and plays nothing (review m-2): the card's Show factors, reached by
  // Tab from its heading, then the rail's Drones.
  const playing = () => page.evaluate(() => window.__skeinStore.getState().playing);
  await card.locator('.card-head h2').focus();
  await page.keyboard.press('Tab');
  await expect(card.getByTestId('show-factors')).toBeFocused();
  await page.keyboard.press(' ');
  await expect(card.getByTestId('show-factors')).toHaveAttribute('aria-expanded', 'false', poll);
  expect(await playing()).toBe(false);
  // A control that goes away under the focus hands it to the card's heading, never to the page (the final review's I-1):
  // a seek drops the drone's query, so the card asks again ("asking…"), Show factors gone until the answer lands. The seek
  // to the tick shown is what `[` or `]` does for an event that selects nothing, and keeps the tick for the steps below.
  const factors = await card.getByTestId('show-factors').elementHandle();
  await page.evaluate(() => window.__skeinStore.getState().seek(3100));
  await expect.poll(() => factors!.evaluate((el) => el.isConnected), poll).toBe(false);
  await expect(card.locator('.card-head h2')).toBeFocused(poll);
  await expect(card.getByTestId('show-factors')).toBeVisible(poll);
  await expect(card.locator('.card-head h2')).toBeFocused();
  const landings = await answers();
  console.log(`cards: answers landing on a card still asking, shown by the next task: ${JSON.stringify(landings)}`);
  expect([landings.drone.landed >= 3, landings.track.landed >= 1], 'answers that landed on a drone card and on a track card still asking').toEqual([true, true]);
  expect(landings.drone.shownAtOnce, `of ${landings.drone.landed} answers landing on a drone card still asking, those shown by the next task`).toBe(landings.drone.landed);
  expect(landings.track.shownAtOnce, `of ${landings.track.landed} answers landing on a track card still asking, those shown by the next task`).toBe(landings.track.landed);
  // Footprint under View as is `aria-disabled`, not disabled, so `3` keeps the focus on it; pressed there, it does nothing.
  const footprint = card.getByTestId('show-footprint');
  const shown = () => page.evaluate(() => window.__skeinStore.getState().showFootprint);
  const before = await shown();
  await footprint.focus();
  await page.keyboard.press('3');
  await expect(card.getByTestId('panel-lens')).toHaveText(`D${two[1]}'s own record`, poll);
  await expect(footprint).toHaveAttribute('aria-disabled', 'true');
  await expect(footprint).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await shown()).toBe(before);
  await page.keyboard.press('1');
  await expect(card.getByTestId('panel-lens')).toHaveText('Operator picture', poll);
  await expect(footprint).not.toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: 'Drones', exact: true }).focus();
  await page.keyboard.press(' ');
  await expect(page.getByTestId('list-slot')).toHaveAttribute('data-panel', 'drones', poll);
  expect(await playing()).toBe(false);
  // The track card: its summary names its holders; eight facts; the filled action.
  await page.evaluate(([origin, seq]) => window.__skeinStore.getState().select({ kind: 'track', origin, seq }), [first.origin, first.seq]);
  await expect(card.getByTestId('summary')).toHaveText(/^(Held (since T\+\d\d:\d\d, now )?by D\d+|Unheld)/, poll);
  // The first track of the picture at T+05:10, held since its confirmation: the summary's tooltip says what that time means
  // and what restarts it, by the alarms' on-delay (Task 12d fix I2).
  await expect(card.getByTestId('summary')).toHaveText(/^Held since T\+\d\d:\d\d, now by D\d+/, poll);
  await expect(card.getByTestId('summary')).toHaveAttribute('title', HELD_SINCE_TITLE);
  await expect(card.locator('[data-fact]')).toHaveCount(8, poll);
  await expect(card.locator('[data-fact]', { hasText: 'Origin' }).locator('dd')).toHaveText(/^origin (D\d+|GS) · #\d+$/, poll);
  await expect(card.getByTestId('high-priority')).toHaveClass(/filled/);
  // The caption describes the heading, so the focus handed to it says whose knowledge the card shows.
  await expect(card.locator('.card-head h2')).toHaveAccessibleDescription(/^operator picture$/i);
  // The Filter fact across both columns, its custodian's answer and the 95 % bound on one line (review m-3).
  const filter = card.locator('[data-fact="Filter"] dd');
  await expect(filter).toHaveText(/^NIS (\d+\.\d|—) at D\d+ · 95 % bound 5\.99$/, poll);
  expect(await filter.evaluate((el) => el.getBoundingClientRect().height), 'the Filter fact on one 18 px line').toBeLessThan(19);
  // A track card whose track is not in the picture at the time shown keeps its header and summary alone: a focused Center
  // on goes with the rest, and the focus goes to the heading (I-1). At tick 1 the picture holds no track; then back.
  await card.getByTestId('center-on').focus();
  await page.evaluate(() => window.__skeinStore.getState().seek(1));
  await expect(card.getByTestId('summary')).toHaveText(/^Not in the operator picture at the time shown/, poll);
  await expect(card.locator('.card-head h2')).toBeFocused(poll);
  await page.evaluate(() => window.__skeinStore.getState().seek(3100));
  await expect(card.locator('[data-fact]')).toHaveCount(8, poll);
  // The previous event: with the look-ahead off nothing past T+05:10 is simulated, so `]` would find none. The notice
  // reads as `jumpNotice` words it over the page's own log, its tracks by station number.
  const events = (await page.evaluate(() => window.__skeinStore.getState().events)) as SimEvent[];
  const staleAfterS = await page.evaluate(() => window.__skeinStore.getState().session?.stale_after_s ?? Number.NaN);
  const to = prevEvent(events, 3100, 10);
  expect(to).not.toBeNull();
  await page.keyboard.press('[');
  await expect(page.getByTestId('jump-notice')).toHaveText(jumpNotice(events, to!, 10, staleAfterS), poll);
  await expect(page.getByTestId('jump-notice')).toHaveText(/^Jumped to T\+/);
  await expect(page.getByTestId('jump-notice')).not.toHaveText(/T\d+\.\d+/);
  await release();
  // A button the mouse clicked keeps the focus, and Space still plays and pauses there, as after a click on the map.
  await page.getByRole('button', { name: 'Tracks', exact: true }).click();
  await expect(page.getByTestId('list-slot')).toHaveAttribute('data-panel', 'tracks', poll);
  await page.keyboard.press(' ');
  await expect.poll(playing, poll).toBe(true);
  await page.keyboard.press(' ');
  await expect.poll(playing, poll).toBe(false);
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const ground = (await openGround(page))!;
  await page.mouse.click(stage.x + ground.x, stage.y + ground.y);
  await page.keyboard.press(' ');
  await expect.poll(playing, poll).toBe(true);
  await page.keyboard.press(' ');
  await expect.poll(playing, poll).toBe(false);
  // The drone card's words change once a second at any speed (D4): its query lands twice a second, for the footprint and
  // the NIS trace, but its position, speed and altitude wait for the card's own clock (`useSampled` at `FIGURE_HZ`), which
  // reads the answer last landed. The rule is relative: they change only when the card's clock reads, however many answers
  // land between its reads. How fast answers land is the runner's: about every 0.5 s here, 2 to 3 s on a runner drawing in
  // software, 5.9 s on PR #10's CI (its third run: a clock at 8 s then read 3 times over 3 answers, nothing to hold back),
  // so no period fixed in advance is sure to have answers to hold back. The test plays the clock itself: the card is
  // mounted again with its sampler captured (while it mounts, the page's `setInterval` gives its 1 s sampling interval an
  // hour and hands the test its handler, exactly one, or the premise fails; then it is put back). Then, at 4× (the run has
  // 222 s of wall time left there; at 16×, 55 s, which a runner's slow answers could outlast), each time 3 new answers have
  // landed the clock reads once, three times, and 3 answers more land after its last read: the answers outnumber the reads
  // by construction (each wait bounded, 60 s, or the premise fails), the position changes at least twice (a moving drone
  // and a clock that reads), and no figure changes more often than the clock read (a card that read its answer live would
  // change with each, 12 times or more).
  const [CLOCK_READS, ANSWERS_PER_READ] = [3, 3];
  await page.evaluate(() => window.__skeinStore.getState().select(null));
  await expect(card.locator('[data-fact]')).toHaveCount(0, poll);
  const captured = await page.evaluate(
    async ({ d, from }) => {
      const w = window as unknown as { __cardClock: () => void };
      const real = window.setInterval;
      let n = 0;
      window.setInterval = ((handler: TimerHandler, ms?: number, ...args: unknown[]) => {
        if (ms !== from) return real(handler, ms, ...args);
        n++;
        w.__cardClock = handler as () => void;
        return real(handler, 3_600_000, ...args);
      }) as typeof window.setInterval;
      try {
        window.__skeinStore.getState().select({ kind: 'drone', id: d });
        // The card's sampler starts as it mounts, asking…, before its first answer: on until that answer shows.
        const t0 = performance.now();
        while (document.querySelector('[data-testid="panel"] [data-fact="Position"] dd') === null && performance.now() - t0 < 60_000) await new Promise((r) => setTimeout(r, 10));
      } finally {
        window.setInterval = real;
      }
      return n;
    },
    { d: two[0], from: 1000 / FIGURE_HZ },
  );
  expect(captured, "premise: the card mounted again, its one sampling interval's handler captured").toBe(1);
  await expect(card.locator('[data-fact="Position"] dd')).toBeVisible(poll);
  const watched = await page.evaluate(
    async ({ d, reads, perRead }) => {
      const store = window.__skeinStore;
      const clock = (window as unknown as { __cardClock: () => void }).__cardClock;
      const counts: Record<string, number> = {};
      const last = new Map<string, string>();
      const read = () => {
        for (const el of document.querySelectorAll<HTMLElement>('[data-testid="panel"] [data-fact]')) {
          const [fact, text] = [el.dataset.fact!, el.querySelector('dd')?.textContent ?? ''];
          if (last.has(fact) && last.get(fact) !== text) counts[fact] = (counts[fact] ?? 0) + 1;
          last.set(fact, text);
        }
      };
      read();
      const observer = new MutationObserver(read);
      observer.observe(document.querySelector('[data-testid="panel"]')!, { subtree: true, childList: true, characterData: true });
      // Each answer about the drone for a new tick, as it lands.
      let answered = store.getState().droneInfo?.tick ?? -1;
      let answers = 0;
      const off = store.subscribe((next) => {
        const info = next.droneInfo;
        if (info !== null && info.id === d && info.tick !== answered) [answered, answers] = [info.tick, answers + 1];
      });
      const s = store.getState();
      const ended = () => store.getState().curr!.tick >= store.getState().session!.durationTicks;
      // Until `perRead` more answers have landed, 60 s at most: how long it took, or null.
      const awaitAnswers = async () => {
        const [from, began] = [answers, performance.now()];
        while (answers - from < perRead && performance.now() - began < 60_000 && !ended()) await new Promise((r) => setTimeout(r, 20));
        return answers - from >= perRead ? Math.round(performance.now() - began) : null;
      };
      const t0 = performance.now();
      s.setRate(40);
      s.play();
      const waits: (number | null)[] = [];
      let clocked = 0;
      while (clocked < reads) {
        const waited = await awaitAnswers();
        waits.push(waited);
        if (waited === null) break;
        clock();
        clocked++;
      }
      // Answers after the last read, none of them read: the last read's own render lands meanwhile.
      if (clocked === reads) waits.push(await awaitAnswers());
      const elapsed = performance.now() - t0;
      const stopped = ended();
      s.pause();
      observer.disconnect();
      off();
      return { elapsed: Math.round(elapsed), answers, counts, clocked, waits, stopped };
    },
    { d: two[0], reads: CLOCK_READS, perRead: ANSWERS_PER_READ },
  );
  const every = Math.round(watched.elapsed / Math.max(1, watched.answers));
  console.log(`cards: the drone card's clock read ${watched.clocked} times, each after ${ANSWERS_PER_READ} new answers, then ${ANSWERS_PER_READ} more (waits ${JSON.stringify(watched.waits)} ms); ${watched.answers} answers over ${watched.elapsed} ms at 4×, one every ${every} ms; the facts changed ${JSON.stringify(watched.counts)}`);
  expect(watched.stopped, 'premise: still playing through the window').toBe(false);
  expect({ clocked: watched.clocked, waits: watched.waits.length, last: watched.waits.at(-1) !== null }, `premise: each read, and the stretch after the last, had ${ANSWERS_PER_READ} new answers (waits ${JSON.stringify(watched.waits)} ms)`).toEqual({ clocked: CLOCK_READS, waits: CLOCK_READS + 1, last: true });
  expect(watched.counts.Position ?? 0, 'the position changed twice in the window').toBeGreaterThanOrEqual(2);
  for (const fact of ['Position', 'Speed', 'Altitude']) expect(watched.counts[fact] ?? 0, `${fact} changes over ${watched.answers} answers and ${watched.clocked} reads of the card's clock`).toBeLessThanOrEqual(watched.clocked);
  // An unheld track's card holds no custodian's answer, before a seek or after it, so no answer tells it a seek landed: the
  // landing itself reads it again at once (Task 2 review I1). T010 (origin 1, seq 22) is unheld at 2,450, the tick it is
  // confirmed, before the station hears its custodian (re-pinned for the station's links, U6; docs/perf/m2a-ui/unheld-scan.md);
  // a paused seek back to 150, before it is in the picture, shows its card's landed words by the next task, never the old
  // tick's (its custody history from T+04:05 under a clock at T+00:15).
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(2450);
    s.select({ kind: 'track', origin: 1, seq: 22 });
  });
  await expect(card.locator('[data-fact="Filter"] dd')).toHaveText('no custodian to ask', poll);
  const atLanding = await page.evaluate(
    () =>
      new Promise<{ summary: string; tick: number; info: boolean }>((resolve) => {
        const store = window.__skeinStore;
        const off = store.subscribe((next, prev) => {
          if (next.seeks === prev.seeks) return;
          off();
          setTimeout(() => resolve({ summary: document.querySelector('[data-testid="panel"] [data-testid="summary"]')?.textContent ?? '', tick: store.getState().curr!.tick, info: store.getState().droneInfo !== null }));
        });
        void store.getState().seek(150);
      }),
  );
  expect(atLanding, 'the unheld track card a task after the seek landed').toEqual({ summary: expect.stringMatching(/^Not in the operator picture at the time shown/), tick: 150, info: false });
});

/** The visible stage's inset centre, px in the stage: the point a fly centres. */
async function insetCentreOf(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate((inset) => {
    const v = window.__skeinStage;
    return { x: (v.left + inset.left + v.right - inset.right) / 2, y: (v.top + inset.top + v.bottom - inset.bottom) / 2 };
  }, FIT_INSET);
}

/**
 * How many pixels of the stage, or of `clip` (px in the page), are the control neutral's, within 12 levels a channel: what a
 * list row's hover draws on the map, a ring (R8) or an area's outline drawn again over itself (E9).
 */
async function controlPixels(page: Page, clip?: { x: number; y: number; width: number; height: number }): Promise<number> {
  const { data } = decodePng(await (clip ? page.screenshot({ clip }) : page.getByTestId('stage').screenshot()));
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(COLORS.control.slice(i, i + 2), 16));
  let n = 0;
  for (let o = 0; o < data.length; o += 4) if (Math.abs(data[o] - r) <= 12 && Math.abs(data[o + 1] - g) <= 12 && Math.abs(data[o + 2] - b) <= 12) n++;
  return n;
}

/** Drag the map by (dx, dy) from open ground, then let the frames settle before anything reads the marks (H8). */
async function dragMap(page: Page, dx: number, dy = 0): Promise<void> {
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const g = (await openGround(page))!;
  await page.mouse.move(stage.x + g.x, stage.y + g.y);
  await page.mouse.down();
  await page.mouse.move(stage.x + g.x + dx, stage.y + g.y + dy, { steps: 8 });
  await page.mouse.up();
  await framesSettled(page);
}

test("lists and instruments: F centres or fits, zoom steps by 2, a hand stops a fly; a covered selection is flown into sight; the chevron points and flies; the compass yields (F35, F16, CD2); the Tracks list: grouped 28 px rows, hover selects nothing, a click selects and centres, / finds by number or identity (design §4.8); the Drones and Areas lists; Truth's column and View as's own tracks (F23, F37)", { tag: '@heavy' }, async ({ page }) => {
  // Tagged @heavy: on CI it runs on one of the two @heavy runners, which split the @heavy tests test by test in file
  // order (`ci.yml`; `docs/perf/m1-5/d-measurements.md`, Step 5).
  // About 76.5 s here at its slowest of three (75.2–76.5 s, one worker, CPU at 33–54 %, M1.5b Task 6; 75.7–76.0 s at Task 5;
  // about 1.5 min once at 85–100 %):
  // the load and one seek, then flies and drags in a paused scene, each drag settled, the Tracks list (about 11 s: a
  // hover and its still window, a click's fly, a search, the arrows, a regroup and back, Space), the Drones and Areas
  // lists, Truth's column and View as (9.2–10.8 s: a WHY opened and an area framed, each with its still window, and three
  // lens switches), a switch to 3D and a fly there, the list scrolled in a short window (about 5.5 s), the list collapsed
  // and replaced by a card at the laptop's size, and nine still windows of about 2 s each. Task 6 adds one check of the
  // drone card's summary under View as, which costs nothing measurable; Task 7's fix round 1 a View-as track card and its
  // return to the operator picture (76.0–77.1 s); the final review's m-2 step in the short window two seeks and a
  // selection's scroll (79.0–81.2 s, three runs, one worker). M1.5d Task 8 zooms by the button to its limit, presses it
  // once more and fits again (10.0–10.9 s of its own): 114.0, 109.1 and 116.4 s over three runs on one worker with the
  // machine at 88–100 % CPU from other sessions, so 116.4 s × 5.5 × 1.6 = 1,025 s. M1.5d Task 9 rings a ghost in Truth
  // (6.2 s), hovers an area row (6.5 s) and, back on the map at the laptop's size, shows and hides the hover chevron (16.7 s:
  // a switch from 3D and up to six drags): 136.5, 137.8 and 135.1 s over three runs on one worker at 28–45 % CPU; its fix
  // round, three more on a loaded machine (58–100 % CPU, another worktree's suites running): 169.8, 147.1 and 143.7 s, so
  // 169.8 s × 5.5 × 1.6 = 1,495 s. M1.5d Task 12f adds Space and Enter on a row, Space in the search and two switches to
  // View as sampled to their rows (about 2 s): 2.3, 2.2 and 2.2 min over three runs on one worker, within the budget, which
  // stands. The Task 12e+12f fix round adds Ctrl+Space, a held Space and a keyup on a row, its description, and four seeks
  // under View as, each from a still scene (about 13 s): 150.5, 151.0 and 150.2 s over three runs on one worker, within the
  // budget, which stands.
  test.setTimeout(onCi(ciTimeout(169_800)));
  const poll = { timeout: 20_000 };
  await atFiveTen(page);
  const frame = await frameMs(page);
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const mpp = () => page.evaluate(() => window.__skeinView.mpp);
  const fit = await mpp();
  const zoomFrom = await framesDrawn(page);
  // Rendering on demand (Task 8b): paused, a fly keeps the canvas drawing of itself (`view.moving`, 8b-1), read on the frame
  // that began it, whatever the frame rate. Without that it would end as one late cut, at the labels' owed frame (review I-4).
  // It is read at the microtask checkpoint after the frame callback that set the goal: r3f runs every `useFrame` in one
  // animation-frame callback, so the read sees that frame's `moving` before any later frame. A timer poll cannot: when a
  // frame outlasts FLY_MS (CI's software frames take about a second), Chromium runs the next frame before the timer, and the
  // poll first sees the fly already ended (PR #8's CI; reproduced at 60× CPU throttling in 9 of 10 flies).
  const onBegin = await page.evaluate(
    () =>
      new Promise<{ moving: boolean; running: boolean }>((resolve) => {
        const f = window.__skeinFlight;
        let goal = f.goal;
        Object.defineProperty(f, 'goal', {
          configurable: true,
          enumerable: true,
          get: () => goal,
          set: (g: object | null) => {
            goal = g;
            if (g !== null) queueMicrotask(() => resolve({ moving: window.__skeinView.moving, running: goal !== null }));
          },
        });
        document.querySelector<HTMLButtonElement>('.zoom button[aria-label="Zoom in"]')!.click();
      }),
  );
  await page.waitForFunction(() => window.__skeinFlight.goal === null, undefined, poll);
  await page.evaluate(() => {
    const f = window.__skeinFlight;
    Object.defineProperty(f, 'goal', { value: f.goal, writable: true, configurable: true, enumerable: true });
  });
  expect(onBegin.running, 'the zoom outlasts the frame that began it').toBe(true);
  expect(onBegin.moving, 'a paused fly keeps the canvas drawing (8b-1)').toBe(true);
  await expect.poll(mpp, poll).toBeCloseTo(fit / 2, 3);
  // It drew frame after frame, FLY_MS's worth at this machine's frame time, up to 4 (2 on CI's frames of about a second:
  // the one that began it and the one that ended it), and draws nothing once it has ended.
  const flown = Math.max(2, Math.min(4, Math.floor(FLY_MS / frame)));
  expect((await framesDrawn(page)) - zoomFrom, 'frames while the zoom flew').toBeGreaterThanOrEqual(flown);
  expect(await framesWhileStill(page, frame), 'frames paused, once the zoom has flown').toBe(0);
  // F brings the drone farthest from the inset centre there, at the scale shown.
  const c = await insetCentreOf(page);
  const far = await page.evaluate(([cx, cy]) => {
    const m = window.__skeinMarks;
    let best = { id: -1, d: -1 };
    for (let i = 0; i < m.count; i++) {
      const d = Math.hypot(m.x[i] - cx, m.y[i] - cy);
      if (m.kind[i] === 1 && m.visible[i] && d > best.d) best = { id: m.a[i], d };
    }
    window.__skeinStore.getState().select({ kind: 'drone', id: best.id });
    return best.id;
  }, [c.x, c.y]);
  await page.keyboard.press('f');
  const offCentre = async () => {
    const [p, q] = [await droneAt(page, far), await insetCentreOf(page)];
    return Math.hypot(p.x - q.x, p.y - q.y);
  };
  await expect.poll(offCentre, poll).toBeLessThan(2);
  expect(await mpp()).toBeCloseTo(fit / 2, 3);
  // With nothing selected, F fits the exercise area.
  await page.keyboard.press('Escape');
  await page.keyboard.press('f');
  await expect.poll(mpp, poll).toBeCloseTo(fit, 3);
  // Zoomed in by the button, pressed from the keyboard, to the camera's closest: the button then says it is spent,
  // `aria-disabled` (never `disabled`, which would drop the focus: R1), and keeps the focus; one more press flies nothing
  // and leaves the scale (M1.5b carry). Zoom out stays available. F then fits again for what follows.
  const zoomIn = page.getByRole('button', { name: 'Zoom in' });
  const lastFly = () => page.evaluate(() => window.__skeinFlight.doneAt);
  await zoomIn.focus();
  for (let k = 0; k < 8 && (await mpp()) > MIN_MPP * (1 + 1e-6); k++) {
    await expect(zoomIn, `step ${k}`).not.toHaveAttribute('aria-disabled', 'true');
    const done = await lastFly();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate((d) => window.__skeinFlight.doneAt !== d && window.__skeinFlight.goal === null && window.__skeinFlight.asked === null, done), poll).toBe(true);
  }
  expect(await mpp()).toBeCloseTo(MIN_MPP, 6);
  await expect(zoomIn).toHaveAttribute('aria-disabled', 'true', poll);
  await expect(zoomIn).toBeFocused();
  // Spent and focused from the keyboard, it shows its focus ring whole, in the control accent: only its icon fades (Task 8
  // review m-2).
  expect(
    await zoomIn.evaluate((el) => {
      const [s, icon, root] = [getComputedStyle(el), getComputedStyle(el.querySelector('svg')!), getComputedStyle(document.documentElement)];
      const hex = root.getPropertyValue('--control').trim();
      const control = `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
      return { focusVisible: el.matches(':focus-visible'), opacity: s.opacity, ring: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor === control}`, icon: icon.opacity };
    }),
  ).toEqual({ focusVisible: true, opacity: '1', ring: 'solid 2px true', icon: '0.5' });
  await expect(page.getByRole('button', { name: 'Zoom out' })).not.toHaveAttribute('aria-disabled', 'true');
  await framesSettled(page);
  const [spentAt, spentScale] = [await lastFly(), await page.getByTestId('scale-bar').getAttribute('data-mpp')];
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => [window.__skeinFlight.asked, window.__skeinFlight.goal]), 'a spent button asks no fly').toEqual([null, null]);
  await framesSettled(page);
  expect([await lastFly(), await page.getByTestId('scale-bar').getAttribute('data-mpp')]).toEqual([spentAt, spentScale]);
  await expect(zoomIn).toBeFocused();
  await zoomIn.blur();
  await page.keyboard.press('f');
  await expect.poll(mpp, poll).toBeCloseTo(fit, 3);
  await expect(zoomIn).not.toHaveAttribute('aria-disabled', 'true', poll);
  // A wheel in the same task as F stops the fly before its first frame (the controls' `start`).
  const before = await page.evaluate(() => window.__skeinFlight.doneAt);
  await page.evaluate(() => {
    const canvas = document.querySelector('.scene canvas')!;
    window.__skeinStore.getState().select({ kind: 'drone', id: 1 });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }));
    canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 1, clientX: 700, clientY: 400 }));
  });
  await expect.poll(() => page.evaluate(() => window.__skeinFlight.asked === null && window.__skeinFlight.goal === null), poll).toBe(true);
  expect(await page.evaluate(() => window.__skeinFlight.doneAt)).toBe(before);
  await page.keyboard.press('Escape');
  // A drone where the card will open (the canvas's last 320 px, above the instruments), clicked, is flown into sight.
  // Zoomed in a step, the exercise area reaches under it; else a drag to the right (the map follows the hand) brings one.
  // The wheel's zoom lands in a frame of its own: read the scale once the frames settle (H8).
  await framesSettled(page);
  const wheeled = await mpp();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(mpp, poll).toBeCloseTo(wheeled / 2, 3);
  await framesSettled(page);
  const inSight = async (id: number) => {
    const [p, v] = [await droneAt(page, id), await page.evaluate(() => window.__skeinStage)];
    return p.x >= v.left + FIT_INSET.left && p.x <= v.right - FIT_INSET.right && p.y >= v.top + FIT_INSET.top && p.y <= v.bottom - FIT_INSET.bottom;
  };
  const under = () =>
    page.evaluate((w) => {
      const m = window.__skeinMarks;
      for (let i = 0; i < m.count; i++) if (m.kind[i] === 1 && m.visible[i] && m.x[i] > w - 300 && m.x[i] < w - 40 && m.y[i] > 80 && m.y[i] < 540) return { id: m.a[i], x: m.x[i], y: m.y[i] };
      return null;
    }, stage.width);
  for (let k = 0; k < 6 && !(await under()); k++) await dragMap(page, 150);
  const d = (await under())!;
  // Clicked where it stands now, again until picked (the 8b C1 test's pattern): a runner can still be drawing.
  await expect(async () => {
    const p = await droneAt(page, d.id);
    await page.mouse.click(stage.x + p.x, stage.y + p.y);
    await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', `drone:${d.id}`, { timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  await expect.poll(() => inSight(d.id), poll).toBe(true);
  // Dragged off the stage, under the card, the chevron points at it, clear of every label; its click flies it back.
  await dragMap(page, 600);
  await dragMap(page, 600);
  await expect(page.getByTestId('offscreen-chevron')).toBeVisible(poll);
  await expect.poll(() => labelsOutside(page), poll).toEqual([]);
  await expect.poll(() => furnitureProblems(page), poll).toEqual([]);
  // Its moves ask frames of their own (`requestFrame`); once it stands still, nothing more is drawn.
  expect(await framesWhileStill(page, frame), 'frames paused, the chevron shown').toBe(0);
  // By its accessible name, as assistive technology finds it.
  await page.getByRole('button', { name: 'Center on the selection (F)' }).click();
  await expect.poll(() => inSight(d.id), poll).toBe(true);
  await expect(page.getByTestId('offscreen-chevron')).toBeHidden(poll);
  expect(await framesWhileStill(page, frame), 'frames paused, once the chevron has flown').toBe(0);
  // Dragged under the compass, the drone shows through it; dragged off, `data-over` follows what stands under it.
  await framesSettled(page);
  const [compass, p] = [(await page.locator('.compass').boundingBox())!, await droneAt(page, d.id)];
  await dragMap(page, compass.x + compass.width / 2 - (stage.x + p.x), compass.y + compass.height / 2 - (stage.y + p.y));
  await expect(page.locator('.compass')).toHaveAttribute('data-over', '1', poll);
  await dragMap(page, -200, -200);
  await framesSettled(page);
  await expect(page.locator('.compass')).toHaveAttribute('data-over', (await symbolsUnder(page, page.locator('.compass'))) > 0 ? '1' : '0', poll);
  // The Tracks list, open by default (design §3.1, §4.8): Esc clears the selection, then the list's rows.
  await page.keyboard.press('Escape');
  const slot = page.getByTestId('list-slot');
  await expect(slot).toHaveAttribute('data-panel', 'tracks', poll);
  const rows = slot.locator('.list-row');
  await expect.poll(() => rows.count(), poll).toBeGreaterThan(0);
  expect((await rows.first().boundingBox())!.height).toBe(28);
  expect(await slot.locator('.list-group h3').first().textContent()).toMatch(/^(Needs attention|Held|Not yet held) \d+$/);
  // One holder rule (review I-1): the rows not unheld are the HUD's held count, N of `N/12 held`. An unheld row reads
  // `unheld 0:12`, and an unacknowledged loss sits in Needs attention as `lost 0:05`, no track (M1.5c Task 6).
  const agree = async () => {
    const hud = Number(/^(\d+)\//.exec((await page.getByTestId('custody').innerText()).trim())?.[1]);
    const statuses = await slot.locator('.list-row .status').allTextContents();
    return { hud, list: statuses.filter((t) => !/^(unheld|lost)\b/.test(t)).length };
  };
  await expect.poll(async () => { const a = await agree(); return a.hud === a.list && a.hud > 0; }, poll).toBe(true);
  // Hover: a ring on the map, nothing selected. It draws its frame, then nothing more while the list refreshes at 1 Hz.
  const hoverFrom = await framesDrawn(page);
  await rows.first().hover();
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().hover), poll).not.toBeNull();
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toBeNull();
  expect(await framesWhileStill(page, frame), 'frames paused, the list open and a row hovered').toBe(0);
  expect((await framesDrawn(page)) - hoverFrom, 'the hover ring drew').toBeGreaterThanOrEqual(1);
  // Click: selected and flown to the inset centre; its row shows it selected.
  const key = (await rows.first().getAttribute('data-key'))!;
  await rows.first().click();
  const sel = await page.evaluate(() => window.__skeinStore.getState().selection as { origin: number; seq: number });
  const trackOffCentre = async () => {
    const [q, m] = [
      await insetCentreOf(page),
      await page.evaluate(
        ([o, s]) => {
          const k = window.__skeinMarks;
          for (let i = 0; i < k.count; i++) if (k.kind[i] === 2 && k.a[i] === o && k.b[i] === s) return { x: k.x[i], y: k.y[i] };
          return { x: NaN, y: NaN };
        },
        [sel.origin, sel.seq],
      ),
    ];
    return Math.hypot(m.x - q.x, m.y - q.y);
  };
  await expect.poll(trackOffCentre, poll).toBeLessThan(2);
  await expect(slot.locator(`[data-key="${key}"]`)).toHaveAttribute('aria-selected', 'true', poll);
  // `/`, then the identity finds that row; its number does too; Esc clears the search, then the selection.
  // Typed straight after `/`, with no wait: every key reaches the search, none the view's shortcuts (review m-4).
  await page.keyboard.press('/');
  await page.keyboard.type(`${sel.origin}.${sel.seq}`);
  await expect(page.getByTestId('list-search')).toBeFocused();
  await expect(page.getByTestId('list-search')).toHaveValue(`${sel.origin}.${sel.seq}`);
  await expect(slot.locator(`[data-key="${key}"]`)).toBeVisible(poll);
  // Space in the search types a space and plays nothing: a text field keeps it (the owner's ruling, 2026-10-09).
  await page.keyboard.press(' ');
  await expect(page.getByTestId('list-search')).toHaveValue(`${sel.origin}.${sel.seq} `);
  expect(await page.evaluate(() => window.__skeinStore.getState().playing)).toBe(false);
  await page.getByTestId('list-search').fill(key.replace('track:', ''));
  await expect(slot.locator(`[data-key="${key}"]`)).toBeVisible(poll);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('list-search')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'none', poll);
  // The down arrow moves the focus through the rows; Enter selects. The pointer rests off the list, on the banner, so the
  // ring follows the keyboard alone.
  await page.mouse.move(800, 890);
  await rows.first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('panel')).not.toHaveAttribute('data-selected', 'none', poll);
  // A focused row that moves to another group keeps the focus and its ring (review I-2): its track's links taken out of a
  // frame send it to Not yet held (unheld, with no custody entry in the log: under 10 s, M1.5c Task 6's C5), and the frame
  // given back returns it to Held.
  const moved = (await rows.nth(1).getAttribute('data-key'))!;
  // The selected track by its identity: the row's hover names it so (`sameHover`), the selection its station number too (F38).
  const own = await page.evaluate(() => {
    const { kind, origin, seq } = window.__skeinStore.getState().selection as { kind: string; origin: number; seq: number };
    return { kind, origin, seq };
  });
  const groupOf = () => page.evaluate((k) => document.querySelector(`.list-row[data-key="${k}"]`)?.closest('.list-group')?.getAttribute('aria-labelledby'), moved);
  const kept = () => page.evaluate(() => ({ focus: document.activeElement?.getAttribute('data-key'), hover: window.__skeinStore.getState().hover }));
  const startGroup = await groupOf();
  // At T+05:10 every operator track is held (OD26: custodians keep station, M2a), so the row starts in Held.
  expect(startGroup).toBe('list-group-held');
  await page.evaluate(([o, s]) => {
    const st = window.__skeinStore.getState();
    const c = st.curr!;
    const links = c.links.filter((_, i) => {
      const at = i - (i % 4);
      return !(c.links[at + 1] === o && c.links[at + 2] === s);
    });
    (window as unknown as { __t4Frame: unknown }).__t4Frame = c;
    st.receiveFrame({ ...c, links, events: [], stats: { ...c.stats, ticksStepped: 0, preview: false } }, performance.now());
  }, [own.origin, own.seq]);
  await expect.poll(groupOf, poll).toBe('list-group-young');
  expect(await kept()).toEqual({ focus: moved, hover: own });
  await page.evaluate(() => {
    const st = window.__skeinStore.getState();
    const c = (window as unknown as { __t4Frame: { stats: object } }).__t4Frame;
    st.receiveFrame({ ...c, events: [], stats: { ...c.stats, ticksStepped: 0, preview: false } }, performance.now());
  });
  await expect.poll(groupOf, poll).toBe(startGroup);
  expect(await kept()).toEqual({ focus: moved, hover: own });
  // Space on a focused row plays and pauses, as everywhere outside a text field (the owner's ruling, 2026-10-09: two of three
  // cold visitors pressed it with a row focused and the run played on): the focus stays on the row and nothing is selected
  // (R1). Enter on the row still selects it. Elsewhere Space plays and pauses too.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'none', poll);
  const spaceRow = slot.locator(`.list-row[data-key="${moved}"]`);
  await expect(spaceRow).toBeFocused();
  const playingNow = () => page.evaluate(() => window.__skeinStore.getState().playing);
  await page.keyboard.press(' ');
  await expect.poll(playingNow, poll).toBe(true);
  await page.keyboard.press(' ');
  await expect.poll(playingNow, poll).toBe(false);
  expect(await page.evaluate(() => window.__skeinStore.getState().selection), 'Space on the row selects nothing').toBeNull();
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'none');
  await expect(spaceRow).toBeFocused();
  // Its age says what it measures to the keyboard and a screen reader too, as the row's description (Task 12e+12f review m7).
  await expect(spaceRow).toHaveAccessibleDescription(TRACK_AGE_TITLE);
  // Ctrl+Space presses nothing either: nothing selected, nothing played (m2: Chromium pressed the row, which selected itself).
  await page.keyboard.press('Control+ ');
  expect(await page.evaluate(() => [window.__skeinStore.getState().selection, window.__skeinStore.getState().playing]), 'Ctrl+Space on the row').toEqual([null, false]);
  // A held Space toggles once (m3: each auto-repeat toggled it): pressed, five repeats, released, then one press to pause.
  await page.evaluate(() => {
    const w = window as unknown as { __toggles: number; __togglesOff: () => void };
    let was = window.__skeinStore.getState().playing;
    w.__toggles = 0;
    w.__togglesOff = window.__skeinStore.subscribe(() => {
      const now = window.__skeinStore.getState().playing;
      if (now !== was) w.__toggles++;
      was = now;
    });
  });
  await page.keyboard.down(' ');
  for (let i = 0; i < 5; i++) await page.keyboard.down(' ');
  await page.keyboard.up(' ');
  await expect.poll(playingNow, poll).toBe(true);
  await page.keyboard.press(' ');
  await expect.poll(playingNow, poll).toBe(false);
  const toggles = await page.evaluate(() => {
    const w = window as unknown as { __toggles: number; __togglesOff: () => void };
    w.__togglesOff();
    return w.__toggles;
  });
  expect(toggles, 'play toggled by a held Space, then by one press').toBe(2);
  expect(await page.evaluate(() => window.__skeinStore.getState().selection), 'Space held on the row selects nothing').toBeNull();
  await expect(spaceRow).toBeFocused();
  // The keyup guard (m1): Space's keyup on a row has its default prevented, so an engine that presses a button from the keyup
  // alone presses nothing. Chromium presses none once the keydown is prevented, so here only the guard itself shows: a Space
  // keyup dispatched to the row is cancelled.
  expect(await spaceRow.evaluate((el) => !el.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true, cancelable: true }))), "Space's keyup on the row, cancelled").toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', `track:${own.origin}.${own.seq}`, poll);
  expect(await playingNow()).toBe(false);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press(' ');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().playing), poll).toBe(true);
  await page.keyboard.press(' ');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().playing), poll).toBe(false);
  // Back to T+05:10, where the lists below are read: each Space pair above played the run for as long as this runner's round
  // trips took, so the tick they left was the runner's (the sweep with slow frames read a Truth list with no vehicle absent).
  await page.evaluate(() => window.__skeinStore.getState().seek(3100));
  await page.waitForFunction(() => window.__skeinStore.getState().landed === 3100, undefined, poll);
  // The Drones list (F23): every drone, grouped as the HUD's fleet words count them (no guard in Valley Watch by T+05:10);
  // a row's click opens its WHY, and the canvas then draws nothing. No name overflows its column (M8).
  await page.keyboard.press('Escape');
  const overflow = () => slot.locator('.list-row .name').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).length);
  await page.getByRole('button', { name: 'Drones', exact: true }).click();
  await expect(slot).toHaveAttribute('data-panel', 'drones', poll);
  await expect.poll(() => slot.locator('button.list-row').count(), poll).toBe(50);
  // Its own columns (a 34 px name, review m-3) cut no name.
  await expect.poll(overflow, poll).toBe(0);
  // Read once, safely only because the scene is paused: the HUD's words and the heads cannot move between the reads.
  const fleetWords = /^(\d+) custody · (\d+) search$/.exec(await page.getByTestId('fleet').innerText())!;
  expect(await slot.locator('.list-group h3').allTextContents()).toEqual(expect.arrayContaining([`Custody ${fleetWords[1]}`, `Searching ${fleetWords[2]}`]));
  await slot.locator('button.list-row', { hasText: /holding T\d{3,}/ }).first().click();
  await expect(page.getByTestId('reason')).toBeVisible(poll);
  expect(await framesWhileStill(page, frame), 'frames paused, the Drones list open, a row focused and its WHY shown').toBe(0);
  // The Areas list: each area's rank and the drones inside; a click frames one, and the fly settles to no frame.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Areas', exact: true }).click();
  await expect(slot.locator('.list-row .status').first()).toHaveText(/^(P1|P2|pending)$/, poll);
  await expect(slot.locator('.list-row .aside').first()).toHaveText(/^\d+ inside$/, poll);
  expect(await overflow()).toBe(0);
  const framedFrom = await page.evaluate(() => window.__skeinFlight.doneAt);
  await slot.locator('button.list-row').last().click();
  await expect.poll(() => page.evaluate((d) => window.__skeinFlight.doneAt !== d && window.__skeinFlight.goal === null, framedFrom), poll).toBe(true);
  expect(await framesWhileStill(page, frame), 'frames paused, an area framed, its row focused').toBe(0);
  // Its row hovered, with nothing else ringed, draws its outline again over itself in the control neutral (E9; the M1.5b
  // carry: an area row rang nothing on the map), in the frame the hover asks; then nothing more.
  const areaRow = slot.locator('button.list-row').last();
  const areaIndex = Number((await areaRow.getAttribute('data-key'))!.split(':')[1]);
  await page.mouse.move(800, 890);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().hover), poll).toBeNull();
  await framesSettled(page);
  const [outlineBefore, outlineFrom] = [await controlPixels(page), await framesDrawn(page)];
  await areaRow.hover(poll);
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().hover), poll).toEqual({ kind: 'area', i: areaIndex });
  expect(await framesWhileStill(page, frame), 'frames paused, an area row hovered').toBe(0);
  const outlineFrames = (await framesDrawn(page)) - outlineFrom;
  expect(outlineFrames, 'the frames an area row hover drew').toBeGreaterThanOrEqual(1);
  expect(outlineFrames, 'the frames an area row hover drew').toBeLessThanOrEqual(2);
  const outlineAfter = await controlPixels(page);
  expect(outlineAfter - outlineBefore, `control-neutral px with the area hovered (${outlineAfter}) and without (${outlineBefore})`).toBeGreaterThan(400);
  // Truth: the evaluator's column.
  await page.getByRole('button', { name: 'Tracks', exact: true }).click();
  await page.keyboard.press('2');
  await expect.poll(() => slot.locator('.list-row .evaluator').count(), poll).toBeGreaterThan(0);
  await expect(slot.locator('.list-row .evaluator').first()).toHaveText(/^(V\d+|—)$/, poll);
  // A vehicle not in the picture (Truth's ghost): its row's click flies to the ghost and selects nothing; the row focused
  // rings the ghost where it stands, in the control neutral (E9; M1.5b m-9); with the focus and the pointer gone, no ring.
  const hoverNow = () => page.evaluate(() => window.__skeinStore.getState().hover);
  const ghostRow = slot.locator('[aria-labelledby="list-group-absent"] .list-row').first();
  const ghostIndex = Number((await ghostRow.getAttribute('data-key', poll))!.split(':')[1]);
  const ghostFlown = await page.evaluate(() => window.__skeinFlight.doneAt);
  await ghostRow.click(poll);
  await expect.poll(() => page.evaluate((d) => window.__skeinFlight.doneAt !== d && window.__skeinFlight.goal === null, ghostFlown), poll).toBe(true);
  await expect.poll(hoverNow, poll).toEqual({ kind: 'vehicle', v: ghostIndex });
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toBeNull();
  await framesSettled(page);
  const ghostAt = (await page.evaluate(
    ([kind, v]) => {
      const m = window.__skeinMarks;
      for (let k = 0; k < m.count; k++) if (m.kind[k] === kind && m.a[k] === v) return { x: m.x[k], y: m.y[k] };
      return null;
    },
    [MARK.ghost, ghostIndex],
  ))!;
  const ringBox = { x: stage.x + ghostAt.x - 20, y: stage.y + ghostAt.y - 20, width: 40, height: 40 };
  const ghostRinged = await controlPixels(page, ringBox);
  await page.mouse.move(800, 890);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect.poll(hoverNow, poll).toBeNull();
  await framesSettled(page);
  const ghostBare = await controlPixels(page, ringBox);
  expect(ghostRinged - ghostBare, `control-neutral px at the ghost, ringed (${ghostRinged}) and not (${ghostBare})`).toBeGreaterThan(20);
  // View as a drone holding a track: its own record (F37, M16). Its Drones list holds itself alone, holding its own track
  // by its own name; its Tracks list, its own tracks, never a T name.
  await page.keyboard.press('1');
  await page.getByRole('button', { name: 'Drones', exact: true }).click();
  await slot.locator('button.list-row', { hasText: /holding T/ }).first().click();
  // The switch to View as (`3`), sampled on each animation frame until the list shows a row with the drone's answer in the
  // store, 20 s at most (Task 12f): the list reads its rows from the first frame that holds the answer, a frame or two after
  // it lands, never from a frame drawn before it (Task 12e saw `Known to D39` stand empty, a read of none yet, until the next
  // 1 Hz read). Until then it shows no count and no row, nor the operator picture's (Task 12e+12f review m4: with the pending
  // state taken out, the Drones list showed the station's 50 under View as, the Tracks list its 11 by station number). The
  // Drones list here; the Tracks list's switch below.
  type ViewSample = { answered: boolean; count: string; rows: number; numbered: number };
  const toView = () =>
    page.evaluate(
      () =>
        new Promise<ViewSample[]>((resolve) => {
          const out: ViewSample[] = [];
          window.__skeinStore.getState().setLens('view');
          const t0 = performance.now();
          const step = () => {
            const names = [...document.querySelectorAll('[data-testid="list-slot"] .list-row .name')].map((el) => el.textContent ?? '');
            const s = {
              answered: window.__skeinStore.getState().viewResult !== null,
              count: document.querySelector('[data-testid="list-count"]')?.textContent ?? '',
              rows: document.querySelectorAll('[data-testid="list-slot"] .list-row').length,
              numbered: names.filter((n) => /^T\d{3}/.test(n)).length,
            };
            out.push(s);
            if ((s.answered && s.rows > 0) || performance.now() - t0 > 20_000) resolve(out);
            else requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        }),
    );
  const viewRead = (samples: ViewSample[]) => {
    const answered = samples.findIndex((s) => s.answered);
    const shown = samples.findIndex((s) => s.answered && s.rows > 0);
    return {
      frames: samples.length,
      answerToRows: answered < 0 || shown < 0 ? null : shown - answered,
      read: [...new Set(samples.map((s) => `${s.count}|${s.rows}`))],
      early: [...new Set(samples.filter((s) => !s.answered).map((s) => `${s.count}|${s.rows}`))].filter((r) => r !== '|0'),
      most: Math.max(...samples.map((s) => s.rows)),
      numbered: Math.max(...samples.map((s) => s.numbered)),
    };
  };
  const dronesView = viewRead(await toView());
  await expect.poll(() => slot.locator('button.list-row').count(), poll).toBe(1);
  await expect(slot.locator('.list-row .status')).toHaveText(/^holding (D\d+|GS)·#\d+$/, poll);
  // The Tracks list's switch: back to the operator picture with the Tracks list open, the drone still selected, then View as.
  await page.getByRole('button', { name: 'Tracks', exact: true }).click();
  await page.keyboard.press('1');
  await expect(slot.locator('.list-group h3').first()).not.toHaveText(/^Known to/, poll);
  const tracksView = viewRead(await toView());
  console.log(`the lists under View as, from the switch: ${JSON.stringify({ drones: dronesView, tracks: tracksView })}`);
  // No empty read (a count of 0, or a count with no row), nothing at all before the answer, and the rows within a few frames of
  // the answer, as a landing's; the Drones list never more than the viewed drone's row, the Tracks list no station number.
  for (const [list, v] of [['Drones', dronesView], ['Tracks', tracksView]] as const) {
    expect(v.read.filter((r) => r !== '|0' && !/^[1-9]\d*\|[1-9]/.test(r)), `${list}: what the list showed before its rows`).toEqual([]);
    expect(v.early, `${list}: what the list showed before the answer`).toEqual([]);
    expect(v.answerToRows !== null && v.answerToRows < 8, `${list}: frames from the answer to the rows, ${v.answerToRows}`).toBe(true);
  }
  expect([dronesView.most, tracksView.numbered], 'the Drones list: rows at most; the Tracks list: rows named by a station number').toEqual([1, 0]);
  await expect(slot.locator('.list-group h3').first()).toHaveText(/^Known to D\d+ \d+$/, poll);
  for (const name of await slot.locator('.list-row .name').allTextContents()) expect(name).toMatch(/^(D\d+|GS)·#\d+$/);
  expect(await overflow()).toBe(0);
  // A seek under View as, the Tracks list open (Task 12e+12f review m4): the landing drops the drone's answer with the old tick,
  // and the rows of the tick landed read within a few frames of the answer for it, as at a switch, never at the list's next
  // 1 Hz read (with the landing read on the first frame that shows the tick, before the answer, the review saw 4 to 10 frames
  // and this test up to 12). To T+01:00 and back, twice, each from a still scene, read on every animation frame from the seek,
  // 20 s at most; each seek sent `offset` ms after the scene settled, so the four fall at four places in that 1 Hz read's
  // second (one that falls just after the answer cannot tell the two apart).
  const viewLanding = (to: number, offset: number) =>
    page.evaluate(
      ({ to, offset }) =>
        new Promise<{ answerToRows: number | null; before: string; after: string }>((resolve) => {
          const keys = () => [...document.querySelectorAll('[data-testid="list-slot"] .list-row')].map((el) => el.getAttribute('data-key')).join(' ');
          const before = keys();
          let [frames, answered, changed, t0] = [0, -1, -1, 0];
          const step = () => {
            frames++;
            const s = window.__skeinStore.getState();
            if (answered < 0 && s.landed === to && s.viewResult?.view.tick === to) answered = frames;
            if (changed < 0 && keys() !== before) changed = frames;
            if ((answered >= 0 && changed >= 0) || performance.now() - t0 > 20_000) resolve({ answerToRows: answered < 0 || changed < 0 ? null : changed - answered, before, after: keys() });
            else requestAnimationFrame(step);
          };
          setTimeout(() => {
            t0 = performance.now();
            void window.__skeinStore.getState().seek(to);
            requestAnimationFrame(step);
          }, offset);
        }),
      { to, offset },
    );
  const landings: { to: number; answerToRows: number | null; moved: boolean }[] = [];
  for (const [to, offset] of [
    [600, 0],
    [3100, 400],
    [600, 200],
    [3100, 600],
  ]) {
    await framesSettled(page);
    const r = await viewLanding(to, offset);
    landings.push({ to, answerToRows: r.answerToRows, moved: r.before !== r.after });
  }
  console.log(`seeks under View as, frames from the answer to the rows: ${JSON.stringify(landings)}`);
  expect(landings.every((l) => l.moved), 'premise: the rows differ between T+01:00 and T+05:10').toBe(true);
  expect(landings.filter((l) => l.answerToRows === null || l.answerToRows < 0 || l.answerToRows >= 5), 'frames from the answer to the rows, under 5').toEqual([]);
  await expect(slot.locator('.list-group h3').first()).toHaveText(/^Known to D\d+ \d+$/, poll);
  // The drone card names its track as the drone knows it, never by a station number (M16).
  await expect(page.getByTestId('summary')).toHaveText(/^Holding (D\d+|GS)·#\d+ since/, poll);
  // A track of its own opens the drone's own record of it, whose action returns to the operator picture, where an order is
  // given, the selection kept (design §5; review m-4).
  const ownRow = slot.locator('button.list-row').first();
  const ownKey = await ownRow.getAttribute('data-sel');
  await ownRow.click();
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', ownKey!, poll);
  await expect(page.getByTestId('panel-lens')).toHaveText(/^D\d+'s own record$/, poll);
  await expect(page.getByTestId('panel').locator('.card-head h2')).toHaveAccessibleDescription(/^d\d+'s own record$/i);
  await expect(page.getByTestId('high-priority')).toHaveCount(0);
  // Pressed from the keyboard, it hands the focus to the card's heading, never leaving it on the button that turns into Set
  // high priority: a second Enter or Space sends no order (the controller's ruling).
  await page.getByTestId('operator-picture').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('panel-lens')).toHaveText('Operator picture', poll);
  await expect(page.getByTestId('panel').locator('.card-head h2')).toBeFocused(poll);
  await expect(page.getByTestId('panel').locator('.card-head h2')).toHaveAccessibleDescription(/^operator picture$/i);
  await page.keyboard.press('Enter');
  await page.keyboard.press(' ');
  await page.evaluate(() => window.__skeinStore.getState().pause());
  expect(await page.evaluate(() => window.__skeinStore.getState().pending.length), 'no order sent by a second press').toBe(0);
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toEqual(expect.objectContaining({ kind: 'track' }));
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', ownKey!);
  await page.keyboard.press('1');
  await framesSettled(page);
  // In 3D, zoomed in two steps, F flies a drone 1–2 km out (or the farthest in front) to the inset centre too: within 4 px,
  // a pixel or two beyond the map's 2 for the frame's own rounding (review I-2). Then the canvas draws nothing.
  await page.keyboard.press('p');
  await expect.poll(() => page.evaluate(() => window.__skeinView.mode === '3d' && !window.__skeinView.moving), poll).toBe(true);
  for (let step = 0; step < 2; step++) {
    const was = await mpp();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect.poll(mpp, poll).toBeCloseTo(was / 2, 3);
  }
  await framesSettled(page);
  const q = await insetCentreOf(page);
  const scale = await mpp();
  const far3d = await page.evaluate(
    ([cx, cy, m3]) => {
      const m = window.__skeinMarks;
      let [inBand, farthest] = [-1, { id: -1, d: -1 }];
      for (let i = 0; i < m.count; i++) {
        if (m.kind[i] !== 1 || m.behind[i]) continue;
        const d = Math.hypot(m.x[i] - cx, m.y[i] - cy) * m3;
        if (d >= 1000 && d <= 2000 && inBand < 0) inBand = m.a[i];
        if (d > farthest.d) farthest = { id: m.a[i], d };
      }
      const id = inBand >= 0 ? inBand : farthest.id;
      window.__skeinStore.getState().select({ kind: 'drone', id });
      return id;
    },
    [q.x, q.y, scale],
  );
  await page.keyboard.press('f');
  const offCentre3d = async () => {
    const [p3, c3] = [await droneAt(page, far3d), await insetCentreOf(page)];
    return Math.hypot(p3.x - c3.x, p3.y - c3.y);
  };
  await expect.poll(offCentre3d, poll).toBeLessThan(4);
  expect(await framesWhileStill(page, frame), 'frames paused, once the 3D fly has flown').toBe(0);
  // A list that overflows (a short window): a scroll asks the canvas for no frame, its group's head sticks at the top, and
  // a focused row keeps the focus and the ring (review: the scroll check).
  await page.setViewportSize({ width: 1600, height: 520 });
  const listBody = slot.locator('.list-body');
  await expect.poll(() => listBody.evaluate((el) => el.scrollHeight > el.clientHeight + 28), poll).toBe(true);
  // A jump lands with its tick's rows and scrolls its selection's row into view, though the read before held no row for
  // the track (the final review's m-2). A seek to tick 1 empties the list; a seek back to the tick shown fills it, and
  // selects the list's last track, below the fold, as the seek lands, as a jump does. Each landing's rows show a frame or
  // two after it, as the map does, never at the list's next read (`LIST_HZ`), which for the second would come a second
  // after the first: counted in frames, as slowly as a runner draws them.
  const last = (await rows.last().getAttribute('data-sel'))!.split(/[:.]/);
  const framesToRows = await page.evaluate(
    async ([origin, seq]) => {
      const body = document.querySelector('[data-testid="list-slot"] .list-body')!;
      const s = window.__skeinStore.getState();
      const until = async (shown: boolean) => {
        let frames = 0;
        for (; (body.querySelector('.list-row') !== null) !== shown && frames < 120; frames++) await new Promise((r) => requestAnimationFrame(r));
        return frames;
      };
      await s.seek(1);
      const emptied = await until(false);
      await s.seek(3100);
      s.select({ kind: 'track', origin, seq });
      return [emptied, await until(true)];
    },
    [Number(last[1]), Number(last[2])],
  );
  expect(framesToRows.every((n) => n < 8), `frames from each landing to its rows: ${framesToRows}`).toBe(true);
  const selectedInView = () =>
    listBody.evaluate((el) => {
      const r = el.querySelector('[aria-selected="true"]')?.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      return r !== undefined && r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5;
    });
  await expect.poll(selectedInView, poll).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'none', poll);
  await page.mouse.move(800, 510);
  await rows.first().focus();
  const ringed = await kept();
  await framesSettled(page);
  const scrollFrom = await framesDrawn(page);
  await listBody.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect.poll(() => listBody.evaluate((el) => el.scrollTop), poll).toBeGreaterThan(0);
  const sticky = await listBody.evaluate((el) => {
    const top = el.getBoundingClientRect().top;
    return [...el.querySelectorAll('.list-group h3')].some((h) => Math.abs(h.getBoundingClientRect().top - top) < 0.5);
  });
  expect(sticky, "a group's head stands at the top of the scrolled list").toBe(true);
  expect(await framesWhileStill(page, frame), 'frames paused, the list scrolled').toBe(0);
  expect((await framesDrawn(page)) - scrollFrom, 'frames the scroll drew').toBe(0);
  expect(await kept()).toEqual(ringed);
  // A list that goes takes its ring with it (review N-1): collapsed from the rail with a row focused, and, at the laptop's
  // size, replaced by the card a row's click opens. Each removal draws the frame that clears the ring, then nothing.
  expect(await hoverNow()).not.toBeNull();
  await page.getByRole('button', { name: 'Tracks', exact: true }).click();
  await expect(slot).toHaveCount(0);
  await expect.poll(hoverNow, poll).toBeNull();
  await page.getByRole('button', { name: 'Tracks', exact: true }).click();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'none', poll);
  // The hover chevron (E9), back on the map: a row whose held track is in sight shows none; the held track nearest the
  // list's middle, dragged under the list in steps of at most 380 px, is ringed out of sight there, so its row's hover
  // puts the chevron on the inset's edge toward it: hidden from assistive technology, unfocusable, the pointer passing
  // through it, and nothing drawn for it. The pointer off the row hides it.
  await page.keyboard.press('m');
  await expect.poll(() => page.evaluate(() => window.__skeinView.mode === 'map' && !window.__skeinView.moving), poll).toBe(true);
  await framesSettled(page);
  const laptop = (await page.getByTestId('stage').boundingBox())!;
  const listBox = (await slot.boundingBox())!;
  const visible = await page.evaluate(() => window.__skeinStage);
  const underList = { x: listBox.x + listBox.width / 2 - laptop.x, y: listBox.y + listBox.height / 2 - laptop.y };
  const heldKeys = await slot.locator('[aria-labelledby="list-group-held"] .list-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-sel')!));
  const trackMarks = () =>
    page.evaluate((kind) => {
      const m = window.__skeinMarks;
      const at: Record<string, { x: number; y: number }> = {};
      for (let k = 0; k < m.count; k++) if (m.kind[k] === kind) at[`track:${m.a[k]}.${m.b[k]}`] = { x: m.x[k], y: m.y[k] };
      return at;
    }, MARK.track);
  const chevron = page.getByTestId('hover-chevron');
  const twoFrames = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const seen = await trackMarks();
  const inSightKey = heldKeys.find((key) => {
    const q = seen[key];
    return q && q.x > visible.left + FIT_INSET.left + 20 && q.x < visible.right - FIT_INSET.right - 20 && q.y > visible.top + FIT_INSET.top + 20 && q.y < visible.bottom - FIT_INSET.bottom - 20;
  });
  expect(inSightKey, 'a held track in sight on the map').toBeDefined();
  await slot.locator(`.list-row[data-sel="${inSightKey}"]`).hover(poll);
  await expect.poll(hoverNow, poll).toEqual(expect.objectContaining({ kind: 'track' }));
  // The chevron steps with the stage chrome, after the canvas frame the hover draws: two animation frames on, it has read
  // the hover and the marks.
  await twoFrames();
  await expect(chevron, 'no hover chevron for a track in sight').toBeHidden();
  let hidden = '';
  for (let k = 0; k < 6; k++) {
    const at = await trackMarks();
    hidden ||= heldKeys.filter((key) => at[key]).sort((a, b) => Math.hypot(at[a].x - underList.x, at[a].y - underList.y) - Math.hypot(at[b].x - underList.x, at[b].y - underList.y))[0];
    const q = at[hidden];
    if (q.x < visible.left - 40 && q.y > visible.top + 40 && q.y < visible.bottom - 40) break;
    await dragMap(page, Math.max(-380, Math.min(380, underList.x - q.x)), Math.max(-200, Math.min(200, underList.y - q.y)));
  }
  expect((await trackMarks())[hidden].x, 'the track stands under the list').toBeLessThan(visible.left - 40);
  // A drag can end over the list: the pointer leaves it, so nothing is hovered before the row is.
  await page.mouse.move(laptop.x + laptop.width / 2, 2);
  await expect.poll(hoverNow, poll).toBeNull();
  await expect(chevron).toBeHidden(poll);
  await framesSettled(page);
  const stillFrom = await framesDrawn(page);
  await slot.locator(`.list-row[data-sel="${hidden}"]`).hover(poll);
  await expect(chevron).toBeVisible(poll);
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toBeNull();
  const quiet = await chevron.evaluate((el) => {
    const r = el.getBoundingClientRect();
    (el as HTMLElement).focus();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { label: el.getAttribute('aria-hidden'), focused: document.activeElement === el, tabIndex: (el as HTMLElement).tabIndex, through: hit !== el && !el.contains(hit), pointer: getComputedStyle(el).pointerEvents, left: r.left, top: r.top, bottom: r.bottom };
  });
  expect(quiet).toMatchObject({ label: 'true', focused: false, tabIndex: -1, through: true, pointer: 'none' });
  // On the inset's left edge, pointing at the list, within the visible stage's height.
  expect(quiet.left - laptop.x).toBeCloseTo(visible.left + FIT_INSET.left, 0);
  expect(quiet.top - laptop.y).toBeGreaterThanOrEqual(visible.top + FIT_INSET.top - 0.5);
  expect(quiet.bottom - laptop.y).toBeLessThanOrEqual(visible.bottom - FIT_INSET.bottom + 0.5);
  expect(await framesWhileStill(page, frame), 'frames paused, the hover chevron shown').toBe(0);
  expect((await framesDrawn(page)) - stillFrom, 'the frames the hover drew, the chevron none of them').toBeLessThanOrEqual(2);
  await page.mouse.move(laptop.x + laptop.width / 2, 2);
  await expect.poll(hoverNow, poll).toBeNull();
  await expect(chevron).toBeHidden(poll);
  await rows.first().hover();
  await expect.poll(hoverNow, poll).not.toBeNull();
  await rows.first().click();
  await expect(page.getByTestId('panel')).toHaveAttribute('data-slot', 'slot', poll);
  await expect(slot).toHaveCount(0);
  await expect.poll(hoverNow, poll).toBeNull();
  expect(await framesWhileStill(page, frame), 'frames paused, the list gone and its ring cleared').toBe(0);
  console.log(JSON.stringify({ hoverKinds: { ghostPx: [ghostRinged, ghostBare], areaPx: [outlineAfter, outlineBefore], areaFrames: outlineFrames, chevron: quiet } }));
});

test("the focus never falls to the page when what holds it changes: content that leaves hands it to its container's heading; a control that becomes unavailable keeps it; a jump keeps it on the mark pressed (WCAG 2.4.3; R1; E12; Review Focus 2)", { tag: '@heavy' }, async ({ page }) => {
  // Tagged @heavy with the lists-and-instruments test, where Task 11's balance by CI's measured times keeps it
  // (`docs/perf/m1-5/d-measurements.md`, Step 5).
  // About 14.8 s here at its slowest of three (13.7, 14.8 and 13.8 s, one worker, CPU at about 40 %): the load, four seeks
  // and a jump in a paused scene, and two inputs held pending. Task 9's fix round adds View as made unavailable twice under
  // the focus: 20.2, 27.0 and 30.3 s in three runs on a loaded machine (58–99 % CPU, another worktree's suites running;
  // once 73.0 s at 100 % in an earlier run, inside this budget too), so 30.3 s × 5.5 × 1.6 = 267 s.
  test.setTimeout(onCi(ciTimeout(30_300)));
  const poll = { timeout: 20_000 };
  await page.setViewportSize({ width: 1600, height: 900 });
  // Cut Off seed 10 loses T013 at tick 3,297 (last measured 2,997): the alert path needs a loss. Seed 1 lost T006 at
  // 3,299 until a claim was read by position (v0.3.2), and now drops no track.
  await page.goto('/?scenario=/cut-off.json&seed=10&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  // Its refusals' notices held (`holdNotices`): each clears itself after 4 s, which a slow runner's steps from the press to
  // the read can outlast; the next refusal's words replace the one kept.
  await holdNotices(page);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const landing = () =>
    page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      if (a === null || a === document.body) return 'body';
      if (a.tagName === 'H2') return `h2:${(a.textContent ?? '').trim()}`;
      return a.dataset.testid ?? (a.dataset.panel ? `rail:${a.dataset.panel}` : (a.getAttribute('aria-label') ?? a.tagName));
    });
  const audit: Record<string, string> = {};

  // 1. Layers in Truth: the error lines' checkbox focused, then 1: the Truth group leaves; the Layers heading takes it.
  await page.keyboard.press('2');
  await page.keyboard.press('l');
  await page.getByRole('checkbox', { name: 'Show error line: vehicle to its track' }).focus(poll);
  await page.keyboard.press('1');
  await expect.poll(landing, poll).toBe('h2:Layers');
  audit.layersTruthGroup = await landing();

  // 1b. The lens switch's View as becoming unavailable under the focus (Task 9 review I-1): a drone selected and View as
  //     focused, Esc closes the card, so no drone is selected; again, then W starts a drawing, during which View as is off.
  //     Each time it is aria-disabled and keeps the focus, and Enter on it goes to the store, which says why and changes no
  //     lens.
  const viewAs = page.getByTestId('lens-view-as');
  const selectDrone = () =>
    page.evaluate(() => {
      const s = window.__skeinStore.getState();
      s.select({ kind: 'drone', id: s.curr!.fleet[0] });
    });
  await selectDrone();
  await expect(viewAs).not.toHaveAttribute('aria-disabled', 'true', poll);
  await viewAs.focus(poll);
  const twoFrames = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().selection), poll).toBeNull();
  await twoFrames();
  expect(await landing()).toBe('lens-view-as');
  await expect(viewAs).toHaveAttribute('aria-disabled', 'true');
  // Its words fade, never the button, so its focus ring stays whole (the zoom pair's spent look).
  expect(await viewAs.evaluate((el) => [getComputedStyle(el).opacity, getComputedStyle(el.querySelector('span')!).opacity])).toEqual(['1', '0.5']);
  audit.viewAsNoDrone = await landing();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('toast')).toHaveText('View as needs a selected drone: select one first', poll);
  expect(await page.evaluate(() => window.__skeinStore.getState().lens)).toBe('picture');
  await selectDrone();
  await expect(viewAs).not.toHaveAttribute('aria-disabled', 'true', poll);
  await viewAs.focus(poll);
  await page.keyboard.press('w');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().drawing), poll).toBe(true);
  await twoFrames();
  expect(await landing()).toBe('lens-view-as');
  await expect(viewAs).toHaveAttribute('aria-disabled', 'true');
  audit.viewAsDrawing = await landing();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('toast')).toHaveText('View as is off while drawing a watch area: place it or press Esc first', poll);
  expect(await page.evaluate(() => window.__skeinStore.getState().lens)).toBe('picture');
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().drawing), poll).toBe(false);
  await page.evaluate(() => window.__skeinStore.getState().select(null));

  // 4. Alerts: the loss's Acknowledge focused at 3,400, then a seek to 3,000, before the loss: the row leaves; the heading.
  //    Before paths 2 and 3, whose inputs branch the timeline: the loss is the run's as the scenario plays it, untouched.
  await page.evaluate(async () => void (await window.__skeinStore.getState().seek(3400)));
  await page.keyboard.press('n');
  await page.locator('[data-testid="alert-row"][data-level="alert"]').first().locator('[data-role="ack"]').focus(poll);
  await page.evaluate(async () => void (await window.__skeinStore.getState().seek(3000)));
  await expect.poll(landing, poll).toMatch(/^h2:Alerts/);
  audit.alertVoided = await landing();

  // 2. The priority button while its order pends (paused, the input waits for the next tick): aria-disabled, the focus kept.
  //    Pressed again, by Enter and by Space, it sends nothing more: its click returns at once while pending.
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    await s.seek(1200);
    const t = window.__skeinStore.getState().curr!.tracks;
    s.select({ kind: 'track', origin: t[0], seq: t[1] });
    (window as unknown as { __ordered: [number, number] }).__ordered = [t[0], t[1]];
  });
  await page.getByTestId('high-priority').focus(poll);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('high-priority')).toHaveAttribute('aria-disabled', 'true', poll);
  expect(await landing()).toBe('high-priority');
  audit.priorityPending = await landing();
  await page.keyboard.press('Enter');
  await page.keyboard.press(' ');
  expect(await page.evaluate(() => window.__skeinStore.getState().pending.length), 'one order pending, however often it is pressed').toBe(1);
  // Paused, its pending words say it applies on play (Task 12d B2).
  await expect(page.getByTestId('high-priority')).toHaveText('Pending · applies on play');
  expect(await landing()).toBe('high-priority');

  // 3. Orders: the pending order's Go to focused; back to 600, a track held there selected, and H (a page shortcut, so no
  //    focus moves): an input before the order's tick branches it away; the Orders heading takes the focus. The track is
  //    the first there that is not the pending order's: on seed 10 the picture's first track is the same at both ticks,
  //    and H on a track whose order pends sends nothing.
  await page.keyboard.press('o');
  await page.getByTestId('order-card').first().getByRole('button', { name: /^Go to/ }).focus(poll);
  const other = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    await s.seek(600);
    const t = window.__skeinStore.getState().curr!.tracks;
    const [o, q] = (window as unknown as { __ordered: [number, number] }).__ordered;
    for (let i = 0; i + 14 <= t.length; i += 14) {
      if (t[i] === o && t[i + 1] === q) continue;
      s.select({ kind: 'track', origin: t[i], seq: t[i + 1] });
      return true;
    }
    return false;
  });
  expect(other, 'premise: a track at T+01:00 other than the pending order’s').toBe(true);
  await page.keyboard.press('h');
  await expect.poll(landing, poll).toMatch(/^h2:Orders/);
  audit.orderBranched = await landing();

  // 5. The zoom pair at its limit (M1.5d Task 8) is pinned where it is already pressed to spent from the keyboard, the focus
  //    kept through one more press: "lists and instruments" (Zoom in), and the camera at its limits (each limit).

  // 6. A lane jump: the strip's first mark focused and pressed; the jump lands at its tick, and the focus stays on it (F34).
  const mark = page.locator('.strip-marks button[data-tick]').first();
  const tick = await mark.getAttribute('data-tick', poll);
  await mark.focus(poll);
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => String(window.__skeinStore.getState().landed)), poll).toBe(tick);
  expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.tick ?? null)).toBe(tick);
  audit.laneJump = await landing();

  console.log(JSON.stringify({ focusAudit: audit }));
  expect(Object.values(audit)).not.toContain('body');
});

/** The context ring's side, m: `ringSquare` of Valley of Fire's tile, the span the context-ring test reads all the way out. */
const RING_SIDE_M = 30_680;

/**
 * Press a zoom button until the view stands at its limit, each press a fly (F16) waited for to its end. The limits are read
 * here, not from what the buttons read (`view.maxMpp`; Task 8 review m-3): `MIN_MPP`, and north up the ring's side over
 * the canvas's longer side, in either camera. There the button is spent (`aria-disabled`, M1.5d Task 8), and short of it
 * never; a press that leaves the scale where it was short of the limit fails, as a limit the button would not name.
 */
async function zoomToLimit(page: Page, name: 'Zoom in' | 'Zoom out'): Promise<void> {
  const button = page.getByRole('button', { name });
  const atLimit = () =>
    page.evaluate(([inward, min, side]) => {
      const v = window.__skeinView;
      return inward ? v.mpp <= min * (1 + 1e-6) : v.mpp >= (side / Math.max(v.width, v.height)) * (1 - 1e-6);
    }, [name === 'Zoom in', MIN_MPP, RING_SIDE_M] as const);
  for (let press = 0; press < 12; press++) {
    // Two animation frames, so the chrome's step has read the scale the last fly left.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    if (await atLimit()) {
      await expect(button, `${name} spent at its limit`).toHaveAttribute('aria-disabled', 'true', { timeout: 20_000 });
      return;
    }
    await expect(button, `${name} not spent short of its limit`).not.toHaveAttribute('aria-disabled', 'true');
    const [was, done] = await page.evaluate(() => [window.__skeinView.mpp, window.__skeinFlight.doneAt]);
    await button.click();
    await expect
      .poll(() => page.evaluate((d) => window.__skeinFlight.doneAt !== d && window.__skeinFlight.goal === null && window.__skeinFlight.asked === null, done), {
        timeout: 20_000,
      })
      .toBe(true);
    const now = await page.evaluate(() => window.__skeinView.mpp);
    if (Math.abs(now / was - 1) < 1e-6 && !(await atLimit())) throw new Error(`${name} changed nothing at ${now} m per px, short of its limit`);
  }
  throw new Error(`${name} never reached its limit`);
}

test('the camera at its limits: paused, every zoom limit on the map and in 3D draws no frame; a drone above the 3D camera is flown to the inset centre; a new selection mid-fly restarts the fly where the camera stands (Task 3 review C-1, R-1, m-2)', async ({ page }) => {
  // No longer @heavy (M1.5d Task 11): it runs in shard 3 of the untagged tests, which balances the shards by time
  // (`docs/perf/m1-5/d-measurements.md`, Step 5).
  // About 58.1 s here at its slowest of three (57.4–58.1 s, one worker, CPU at about 80 %; 58.4 s once at 24 %): the load
  // and one seek, about twenty zoom presses, a fly in 3D and two on the map, and six still windows of about 2 s each.
  // M1.5d Task 8 zooms to each limit until its button is spent, with no press at the limit: 58.5, 60.4 and 59.6 s over
  // three runs on one worker at about 16 % CPU, so 60.4 s × 5.5 × 1.6 = 532 s.
  test.setTimeout(onCi(ciTimeout(60_400)));
  const poll = { timeout: 20_000 };
  await atFiveTen(page);
  const frame = await frameMs(page);
  const stage = (await page.getByTestId('stage').boundingBox())!;
  // C-1: at each limit the controls' clamp must ask no frame of its own: paused, the canvas draws nothing (render on
  // demand). The 3D closest zoom once redrew every frame. There the button is spent (M1.5d Task 8), so a press flies nothing.
  await zoomToLimit(page, 'Zoom in');
  expect(await framesWhileStill(page, frame), "frames paused at the map's closest zoom").toBe(0);
  await zoomToLimit(page, 'Zoom out');
  expect(await framesWhileStill(page, frame), "frames paused at the map's farthest zoom").toBe(0);
  await page.keyboard.press('p');
  await expect.poll(() => page.evaluate(() => window.__skeinView.mode === '3d' && !window.__skeinView.moving), poll).toBe(true);
  await zoomToLimit(page, 'Zoom out');
  expect(await framesWhileStill(page, frame), "frames paused at 3D's farthest zoom").toBe(0);
  await zoomToLimit(page, 'Zoom in');
  expect(await framesWhileStill(page, frame), "frames paused at 3D's closest zoom").toBe(0);
  // R-1: there the camera stands lower over the focus than the highest drones fly over their ground. F to the highest
  // stands it at the inset centre all the same, in view (the focus rises within its reach), and then nothing is drawn.
  const over = distanceForMpp(MIN_MPP, stage.height) * Math.cos(TILT_3D);
  const high = await page.evaluate(() => {
    const m = window.__skeinMarks;
    let best = { id: -1, agl: -1 };
    for (let i = 0; i < m.count; i++) if (m.kind[i] === 1 && m.value[i] > best.agl) best = { id: m.a[i], agl: m.value[i] };
    window.__skeinStore.getState().select({ kind: 'drone', id: best.id });
    return best;
  });
  expect(high.agl, 'a drone higher over its ground than the camera stands over the focus').toBeGreaterThan(over);
  await page.keyboard.press('f');
  const offCentre = async (id: number) => {
    const [p, c] = [await droneAt(page, id), await insetCentreOf(page)];
    return Math.hypot(p.x - c.x, p.y - c.y);
  };
  await expect.poll(() => offCentre(high.id), poll).toBeLessThan(4);
  expect(await framesWhileStill(page, frame), 'frames paused, once the fly to the highest drone has flown').toBe(0);
  // m-2: on the map a step in from the fit (where the context ring leaves the camera room to centre either edge), F to
  // the westernmost drone, then the easternmost selected three frames in. The restart begins where the camera stands, in
  // the frame after the selection: that frame moves the camera no farther than the one before it did (it once jumped
  // kilometres toward the new goal). The page's clock runs slower where frames are slow, so the first fly spans at least
  // eight of them.
  await page.keyboard.press('m');
  await page.keyboard.press('Escape');
  await page.keyboard.press('f');
  await expect.poll(() => page.evaluate(() => window.__skeinView.mode === 'map' && !window.__skeinView.moving && window.__skeinFlight.goal === null), poll).toBe(true);
  const fitted = await page.evaluate(() => window.__skeinView.mpp);
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(() => page.evaluate(() => window.__skeinView.mpp), poll).toBeCloseTo(fitted / 2, 3);
  await framesSettled(page);
  const [west, east] = await page.evaluate(() => {
    const m = window.__skeinMarks;
    let [w, e] = [{ id: -1, x: Infinity }, { id: -1, x: -Infinity }];
    for (let i = 0; i < m.count; i++) {
      if (m.kind[i] !== 1 || !m.visible[i]) continue;
      if (m.x[i] < w.x) w = { id: m.a[i], x: m.x[i] };
      if (m.x[i] > e.x) e = { id: m.a[i], x: m.x[i] };
    }
    return [w.id, e.id];
  });
  const slow = Math.max(1, Math.ceil((8 * frame) / FLY_MS));
  const run = await page.evaluate(
    async ([w, e, factor]) => {
      const real = performance.now.bind(performance);
      const t0 = real();
      performance.now = () => t0 + (real() - t0) / factor;
      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const f = window.__skeinView.footprint;
      const seen: { frame: number; e: number; n: number }[] = [];
      const record = () => {
        const n = window.__skeinRender.frames;
        if (seen.length > 0 && seen[seen.length - 1].frame === n) return;
        seen.push({ frame: n, e: (f[0] + f[2] + f[4] + f[6]) / 4, n: (f[1] + f[3] + f[5] + f[7]) / 4 });
      };
      let raf = 0;
      const loop = () => {
        record();
        raf = requestAnimationFrame(loop);
      };
      try {
        loop();
        window.__skeinStore.getState().select({ kind: 'drone', id: w });
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }));
        while (window.__skeinFlight.goal === null) await sleep(1);
        const began = window.__skeinRender.frames;
        while (window.__skeinRender.frames < began + 3 && window.__skeinFlight.goal !== null) await sleep(1);
        const running = window.__skeinFlight.goal !== null;
        record();
        const at = seen.length - 1;
        window.__skeinStore.getState().select({ kind: 'drone', id: e });
        while (window.__skeinFlight.goal !== null || window.__skeinFlight.asked !== null) await sleep(1);
        await sleep(50);
        record();
        const steps = seen.slice(1).map((s, i) => Math.hypot(s.e - seen[i].e, s.n - seen[i].n));
        return { running, before: steps[at - 1], after: steps[at], steps };
      } finally {
        cancelAnimationFrame(raf);
        performance.now = real;
      }
    },
    [west, east, slow] as const,
  );
  expect(run.running, 'the second selection came while the first fly ran').toBe(true);
  expect(run.after, `the frame after the selection moves the camera no farther than the one before (steps, m: ${run.steps.map((s) => s.toFixed(0)).join(' ')})`).toBeLessThanOrEqual(run.before + 1);
  await expect.poll(() => offCentre(east), poll).toBeLessThan(2);
  expect(await framesWhileStill(page, frame), 'frames paused, once the restarted fly has flown').toBe(0);
});

test("the Layers legend's out-of-contact group row says where its outline is drawn, by the outline's own gate: ringed on the top-down map; not drawn tilted, in 3D or in Truth with Comms on, and what marks the group then; each caption whole in its row at the laptop's 1280 px (Task 16; the Step 6 design review's answer (a))", async ({ page }) => {
  // About 20 s here (19.9 and 20.4 s, one worker): the load, the Layers panel, two right-drags of the map, 3D and back, Truth
  // and the Comms layer on and off, the caption read in each of eight states. With no budget of its own it ran out of the
  // 60 s default on PR #12's first CI run at its third state, every value read till then right. By the loaded rule this
  // file keeps (the slowest of three runs on one worker beside a second browser running the smoke suite, the QoS watcher
  // on; the cards test's comment): 24.3, 25.4 and 25.2 s, the slowest, 25.413 s, taken as 25.5 s: 25.5 s × 5.5 × 1.6 =
  // 224.4 s (`ciTimeout`), doubled on CI (`onCi`).
  test.setTimeout(onCi(ciTimeout(25_500)));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.keyboard.press('l');
  const row = page.getByTestId('layers-panel').locator('[data-row="groupOut"]');
  await expect(row).toBeVisible(FRAME_WAIT);
  // The design review's words, each state's (`GROUP_OUT_CAPTIONS`).
  const words = {
    drawn: "Silent drones the station's model links, ringed and labeled N OUT; top-down map only",
    tilted: 'Not drawn in 3D or on a tilted map: the badges and N OUT mark the group',
    comms: 'Not drawn while Comms is on: the badges and N OUT mark the group',
  };
  /** How the row's caption sits: whole (nothing cut, nothing to scroll), inside its row, the row inside the panel; its lines and width, px. */
  const reading = () =>
    row.evaluate((el) => {
      const caption = el.querySelector<HTMLElement>('.layer-caption')!;
      const body = el.closest<HTMLElement>('.list-body')!;
      const [r, c, b] = [el.getBoundingClientRect(), caption.getBoundingClientRect(), body.getBoundingClientRect()];
      return {
        whole: caption.scrollWidth <= caption.clientWidth && caption.scrollHeight <= caption.clientHeight && el.scrollWidth <= el.clientWidth,
        inRow: c.left >= r.left && c.right <= r.right && c.top >= r.top && c.bottom <= r.bottom,
        inPanel: r.left >= b.left && r.right <= b.right,
        lines: Math.round(c.height / parseFloat(getComputedStyle(caption).lineHeight)),
        widthPx: Math.round(c.width),
      };
    });
  const readings: Record<string, unknown> = {};
  const shows = async (state: string, caption: string) => {
    await expect(row.locator('.layer-caption'), state).toHaveText(caption, FRAME_WAIT);
    const r = await reading();
    readings[state] = r;
    expect([r.whole, r.inRow, r.inPanel], `${state}: ${JSON.stringify(r)}`).toEqual([true, true, true]);
  };
  await shows('top-down map', words.drawn);
  // A right-drag of a few px up the stage tilts the map (the contested test's tilt): the outline's gate shuts, and the row says
  // so; dragged back down past straight down, the map rests untilted and the row says the outline is drawn again.
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const [sx, sy] = [stage.x + stage.width / 2, stage.y + stage.height / 2];
  const tiltBy = async (dy: number) => {
    await page.mouse.move(sx, sy);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(sx, sy + dy, { steps: 4 });
    await page.mouse.up({ button: 'right' });
  };
  await tiltBy(-4);
  await shows('tilted map', words.tilted);
  expect(await page.evaluate(() => window.__skeinView.polar), 'the map tilted by the drag').toBeGreaterThan(0.01);
  await tiltBy(40);
  await shows('untilted map', words.drawn);
  await page.mouse.move(0, 0);
  // 3D and back to the map.
  await page.keyboard.press('p');
  await page.waitForFunction(() => window.__skeinView.mode === '3d' && !window.__skeinView.moving);
  await shows('3D', words.tilted);
  await page.keyboard.press('m');
  await page.waitForFunction(() => window.__skeinView.mode === 'map' && !window.__skeinView.moving);
  await shows('map again', words.drawn);
  // Truth with Comms on, then off.
  await page.keyboard.press('2');
  await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'truth', FRAME_WAIT);
  await shows('Truth, Comms off', words.drawn);
  await page.keyboard.press('c');
  await shows('Truth, Comms on', words.comms);
  await page.keyboard.press('c');
  await shows('Truth, Comms off again', words.drawn);
  console.log(`the group row at 1280 px: ${JSON.stringify(readings)}`);
});

test("?at= opens its scene paused at that second: OD26's contested scene, Cut Off at T+06:00, still reads T+06:00 seconds later, the play control offering Play and the rate chip saying Paused; Space then plays it on (U14 as the owner changed it)", async ({ page }) => {
  // About 14 s here (14.2, 13.7 and 14.2 s in three runs, one worker, the last in the full suite): the load, the seek to
  // T+06:00 the URL sends with no look-ahead, three seconds still and a moment of play. 14.2 s × 5.5 × 1.6 = 125 s
  // (`ciTimeout`), doubled on CI.
  test.setTimeout(onCi(ciTimeout(14_200)));
  await page.setViewportSize({ width: 1600, height: 900 });
  // The scene's own URL (OD26, `five-seconds-cut-off.md`), with no look-ahead, as these tests open the app.
  await page.goto('/?scenario=/cut-off.json&seed=1&at=360&lookahead=0');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().landed), { timeout: 120_000 }).toBe(3600);
  const clock = page.getByTestId('clock');
  const control = page.locator('.timeline > button').first();
  const rateChip = page.getByTestId('rate-chip');
  await expect(clock).toHaveText('T+06:00');
  await expect(control).toHaveAccessibleName('Play');
  await expect(rateChip).toHaveAttribute('title', 'Paused');
  // Three seconds on, nothing has played: at the app's 4× an opened scene would read T+06:12 by now.
  await page.waitForTimeout(3000);
  await expect(clock).toHaveText('T+06:00');
  await expect(control).toHaveAccessibleName('Play');
  expect(await page.evaluate(() => [window.__skeinStore.getState().playing, window.__skeinStore.getState().curr!.tick])).toEqual([false, 3600]);
  // Space, the focus on the page, plays it on from there.
  expect(await page.evaluate(() => document.activeElement === document.body), 'premise: the focus is on the page').toBe(true);
  await page.keyboard.press(' ');
  await expect(control).toHaveAccessibleName('Pause');
  await expect(rateChip).toHaveAttribute('title', 'Playing');
  await expect(clock).not.toHaveText('T+06:00', FRAME_WAIT);
  expect(await page.evaluate(() => window.__skeinStore.getState().curr!.tick)).toBeGreaterThan(3600);
});

test("after a seek the selected track's card names the selected track: Cut Off seed 4 in Truth, T008 selected at the head (T+09:00) still reads T008 back at T+05:35, before it existed, not in the operator picture at the time shown, where no track holds the identity (D8·#2) T008 takes at the heal, 4,200; T008 as D10·#2 at T+06:50, where F flies to it, its label is the selected one and the off-screen chevron points at it; T008 again at the head; at T+03:20, where D8·#2 is T007, Esc hands the focus to the Tracks rail button, never to T007's row (F38; Task 17's ruling: a track selection is its station number)", async ({ page }) => {
  // The scene, found again by its premise since a claim is read by position (v0.3.2): a station number that takes, by a
  // rename, an identity another number held before it. It stood on Cut Off seed 1, where T006 was lost at the cut (3,299)
  // and T014 took its identity, D1·#13, at the heal; seed 1 now drops no track, and of seeds 1 to 20 only seed 10 loses
  // one, whose identity no track takes again (`node tools/tour/identity-takes.mjs` states the premise and makes the
  // scan again). On seed 4, the first seed with such a take, the same thing happens with a merge where the loss was: T007 is
  // D8·#2 from 1,683 until it merges into T006 at 3,349, in the cut; T008 is confirmed as D10·#2 at 3,361, takes D8·#2 at
  // the heal, 4,200, and merges into T006 at 5,443. So no lost square stands on the map while T008 is not yet in the
  // picture, as T006's did: the map check below reads only that no track is T008 or D8·#2 then.
  // About 31 s here on seed 1 (31.4 s, one worker, beside the focus tests): Cut Off's load and its seek to the head with
  // no look-ahead, four seeks of the run already simulated, F's fly, a zoom and a move off the track, and Esc. On seed 4,
  // the head at T+09:00: 33.6, 33.9 and 33.0 s over three runs on one worker, so 33.9 s × 5.5 × 1.6 = 299 s (`ciTimeout`),
  // doubled on CI.
  test.setTimeout(onCi(ciTimeout(33_900)));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?scenario=/cut-off.json&seed=4&lens=truth&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await seekTo(page, 5400);
  // T008 selected from its row in the Tracks list, as an operator selects it.
  await page.getByTestId('list-slot').locator('button.list-row', { has: page.locator('.name', { hasText: /^T008$/ }) }).click();
  const panel = page.getByTestId('panel');
  const title = panel.locator('.card-head h2');
  const summary = panel.getByTestId('summary');
  const origin = panel.locator('[data-fact="Origin"] dd');
  const absent = 'Not in the operator picture at the time shown.';
  await expect(title).toHaveText('T008', FRAME_WAIT);
  await expect(summary).not.toHaveText(absent);
  // Premise: at the head T008 holds D8·#2, the identity T007 held until its merge at 3,349.
  await expect(origin).toHaveText('origin D8 · #2');
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toEqual({ kind: 'track', origin: 8, seq: 2, number: 8 });
  // T+05:35, between T007's merge and T008's confirmation: the card names T008 and says it is not in the picture, and no
  // track the picture holds is D8·#2 or numbered 8.
  await seekTo(page, 3355);
  await expect(title).toHaveText('T008', FRAME_WAIT);
  await expect(summary).toHaveText(absent);
  const map = () =>
    page.evaluate(
      ({ track }) => {
        const m = window.__skeinMarks;
        const kinds = Array.from({ length: m.count }, (_, i) => i);
        return {
          tracks: kinds.filter((i) => m.kind[i] === track).length > 0,
          t008: kinds.some((i) => m.kind[i] === track && m.num[i] === 8),
          d8n2: kinds.some((i) => m.kind[i] === track && m.a[i] === 8 && m.b[i] === 2),
        };
      },
      { track: MARK.track },
    );
  expect(await map()).toEqual({ tracks: true, t008: false, d8n2: false });
  const selectedLabel = page.locator('.label.selected:not([hidden])');
  await expect(selectedLabel).toHaveCount(0);
  // T+06:50, inside [3361, 4200): T008 is in the picture as D10·#2, and its card shows it. (On seed 1 it was T014 as
  // D25·#1 inside [3916, 4204), re-pinned once by M2c Task 12: docs/perf/m2c/repins.md.)
  await seekTo(page, 4100);
  await expect(title).toHaveText('T008', FRAME_WAIT);
  await expect(origin).toHaveText('origin D10 · #2', FRAME_WAIT);
  // Every reader of the selection reads T008's track here, D10·#2, never identity D8·#2, which no track holds at T+06:50:
  // F flies to D10·#2's mark, the selected label is T008's, on D10·#2's key, and with the view moved a stage's width off it
  // the off-screen chevron points at it. (The custodian query, the HUD's next unheld and H are pinned by unit tests on the same
  // timeline.)
  const offCentre = () =>
    page.evaluate(
      ({ track, inset }) => {
        const [m, v] = [window.__skeinMarks, window.__skeinStage];
        const [x, y] = [(v.left + inset.left + v.right - inset.right) / 2, (v.top + inset.top + v.bottom - inset.bottom) / 2];
        for (let i = 0; i < m.count; i++) if (m.kind[i] === track && m.a[i] === 10 && m.b[i] === 2) return Math.hypot(m.x[i] - x, m.y[i] - y);
        return Infinity;
      },
      { track: MARK.track, inset: FIT_INSET },
    );
  await page.keyboard.press('f');
  await expect.poll(offCentre, FRAME_WAIT).toBeLessThan(2);
  await expect(selectedLabel).toHaveAttribute('data-key', String(KEY.track + 10 * TRACK_ORIGIN + 2), FRAME_WAIT);
  await expect(selectedLabel.locator('.l1')).toHaveText('T008');
  const chevron = page.getByTestId('offscreen-chevron');
  await expect(chevron).toBeHidden();
  // Zoomed in fourfold about it (the zoom buttons' fly, asked as they ask it), then moved a visible stage's width off it.
  const flown = () => page.waitForFunction(() => window.__skeinFlight.asked === null && window.__skeinFlight.goal === null, undefined, FRAME_WAIT);
  await page.evaluate(() => {
    window.__skeinFlight.asked = { kind: 'zoom', factor: 4 };
    window.__skeinRender.request();
  });
  await flown();
  await page.evaluate(() => {
    const t = window.__skeinStore.getState().curr!.tracks;
    let [e, n] = [Number.NaN, Number.NaN];
    for (let o = 0; o + 14 <= t.length; o += 14) if (t[o] === 10 && t[o + 1] === 2) [e, n] = [t[o + 2], t[o + 3]];
    // A point fly keeps the scale: a visible stage's width east or west of the track, toward the tile's middle.
    const [v, w] = [window.__skeinView, window.__skeinStage];
    const d = (w.right - w.left) * v.mpp;
    window.__skeinFlight.asked = { kind: 'point', e: e < 5115 ? e + d : e - d, n };
    window.__skeinRender.request();
  });
  await flown();
  await expect(chevron, `D10·#2 off the visible stage: ${await offCentre()} px from the inset centre at ${await page.evaluate(() => window.__skeinView.mpp)} m/px`).toBeVisible(FRAME_WAIT);
  // The head again: T008, as D8·#2.
  await seekTo(page, 5400);
  await expect(title).toHaveText('T008', FRAME_WAIT);
  await expect(origin).toHaveText('origin D8 · #2', FRAME_WAIT);
  // T+03:20: D8·#2 is T007, whose row the Tracks list holds. The card reads T008, not in the picture; Esc closes it and
  // hands the focus to the Tracks rail button, never to T007's row, which holds the identity T008 was selected under.
  await seekTo(page, 2000);
  await expect(title).toHaveText('T008', FRAME_WAIT);
  await expect(summary).toHaveText(absent);
  await expect(page.locator('.list-row[data-key="track:7"]')).toBeVisible(FRAME_WAIT);
  const focusNow = () =>
    page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      if (a === null || a === document.body) return 'the page';
      return a.dataset.panel ? `rail:${a.dataset.panel}` : a.dataset.key ? `row:${a.dataset.key}` : `${a.tagName}:${a.getAttribute('aria-label') ?? (a.textContent ?? '').slice(0, 24)}`;
    });
  // The focus on the page, as after a press on the map (a row the list moved it to would keep it: a focus the operator put
  // elsewhere stays), so the card's close hands it back: to its opener, none for a list row, else its row, else the rail.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Escape');
  await expect(panel).toHaveAttribute('data-selected', 'none', FRAME_WAIT);
  await expect.poll(focusNow, FRAME_WAIT).toBe('rail:tracks');
});

test("Space plays and pauses after a pointer click on a button: the Layers rail button clicked, Space plays and pauses the run, the panel staying open, the button pressed again by nothing, also where the keyboard had brought the focus to it first; a button the keyboard reaches still takes Space as its press, and a text field keeps it for typing (WAI-ARIA APG; the keys list's Space)", async ({ page }) => {
  // About 1 s here (0.93, 0.89 and 0.64 s in three runs, one worker): the small test world's load, paused, and a dozen presses;
  // the 60 s floor (`ciTimeout`), doubled on CI.
  test.setTimeout(onCi(ciTimeout(930)));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const rateChip = page.getByTestId('rate-chip');
  const layers = page.locator('.tool-rail button[data-panel="layers"]');
  const state = () => page.evaluate(() => ({ playing: window.__skeinStore.getState().playing, panel: window.__skeinStore.getState().listPanel }));
  // A pointer click opens Layers and leaves the focus on its button; Space plays, then pauses, the panel open throughout.
  await layers.click();
  await expect.poll(state).toEqual({ playing: false, panel: 'layers' });
  await expect(layers).toBeFocused();
  await page.keyboard.press(' ');
  await expect.poll(state).toEqual({ playing: true, panel: 'layers' });
  await expect(rateChip).toHaveAttribute('title', 'Playing');
  await page.keyboard.press(' ');
  await expect.poll(state).toEqual({ playing: false, panel: 'layers' });
  await expect(rateChip).toHaveAttribute('title', 'Paused');
  await expect(layers).toBeFocused();
  // The keyboard brings the focus to the Tracks button (↑ along the rail, from Layers): Space presses it, as WAI-ARIA has a
  // button pressed, and plays nothing.
  const tracks = page.locator('.tool-rail button[data-panel="tracks"]');
  await page.keyboard.press('Home');
  await expect(tracks).toBeFocused();
  await page.keyboard.press(' ');
  await expect.poll(state).toEqual({ playing: false, panel: 'tracks' });
  // Enter presses it too: the slot collapses.
  await page.keyboard.press('Enter');
  await expect.poll(state).toEqual({ playing: false, panel: null });
  // A pointer click on that same button, which already holds the focus the keyboard gave it: the latest press was the
  // pointer's, so Space plays again and the panel the click opened stays open.
  await tracks.click();
  await expect.poll(state).toEqual({ playing: false, panel: 'tracks' });
  await page.keyboard.press(' ');
  await expect.poll(state).toEqual({ playing: true, panel: 'tracks' });
  await page.keyboard.press(' ');
  await expect.poll(state).toEqual({ playing: false, panel: 'tracks' });
  // Tab to the next control (the rail's Drones button): Space presses it.
  await page.keyboard.press('Tab');
  await expect(page.locator('.tool-rail button[data-panel="drones"]')).toBeFocused();
  await page.keyboard.press(' ');
  await expect.poll(state).toEqual({ playing: false, panel: 'drones' });
  // A text field keeps Space for typing, the pointer's click on it notwithstanding.
  const search = page.getByTestId('list-search');
  await search.click();
  await page.keyboard.type('D1 ');
  await expect(search).toHaveValue('D1 ');
  expect(await state()).toEqual({ playing: false, panel: 'drones' });
});

test("the watch-area drawing hint covers no chrome: centred in the furniture's second row, clear of the lens bar, Map · 3D, the status strip and the event strip, its words whole in the visible stage, at 1280, 1600 and 1920 px, in Picture, in Truth and in Truth with the Comms words, the longest lens bar (spec §9's no-overlap rule)", async ({ page }) => {
  // About 12 s here (12.0 s alone and 12.1 s in the full suite, one worker): Cut Off's load, paused at its start, and nine
  // drawings begun and cancelled at three widths. 12.1 s × 5.5 × 1.6 = 107 s (`ciTimeout`), doubled on CI.
  test.setTimeout(onCi(ciTimeout(12_100)));
  await page.setViewportSize({ width: 1280, height: 800 });
  // Cut Off: Truth's lens bar at its longest, its untracked count's box sized for 12 vehicles and its Comms words for 51 nodes.
  await page.goto('/?scenario=/cut-off.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const hint = page.locator('.draw-banner');
  type Box = { left: number; top: number; right: number; bottom: number };
  const boxes = () =>
    page.evaluate(() => {
      const box = (selector: string) => {
        const r = document.querySelector(selector)!.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      };
      return {
        hint: box('.draw-banner'),
        chrome: { lensBar: box('[data-testid="lens-bar"]'), mapOr3d: box('.mode-switch'), statusStrip: box('.status-strip'), eventStrip: box('[data-testid="timeline"]') },
        stage: box('[data-testid="visible-stage"]'),
      };
    });
  const meets = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const inside = (a: Box, b: Box) => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
  const lensTag = page.getByTestId('lens-tag');
  const readings: Record<string, { hint: Box; lensBarRight: number }> = {};
  for (const [width, height] of [
    [1280, 800],
    [1600, 900],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    for (const lens of ['picture', 'truth', 'truth with Comms'] as const) {
      await page.evaluate((l) => {
        const s = window.__skeinStore.getState();
        s.setLens(l === 'picture' ? 'picture' : 'truth');
        if (s.layers.comms !== (l === 'truth with Comms')) s.toggleLayer('comms');
      }, lens);
      await expect(lensTag).toHaveAttribute('data-lens', lens === 'picture' ? 'picture' : 'truth');
      await expect(page.getByTestId('comms-count')).toHaveCount(lens === 'truth with Comms' ? 1 : 0);
      await page.keyboard.press('w');
      await expect(hint).toHaveText(/^Drawing a watch area · click to add points/);
      const b = await boxes();
      const met = Object.entries(b.chrome)
        .filter(([, box]) => meets(b.hint, box))
        .map(([name]) => name);
      expect(met, `${width} px, ${lens}: ${JSON.stringify(b)}`).toEqual([]);
      expect(inside(b.hint, b.stage), `${width} px, ${lens}: the hint whole in the visible stage`).toBe(true);
      readings[`${width} ${lens}`] = { hint: b.hint, lensBarRight: b.chrome.lensBar.right };
      await page.keyboard.press('Escape');
      await expect(hint).toHaveCount(0);
    }
  }
  console.log(`the drawing hint: ${JSON.stringify(readings)}`);
});
