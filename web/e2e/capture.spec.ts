import { type Page, expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MARK } from '../src/scene/marks';
import { LINK, LINK_STRIDE, TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE } from '../src/transport/frame';
import { trackPriorityInput } from '../src/transport/inputs';
import type { OperatorInput } from '../src/transport/types';
import { holdNotices } from './notices';
import { clipOf, magnify, union } from './png';

/*
 * Screenshots of the operator view for the controller and reviewers, one set per task (opt-in):
 *   CAPTURE=1 npx playwright test --grep @capture
 * Written to web/captures/m1c/<name>.png, which git ignores; Playwright clears test-results on
 * every run. Valley Watch, seed 1, paused on a fixed tick.
 */

/** web/captures/m1c/, resolved from this file so captures land there whatever the working directory. */
const OUT = fileURLToPath(new URL('../captures/m1c/', import.meta.url));

/**
 * The frame and mark layouts (`transport/frame.ts`, `scene/marks.ts`), handed into the page, whose
 * code cannot import them: no offset is written here as a number.
 */
const K = { TRACK, TRACK_STRIDE, LINK, LINK_STRIDE, VEHICLE, VEHICLE_STRIDE, MARK };

interface CaptureStore {
  getState(): {
    session: object | null;
    curr: { tick: number; links: Float32Array; tracks: Float32Array } | null;
    transport: { send(input: { SetTrackPriority: { track: { origin: number; seq: number }; high: boolean } }): Promise<number> } | null;
    pause(): void;
    seek(tick: number): Promise<void>;
    select(selection: { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number } | null): void;
  };
}

/** Where each symbol is drawn (`scene/marks.ts`); a track (`MARK.track`) is identified by (a, b) = (origin, seq). */
interface CaptureMarks {
  count: number;
  kind: Uint8Array;
  a: Float64Array;
  b: Float64Array;
  x: Float32Array;
  y: Float32Array;
}

/** Open Valley Watch (seed 1) at `width × height`, paused on `tick`, with the scene rendered. */
export async function openAt(page: Page, tick: number, width = 1600, height = 900): Promise<void> {
  await page.setViewportSize({ width, height });
  // No look-ahead: these scenes do not need it, and it would take a core.
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState().session !== null);
  await page.evaluate(async (t) => {
    const s = (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState();
    s.pause();
    await s.seek(t);
  }, tick);
  // Let a few display frames render after the seek.
  await page.waitForTimeout(800);
}

test('@capture the operator view', async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(OUT, { recursive: true });
  await openAt(page, 3100);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100.png') });
  // Select the first custodian: its ring, its footprint, the panel's "Why?", and the rest dimmed.
  await page.evaluate((k) => {
    const s = (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState();
    const drone = s.curr?.links[k.LINK.drone];
    if (drone !== undefined) s.select({ kind: 'drone', id: drone });
  }, K);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-selected.png') });
  // Select the track that custodian holds: the panel turns to the track.
  await page.evaluate((k) => {
    const s = (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState();
    const l = s.curr?.links;
    if (l && l.length >= k.LINK_STRIDE) s.select({ kind: 'track', origin: l[k.LINK.origin], seq: l[k.LINK.seq] });
  }, K);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-track.png') });
  await page.evaluate(() => (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState().select(null));

  // The Truth lens: the evaluator's ghosts and error lines under the operator picture.
  await page.keyboard.press('2');
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-truth.png') });
  // The Truth lens in 3D perspective: the ghosts and their error lines on the terrain, for an audit
  // by eye of the ghost in 3D (rule 2; readability audit D5). Back to the map at the same scale.
  await page.keyboard.press('p');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-truth-3d.png') });
  await page.keyboard.press('m');
  await page.waitForTimeout(1000);
  // View as the first custodian, selected (its held tracks at full strength), then with nothing selected.
  const viewed = await page.evaluate((k) => {
    const s = (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState();
    const drone = s.curr?.links[k.LINK.drone];
    if (drone !== undefined) s.select({ kind: 'drone', id: drone });
    return drone;
  }, K);
  await page.keyboard.press('3');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-view.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-view-clear.png') });
  // The lens tag, magnified 2×.
  const tag = await page.getByTestId('lens-tag').boundingBox();
  if (tag) {
    const clip = { x: tag.x - 12, y: tag.y - 12, width: tag.width + 24, height: tag.height + 24 };
    writeFileSync(join(OUT, 'valley-watch-3100-lens-tag-2x.png'), await magnify(page, await page.screenshot({ clip }), 2));
  }
  console.log(`View as D${viewed}: tag "${await page.getByTestId('lens-tag').textContent()}"`);
  // Still View as, the drone selected again, after a seek back to 1,000: its knowledge at 1,000 only.
  await page.evaluate(async (id) => {
    const s = (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState();
    if (id !== undefined) s.select({ kind: 'drone', id });
    await s.seek(1000);
  }, viewed);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(OUT, 'valley-watch-1000-view-after-seek.png') });
  await page.evaluate(async () => {
    const s = (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState();
    s.select(null);
    await s.seek(3100);
  });
  await page.keyboard.press('1');
  await page.waitForTimeout(800);
  // 3D perspective, one keypress away (spec §9 rule 3).
  await page.keyboard.press('p');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-3d.png') });
  // And back: the return lands on the map at the scale it left.
  await page.keyboard.press('m');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-map-again.png') });

  // Zoomed in to about 1 m per px over the tile's highest ground, then 3D and back: the switch
  // pivots on the ground there, not on the tile centre's level.
  await zoomOverHighGround(page);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-high-ground-map.png') });
  await page.keyboard.press('p');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-high-ground-3d.png') });
  await page.keyboard.press('m');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-high-ground-map-again.png') });
});

interface HudStore {
  getState(): {
    curr: { tick: number; links: Float32Array; tracks: Float32Array } | null;
    session: { durationTicks: number } | null;
    events: { tick: number; kind: Record<string, { from?: number | null }> }[];
    transport: { send(input: OperatorInput): Promise<number> } | null;
    pause(): void;
    play(): void;
    setRate(ticksPerSecond: number): void;
    seek(tick: number): Promise<void>;
  };
  subscribe(listener: (s: ReturnType<HudStore['getState']>) => void): () => void;
}

test('@capture the HUD, the timeline and its marks, the keys, a notice and the loading screen', async ({ page }) => {
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  // The loading screen, the first thing a visitor sees: the terrain heights are held back until it
  // is taken, so it stays up however long the steps to the screenshot take (a fixed 3 s, on a slow
  // machine, could let it go first).
  await page.setViewportSize({ width: 1600, height: 900 });
  let letGo = () => {};
  const taken = new Promise<void>((resolve) => (letGo = resolve));
  const hold = async (route: import('@playwright/test').Route) => {
    await taken;
    // The page may have moved on by then (the next navigation cancels the request).
    await route.continue().catch(() => undefined);
  };
  await page.context().route('**/height.u16', hold);
  await page.goto('/?seed=1&lookahead=0');
  await page.getByTestId('loading').waitFor();
  await page.waitForTimeout(1000);
  console.log(`loading: "${await page.getByTestId('loading').innerText()}"`);
  await page.screenshot({ path: join(OUT, 'loading.png') });
  letGo();
  await page.context().unroute('**/height.u16', hold);

  await openAt(page, 3100);
  await page.waitForTimeout(600);
  // The status strip, below the top banner, and the timeline band, above the bottom one: each its own box.
  const hud = await clipOf(page, '.status-strip');
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-hud.png'), clip: hud });
  console.log(`3100: "${await page.getByTestId('custody').innerText()}", "${await page.getByTestId('fleet').innerText()}"`);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-timeline.png'), clip: await clipOf(page, '.timeline') });
  // Hover the last handoff before 3,100: its tooltip.
  const strip = (await page.getByTestId('event-strip').boundingBox())!;
  const handoff = await page.evaluate(() => {
    const s = (window as unknown as { __skeinStore: HudStore }).__skeinStore.getState();
    const e = s.events.filter((x) => x.tick <= 3100 && 'Custody' in x.kind && x.kind.Custody.from !== null).pop();
    return e ? { tick: e.tick, duration: s.session!.durationTicks } : null;
  });
  if (handoff) {
    // Where the strip puts the tick: inset half the 16 px thumb at each end, as the thumb travels.
    const at = strip.x + 8 + (handoff.tick / handoff.duration) * (strip.width - 16);
    await page.mouse.move(at, strip.y + strip.height / 2);
    await page.waitForTimeout(300);
    // The timeline and the mark's tooltip, wherever it opens.
    await expect(page.locator('.strip-tip')).toBeVisible();
    await page.screenshot({ path: join(OUT, 'valley-watch-3100-timeline-tip.png'), clip: union(await clipOf(page, '.timeline'), await clipOf(page, '.strip-tip')) });
    // A click on the mark seeks to it: the thumb stands under the mark, magnified 3×.
    await page.mouse.click(at, strip.y + strip.height / 2);
    await page.mouse.move(800, 400);
    await page.waitForTimeout(700);
    const scrub = (await page.locator('.scrub').boundingBox())!;
    const clip = { x: at - 40, y: scrub.y - 4, width: 80, height: scrub.height + 8 };
    writeFileSync(join(OUT, 'valley-watch-strip-thumb-3x.png'), await magnify(page, await page.screenshot({ clip }), 3));
    await page.evaluate(() => (window as unknown as { __skeinStore: HudStore }).__skeinStore.getState().seek(3100));
    await page.waitForTimeout(700);
  }
  // Truth: the evaluator's count.
  await page.keyboard.press('2');
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-hud-truth.png'), clip: hud });
  console.log(`3100 truth: "${await page.getByTestId('custody').innerText()}"`);
  await page.keyboard.press('1');
  // 2,604 has an unheld track, T1.22 (T010 on screen, M1.5b): the figure short, in amber. Since
  // custodians keep station with their vehicles (M2a, OD17a) an unheld track is rare and brief, and
  // 4,200, M1's scene, has none (OD26). Under the station's custody links (M2a Task 5) T010 is
  // unheld at 2,603 to 2,605, not at 2,600, where this scene read "11/12 held" (M2a Task 14's scan,
  // docs/perf/m2a-ui/measurements.md).
  await page.evaluate(() => (window as unknown as { __skeinStore: HudStore }).__skeinStore.getState().seek(2604));
  await page.waitForTimeout(800);
  // The scene's point, asserted: the figure short (Task 14 review m-3), so a drift of T010's spell fails here, not silently.
  await expect(page.getByTestId('custody'), 'T010 unheld at 2,604: the custody figure short').toContainText('10/12 held', { timeout: 10_000 });
  await page.screenshot({ path: join(OUT, 'valley-watch-2604-hud.png'), clip: hud });
  console.log(`2604: "${await page.getByTestId('custody').innerText()}"`);

  // The figure falling short while it plays: find a tick where fewer tracks are held than the
  // frame before and fewer than the 12 declared, then play up to it at 1× and catch the one amber
  // pulse. A screenshot of this page takes longer than the pulse lasts, so the capture holds the
  // pulse on its first keyframe: the animation paused, and the HUD's 600 ms timer that ends it
  // stretched to a minute while the screenshot is taken.
  const fall = await page.evaluate(
    (k) =>
      new Promise<{ tick: number; h: number } | null>((resolve) => {
        const store = (window as unknown as { __skeinStore: HudStore }).__skeinStore;
        const held = (c: { links: Float32Array; tracks: Float32Array }) => {
          const seen = new Set<number>();
          for (let i = 0; i < c.links.length; i += k.LINK_STRIDE) {
            for (let o = 0; o < c.tracks.length; o += k.TRACK_STRIDE) {
              if (c.tracks[o + k.TRACK.origin] === c.links[i + k.LINK.origin] && c.tracks[o + k.TRACK.seq] === c.links[i + k.LINK.seq]) seen.add(o);
            }
          }
          return seen.size;
        };
        let last = held(store.getState().curr!);
        const done = (found: { tick: number; h: number } | null) => {
          off();
          clearTimeout(timer);
          store.getState().pause();
          resolve(found);
        };
        // A fall the HUD's figure sample (`FIGURE_HZ`, once a second) can see, replayed below at 1×: it lasts at least 1.5
        // simulated seconds.
        let candidate: { tick: number; h: number } | null = null;
        const off = store.subscribe((s) => {
          const c = s.curr;
          if (!c) return;
          const h = held(c);
          if (candidate && h > candidate.h) candidate = null;
          else if (candidate && c.tick >= candidate.tick + 15) done(candidate);
          if (!candidate && h < last && h < 12 && c.tick > 4300) candidate = { tick: c.tick, h };
          last = h;
        });
        const timer = setTimeout(() => done(null), 60_000);
        store.getState().setRate(160);
        store.getState().play();
      }),
    K,
  );
  if (fall !== null) {
    type Timers = { setTimeout: typeof setTimeout; __setTimeout?: typeof setTimeout };
    // A pulse the search at 16× set off may still run: let it end on its own 600 ms timer before the
    // timer is stretched, or the capture below could catch that pulse rather than the fall's (D4).
    await page.locator('.custody-figure .fell').waitFor({ state: 'detached', timeout: 5000 });
    const frozen = await page.addStyleTag({ content: '.custody-figure .fell { animation-play-state: paused !important; }' });
    await page.evaluate(() => {
      const w = window as unknown as Timers;
      const real = w.setTimeout;
      w.__setTimeout = real;
      // 600 ms: the HUD's PULSE_MS.
      w.setTimeout = ((fn: () => void, ms?: number) => real(fn, ms === 600 ? 60_000 : ms)) as typeof setTimeout;
    });
    await page.evaluate((t) => (window as unknown as { __skeinStore: HudStore }).__skeinStore.getState().seek(t - 15), fall.tick);
    await page.waitForTimeout(800);
    // Paused in the page the moment the pulse starts, so the figure it holds is the one that fell: a
    // pause sent from here arrived after the figure could rise again, and the pulse, stretched, stood
    // over "12/12" (a dip shorter than the fall found can pulse first).
    const pulsed = await page.evaluate(
      () =>
        new Promise<string | null>((resolve) => {
          const store = (window as unknown as { __skeinStore: HudStore }).__skeinStore;
          const figure = document.querySelector('[data-testid="custody"]')!;
          const timer = setTimeout(() => {
            watch.disconnect();
            resolve(null);
          }, 8000);
          const watch = new MutationObserver(() => {
            if (!figure.querySelector('.fell')) return;
            store.getState().pause();
            watch.disconnect();
            clearTimeout(timer);
            resolve(figure.textContent);
          });
          watch.observe(figure, { subtree: true, childList: true, attributes: true, characterData: true });
          store.getState().setRate(10);
          store.getState().play();
        }),
    );
    const pulse = pulsed !== null;
    if (pulse) {
      // The figure the pulse shows is a fallen one, short of the 12 declared, and stays as it fell.
      const n = Number(/^(\d+)\/12 held$/.exec(pulsed)?.[1] ?? NaN);
      expect(n, `the pulse shows "${pulsed}"`).toBeLessThan(12);
      await expect(page.getByTestId('custody')).toHaveText(pulsed);
      const look = await page.locator('.custody-figure .fell').evaluate((el) => {
        const cs = getComputedStyle(el);
        return `background ${cs.backgroundColor}, text ${cs.color}, ${cs.animationName} ${cs.animationPlayState}`;
      });
      await page.screenshot({ path: join(OUT, 'valley-watch-hud-fell.png'), clip: hud });
      console.log(`fall found at tick ${fall.tick} to ${fall.h}; pulse on "${await page.getByTestId('custody').innerText()}", ${look}`);
    } else {
      console.log(`fall at tick ${fall.tick}: no pulse seen`);
    }
    await page.evaluate(() => {
      const w = window as unknown as Timers;
      if (w.__setTimeout) w.setTimeout = w.__setTimeout;
    });
    await frozen.evaluate((el) => (el as Element).remove());
    // Played on a few seconds: the message rate has its window.
    await page.evaluate(() => (window as unknown as { __skeinStore: HudStore }).__skeinStore.getState().play());
    await page.waitForTimeout(3000);
    await page.screenshot({ path: join(OUT, 'valley-watch-hud-playing.png'), clip: hud });
    console.log(`playing: "${await page.getByTestId('custody').innerText()}", "${await page.getByTestId('message-rate').innerText()}"`);
    await page.evaluate(() => (window as unknown as { __skeinStore: HudStore }).__skeinStore.getState().pause());
  }

  // The keys overlay.
  await page.keyboard.press('?');
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, 'valley-watch-keys.png') });
  await page.keyboard.press('?');
  // An input after seeking back branches the timeline: the notice says the earlier future is gone.
  const track = await page.evaluate(async (k) => {
    const s = (window as unknown as { __skeinStore: HudStore }).__skeinStore.getState();
    await s.seek(3000);
    const l = s.curr!.links;
    return { origin: l[k.LINK.origin], seq: l[k.LINK.seq] };
  }, K);
  const input = trackPriorityInput(track, true);
  // Held (`holdNotices`): the notice clears itself after 4 s, which a screenshot on a slow machine can outlast.
  await holdNotices(page);
  await page.evaluate((i) => (window as unknown as { __skeinStore: HudStore }).__skeinStore.getState().transport!.send(i), input);
  // On the timeline's notice line since M1.5a (design §4.3: the branch notice is chrome); the file keeps its M1 name.
  await expect(page.getByTestId('jump-notice')).toHaveText(/^Timeline branched at /);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, 'valley-watch-branch-toast.png') });
  console.log(`branch notice: "${await page.getByTestId('jump-notice').innerText()}"`);
});

test('@capture the selection panel: a track of two slots counted against them, the footprint up close and in 3D', async ({ page }) => {
  test.setTimeout(300_000);
  mkdirSync(OUT, { recursive: true });
  await openAt(page, 3100);
  // A track the engine gives two slots (Junction watch is a priority 2 area), every 100 ticks over
  // the run: the first with one custodian short ("1 of 2"), else the first with two slots; if none,
  // the first held track at 3,100 set high by the operator.
  const found = await page.evaluate(async (k) => {
    const s = () => (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState();
    let two: { tick: number; origin: number; seq: number; holding: number } | null = null;
    for (let tick = 1000; tick <= 12000; tick += 100) {
      await s().seek(tick);
      const { tracks: t, links: l } = s().curr!;
      for (let o = 0; o < t.length; o += k.TRACK_STRIDE) {
        if (t[o + k.TRACK.slots] !== 2) continue;
        const [origin, seq] = [t[o + k.TRACK.origin], t[o + k.TRACK.seq]];
        let holding = 0;
        // A custody link (kind 0), not a handover.
        for (let i = 0; i < l.length; i += k.LINK_STRIDE) if (l[i + k.LINK.origin] === origin && l[i + k.LINK.seq] === seq && l[i + k.LINK.kind] === 0) holding++;
        const hit = { tick, origin, seq, holding };
        if (holding === 1) return { ...hit, scripted: false };
        two ??= hit;
      }
    }
    if (two) {
      await s().seek(two.tick);
      return { ...two, scripted: false };
    }
    await s().seek(3100);
    const l = s().curr!.links;
    const [origin, seq] = [l[k.LINK.origin], l[k.LINK.seq]];
    await s().transport!.send({ SetTrackPriority: { track: { origin, seq }, high: true } });
    await s().seek(3120);
    return { tick: 3120, origin, seq, holding: -1, scripted: true };
  }, K);
  await page.evaluate((t) => (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState().select({ kind: 'track', origin: t.origin, seq: t.seq }), found);
  await page.waitForTimeout(1200);
  const count = await page.getByTestId('custody-count').textContent();
  console.log(`two-slot track T${found.origin}.${found.seq} at tick ${found.tick}${found.scripted ? ' (set high by SetTrackPriority)' : ''}: ${count}`);
  await page.screenshot({ path: join(OUT, 'valley-watch-two-slot-track.png') });

  // The custodian of the first link at 3,100, selected, zoomed in about it: its footprint cells and ring.
  await page.evaluate(async () => {
    const s = (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState();
    await s.seek(3100);
  });
  const id = await page.evaluate((k) => {
    const s = (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState();
    const drone = s.curr!.links[k.LINK.drone];
    s.select({ kind: 'drone', id: drone });
    return drone;
  }, K);
  await page.waitForTimeout(1200);
  const stage = (await page.locator('.stage').boundingBox())!;
  const at = await page.evaluate(({ a, k }) => {
    const m = (window as unknown as { __skeinMarks: CaptureMarks }).__skeinMarks;
    for (let i = 0; i < m.count; i++) if (m.kind[i] === k.MARK.drone && m.a[i] === a) return { x: m.x[i], y: m.y[i] };
    return null;
  }, { a: id, k: K });
  if (at) {
    await page.mouse.move(stage.x + at.x, stage.y + at.y);
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, -200);
      await page.waitForTimeout(80);
    }
  }
  await page.waitForTimeout(1000);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-footprint.png') });
  await page.keyboard.press('p');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-footprint-3d.png') });
  const why = await page.getByTestId('alternatives').innerText();
  console.log(`D${id} options:\n${why}`);
  // Played on for a few seconds: the NIS trace since the selection fills in, at the query's 2 Hz.
  await page.keyboard.press('m');
  await page.evaluate(() => (window as unknown as { __skeinStore: { getState(): { play(): void } } }).__skeinStore.getState().play());
  await page.waitForTimeout(5000);
  await page.evaluate(() => (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState().pause());
  await page.waitForTimeout(600);
  const panel = (await page.getByTestId('panel').boundingBox())!;
  await page.screenshot({ path: join(OUT, 'valley-watch-panel-played.png'), clip: panel });
  console.log(`after playing: ${await page.getByTestId('reason').innerText()}`);
});

test('@capture a track ellipse up close, magnified 4×', async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(OUT, { recursive: true });
  await openAt(page, 3100);
  // The track with the widest 2σ ellipse, and where its symbol is drawn.
  const track = () =>
    page.evaluate((k) => {
      const { tracks } = (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState().curr!;
      const T = k.TRACK;
      let best = 0;
      for (let o = 0; o < tracks.length; o += k.TRACK_STRIDE) if (tracks[o + T.cee] + tracks[o + T.cnn] > tracks[best + T.cee] + tracks[best + T.cnn]) best = o;
      const [cee, cen, cnn] = [tracks[best + T.cee], tracks[best + T.cen], tracks[best + T.cnn]];
      const major = 2 * Math.sqrt((cee + cnn) / 2 + Math.hypot((cee - cnn) / 2, cen));
      const m = (window as unknown as { __skeinMarks: CaptureMarks }).__skeinMarks;
      for (let i = 0; i < m.count; i++) {
        if (m.kind[i] === k.MARK.track && m.a[i] === tracks[best + T.origin] && m.b[i] === tracks[best + T.seq]) return { x: m.x[i], y: m.y[i], major };
      }
      return null;
    }, K);
  const stage = (await page.locator('.stage').boundingBox())!;
  const start = (await track())!;
  // Wheel in about the track until its ellipse is about 120 px across (the map stops at 0.5 m per px).
  const bar = page.getByTestId('scale-bar');
  const mpp = async () => Number(await bar.getAttribute('data-mpp'));
  const goal = Math.max(0.5, (2 * start.major) / 120);
  await page.mouse.move(stage.x + start.x, stage.y + start.y);
  for (let i = 0; i < 60 && (await mpp()) > goal * 1.05; i++) {
    await page.mouse.wheel(0, -200);
    await page.waitForTimeout(50);
  }
  await page.waitForTimeout(500);
  const at = (await track())!;
  const half = 80;
  const clip = { x: stage.x + at.x - half, y: stage.y + at.y - half, width: 2 * half, height: 2 * half };
  const crop = await page.screenshot({ clip });
  writeFileSync(join(OUT, 'valley-watch-3100-ellipse.png'), crop);
  // Each pixel drawn as a 4 × 4 block, no smoothing, so a bead at a segment joint would show.
  writeFileSync(join(OUT, 'valley-watch-3100-ellipse-4x.png'), await magnify(page, crop, 4));
  console.log(`ellipse: 2σ major ${start.major.toFixed(1)} m, shown at ${await mpp()} m per px`);
});

test('@capture the Truth lens up close: a ghost, its error line and the track the evaluator pairs it with', async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(OUT, { recursive: true });
  await openAt(page, 3100);
  await page.keyboard.press('2');
  await page.waitForTimeout(600);
  // The held vehicle whose track stands furthest from it (its holder in the vehicle layer), and
  // where its ghost (`MARK.ghost`, a = vehicle index) is drawn.
  const ghost = () =>
    page.evaluate((k) => {
      const { vehicles: v, tracks: t } = (window as unknown as { __skeinStore: { getState(): { curr: { vehicles: Float32Array; tracks: Float32Array } } } }).__skeinStore.getState().curr;
      const [V, T] = [k.VEHICLE, k.TRACK];
      let best = -1;
      let far = -1;
      for (let i = 0; (i + 1) * k.VEHICLE_STRIDE <= v.length; i++) {
        const w = i * k.VEHICLE_STRIDE;
        for (let o = 0; o < t.length; o += k.TRACK_STRIDE) {
          if (t[o + T.origin] !== v[w + V.holderOrigin] || t[o + T.seq] !== v[w + V.holderSeq]) continue;
          const d = Math.hypot(t[o + T.e] - v[w + V.e], t[o + T.n] - v[w + V.n]);
          if (d > far) [best, far] = [i, d];
        }
      }
      const m = (window as unknown as { __skeinMarks: CaptureMarks }).__skeinMarks;
      for (let i = 0; i < m.count; i++) if (m.kind[i] === k.MARK.ghost && m.a[i] === best) return { x: m.x[i], y: m.y[i], vehicle: best, error: far };
      return null;
    }, K);
  const start = await ghost();
  if (!start) return;
  const stage = (await page.locator('.stage').boundingBox())!;
  await page.mouse.move(stage.x + start.x, stage.y + start.y);
  const bar = page.getByTestId('scale-bar');
  const mpp = async () => Number(await bar.getAttribute('data-mpp'));
  // In until the error line is about 60 px long, and no closer than 0.5 m per px.
  const goal = Math.max(0.5, start.error / 60);
  for (let i = 0; i < 60 && (await mpp()) > goal * 1.05; i++) {
    await page.mouse.wheel(0, -200);
    await page.waitForTimeout(50);
  }
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-truth-near.png') });
  const at = (await ghost())!;
  const half = 90;
  const clip = { x: stage.x + at.x - half, y: stage.y + at.y - half, width: 2 * half, height: 2 * half };
  writeFileSync(join(OUT, 'valley-watch-3100-truth-ghost-2x.png'), await magnify(page, await page.screenshot({ clip }), 2));
  console.log(`truth: V${start.vehicle + 1}, ${start.error.toFixed(1)} m from its track, shown at ${await mpp()} m per px`);
});

interface InputStore {
  getState(): {
    curr: { tick: number; links: Float32Array; tracks: Float32Array } | null;
    pending: unknown[];
    viewResult: { view: { id: number; tick: number; intent_version: number; intent: { areas: { name: string }[] } } } | null;
    pause(): void;
    play(): void;
    select(selection: { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number } | null): void;
  };
}

test('@capture operator inputs: drawing a watch area, pending then applied, high priority, and a drone that has the area', async ({ page }) => {
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  await openAt(page, 3100);
  // A watch area over open ground north-east of the ground station, clear of the busy valley, so its
  // label has room and the searching drones re-routing to it show.
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const [cx, cy] = [stage.x + stage.width * 0.62, stage.y + stage.height * 0.3];
  // Drawing in the Truth lens: the drawing's frame stands inside the lens frame, both in view.
  await page.keyboard.press('2');
  await page.keyboard.press('w');
  await page.mouse.click(cx - 70, cy - 50);
  await page.mouse.move(cx + 60, cy - 60);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-draw-truth.png') });
  await page.keyboard.press('Escape');
  await page.keyboard.press('1');
  await page.keyboard.press('w');
  for (const [dx, dy] of [
    [-70, -50],
    [60, -60],
    [80, 40],
  ]) {
    await page.mouse.click(cx + dx, cy + dy);
  }
  await page.mouse.move(cx - 40, cy + 70);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-draw.png') });
  await page.mouse.click(cx - 40, cy + 70);
  await page.keyboard.press('Enter');
  await page.getByLabel('Name').fill('Ridge watch');
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-draw-popover.png') });
  await page.getByRole('button', { name: 'Place' }).click();
  // Paused: pending at the ground station, dashed and labelled so.
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-pending.png') });
  const crop = { x: Math.max(stage.x, cx - 160), y: Math.max(stage.y, cy - 130), width: 320, height: 260 };
  writeFileSync(join(OUT, 'valley-watch-3100-pending-2x.png'), await magnify(page, await page.screenshot({ clip: crop }), 2));
  console.log(`pending: ${await page.evaluate(() => (window as unknown as { __skeinStore: InputStore }).__skeinStore.getState().pending.length)}`);
  console.log(`labels: ${(await labelStats(page)).texts.filter((t) => t.includes('Ridge watch')).join(' | ')}`);
  // View as the first custodian while the area is pending: the drone has not heard of it, and the
  // operator's pending input is not its knowledge.
  await page.evaluate((k) => {
    const s = (window as unknown as { __skeinStore: InputStore }).__skeinStore.getState();
    s.select({ kind: 'drone', id: s.curr!.links[k.LINK.drone] });
  }, K);
  await page.keyboard.press('3');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-view-while-pending.png') });
  console.log(`view while pending: ${(await labelStats(page)).texts.filter((t) => t.includes('Ridge watch')).join(' | ') || 'no Ridge watch label'}`);
  await page.keyboard.press('1');
  await page.evaluate(() => (window as unknown as { __skeinStore: InputStore }).__skeinStore.getState().select(null));
  await page.waitForTimeout(600);
  // Played until the station applies it, then on a few seconds: solid, with its priority.
  await page.evaluate(() => (window as unknown as { __skeinStore: InputStore }).__skeinStore.getState().play());
  await page.waitForFunction(() => (window as unknown as { __skeinStore: InputStore }).__skeinStore.getState().pending.length === 0);
  await page.waitForTimeout(5000);
  await page.evaluate(() => (window as unknown as { __skeinStore: InputStore }).__skeinStore.getState().pause());
  await page.waitForTimeout(800);
  const applied = await page.evaluate(() => (window as unknown as { __skeinStore: InputStore }).__skeinStore.getState().curr!.tick);
  await page.screenshot({ path: join(OUT, 'valley-watch-applied.png') });
  writeFileSync(join(OUT, 'valley-watch-applied-2x.png'), await magnify(page, await page.screenshot({ clip: crop }), 2));
  console.log(`applied, shown at tick ${applied}: ${(await labelStats(page)).texts.filter((t) => t.includes('Ridge watch')).join(' | ')}`);

  // High priority on the track the first custodian holds: set, pending, applied.
  const track = await page.evaluate((k) => {
    const s = (window as unknown as { __skeinStore: InputStore }).__skeinStore.getState();
    const l = s.curr!.links;
    const [origin, seq] = [l[k.LINK.origin], l[k.LINK.seq]];
    s.select({ kind: 'track', origin, seq });
    return { origin, seq };
  }, K);
  await page.waitForTimeout(1200);
  const panel = (await page.getByTestId('panel').boundingBox())!;
  await page.screenshot({ path: join(OUT, 'valley-watch-track-set-high.png'), clip: panel });
  await page.keyboard.press('h');
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, 'valley-watch-track-high-pending.png'), clip: panel });
  await page.evaluate(() => (window as unknown as { __skeinStore: InputStore }).__skeinStore.getState().play());
  await page.getByTestId('high-priority').filter({ hasText: 'Clear high priority' }).waitFor();
  await page.evaluate(() => (window as unknown as { __skeinStore: InputStore }).__skeinStore.getState().pause());
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(OUT, 'valley-watch-track-high-applied.png'), clip: panel });
  await page.screenshot({ path: join(OUT, 'valley-watch-track-high-applied-stage.png') });
  console.log(`T${track.origin}.${track.seq}: ${await page.getByTestId('custody-count').textContent()}; ${await page.getByTestId('high-line').textContent()}`);

  // View as the first custodian: the areas drawn are its own copy of the intent, the new one included.
  const viewed = await page.evaluate((k) => {
    const s = (window as unknown as { __skeinStore: InputStore }).__skeinStore.getState();
    const id = s.curr!.links[k.LINK.drone];
    s.select({ kind: 'drone', id });
    return id;
  }, K);
  await page.keyboard.press('3');
  await page.waitForFunction(
    () => ((window as unknown as { __skeinStore: InputStore }).__skeinStore.getState().viewResult?.view.intent.areas.length ?? 0) > 0,
  );
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(OUT, 'valley-watch-view-received.png') });
  const heard = await page.evaluate(() => (window as unknown as { __skeinStore: InputStore }).__skeinStore.getState().viewResult!.view);
  console.log(`View as D${viewed}: intent version ${heard.intent_version}, areas ${heard.intent.areas.map((a) => a.name).join(', ')}`);
});

/** What the label layer shows now: its tier, its labels and the leader lines drawn. */
async function labelStats(page: Page) {
  return page.evaluate(() => {
    const layer = document.querySelector<HTMLElement>('[data-testid="labels"]')!;
    const shown = Array.from(document.querySelectorAll<HTMLElement>('.label:not([hidden])'));
    const leaders = Array.from(document.querySelectorAll<SVGLineElement>('.leaders line')).filter((l) => l.style.display !== 'none');
    return {
      tier: layer.dataset.tier,
      hiddenHigh: layer.dataset.hiddenHigh,
      shown: shown.length,
      leaders: leaders.length,
      texts: shown.map((el) => Array.from(el.children, (c) => c.textContent).filter(Boolean).join(' / ')),
    };
  });
}

/** Crop around the first shown leader line and its label, at 1× and magnified 4×; false when none shows. */
async function captureLeader(page: Page, name: string): Promise<boolean> {
  const stage = (await page.locator('.stage').boundingBox())!;
  const at = await page.evaluate(() => {
    const line = Array.from(document.querySelectorAll<SVGLineElement>('.leaders line')).find((l) => l.style.display !== 'none');
    if (!line) return null;
    const n = (k: string) => Number(line.getAttribute(k));
    return { x: (n('x1') + n('x2')) / 2, y: (n('y1') + n('y2')) / 2 };
  });
  if (!at) return false;
  const half = { w: 60, h: 40 };
  const x = Math.max(stage.x, Math.min(stage.x + stage.width - 2 * half.w, stage.x + at.x - half.w));
  const y = Math.max(stage.y, Math.min(stage.y + stage.height - 2 * half.h, stage.y + at.y - half.h));
  const crop = await page.screenshot({ clip: { x, y, width: 2 * half.w, height: 2 * half.h } });
  writeFileSync(join(OUT, `${name}.png`), crop);
  writeFileSync(join(OUT, `${name}-4x.png`), await magnify(page, crop, 4));
  return true;
}

test('@capture the labels: badges at the middle tier, the selected altitude, near-tier altitudes, a leader line', async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(OUT, { recursive: true });
  // Tick 2,604 has an unheld track, T1.22, T010 on screen (2,603 to 2,605 under the station's custody links, M2a Task 5, where
  // the drones' own duties gave 2,596 to 2,604 and this scene sat at 2,600; 4,200, M1's scene, has none under keep-station,
  // OD26): its label's alert line, magnified 2× (M2a Task 14's scan, docs/perf/m2a-ui/measurements.md).
  await openAt(page, 2604);
  await page.screenshot({ path: join(OUT, 'valley-watch-2604.png') });
  // A regular expression matches case and all: the label's line 2 reads UNHELD (a map amplifier, C14). Asserted before the
  // crop, so a drift of T010's spell fails here with a message, not at the test's timeout (Task 14 review m-3).
  const unheldLabel = page.locator('.label:not([hidden])', { hasText: /UNHELD/ }).first();
  await expect(unheldLabel, 'T010 unheld at 2,604: its label reads UNHELD').toBeVisible({ timeout: 20_000 });
  const unheld = (await unheldLabel.boundingBox())!;
  const clip = { x: unheld.x - 60, y: unheld.y - 40, width: unheld.width + 120, height: unheld.height + 80 };
  writeFileSync(join(OUT, 'valley-watch-2604-unheld-2x.png'), await magnify(page, await page.screenshot({ clip }), 2));
  await page.evaluate(async () => {
    await (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState().seek(3100);
  });
  await page.waitForTimeout(800);
  const mid = await labelStats(page);
  console.log(`labels at tick 3100, ${mid.tier} tier: ${mid.shown} shown, ${mid.leaders} leaders, ${mid.hiddenHigh} alerts hidden`);
  console.log(`  ${mid.texts.join(' | ')}`);
  let leader = await captureLeader(page, 'valley-watch-3100-leader');

  // The first custodian selected: its label, with the altitude, magnified 2×.
  const id = await page.evaluate((k) => {
    const s = (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState();
    const drone = s.curr!.links[k.LINK.drone];
    s.select({ kind: 'drone', id: drone });
    return drone;
  }, K);
  await page.waitForTimeout(300);
  const stage = (await page.locator('.stage').boundingBox())!;
  const box = await page.locator('.label.selected').boundingBox();
  if (box) {
    const clip = { x: box.x - 60, y: box.y - 40, width: box.width + 120, height: box.height + 80 };
    writeFileSync(join(OUT, 'valley-watch-3100-selected-label-2x.png'), await magnify(page, await page.screenshot({ clip }), 2));
  }
  console.log(`selected D${id}: ${(await labelStats(page)).texts.filter((t) => t.startsWith(`D${id} `)).join('')}`);

  // Wheel in about the selected drone to the near tier: every drone label carries its altitude.
  const drone = () =>
    page.evaluate(({ a, k }) => {
      const m = (window as unknown as { __skeinMarks: CaptureMarks }).__skeinMarks;
      for (let i = 0; i < m.count; i++) if (m.kind[i] === k.MARK.drone && m.a[i] === a) return { x: m.x[i], y: m.y[i] };
      return null;
    }, { a: id, k: K });
  const start = (await drone())!;
  await page.mouse.move(stage.x + start.x, stage.y + start.y);
  const layer = page.getByTestId('labels');
  for (let i = 0; i < 60 && (await layer.getAttribute('data-tier')) !== 'near'; i++) {
    await page.mouse.wheel(0, -200);
    await page.waitForTimeout(50);
  }
  await page.mouse.wheel(0, -200);
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-near.png') });
  const near = await labelStats(page);
  console.log(`near tier at ${await page.getByTestId('scale-bar').getAttribute('data-mpp')} m per px: ${near.shown} shown, ${near.leaders} leaders`);
  console.log(`  ${near.texts.join(' | ')}`);
  if (!leader) leader = await captureLeader(page, 'valley-watch-3100-leader');
  console.log(leader ? 'leader crop written' : 'no leader line shown in either view');
});

interface TerrainStore {
  getState(): {
    session: {
      terrain: {
        header: { cols: number; rows: number; cell_m: number; height_offset_m: number; height_scale_m: number };
        heights: Uint16Array;
      };
    } | null;
  };
}

/**
 * From the default framing, wheel the map in about the highest point at least 1.5 km inside the
 * tile until it shows at most 1 m per px, then drag that point to the stage's centre.
 */
async function zoomOverHighGround(page: Page): Promise<void> {
  const peak = await page.evaluate(() => {
    const { header, heights } = (window as unknown as { __skeinStore: TerrainStore }).__skeinStore.getState().session!.terrain;
    // At least 1.5 km inside the tile's edges, so the 3D view looks over terrain, not off the edge.
    const margin = Math.ceil(1500 / header.cell_m);
    let best = margin * header.cols + margin;
    for (let r = margin; r < header.rows - margin; r++) {
      for (let c = margin; c < header.cols - margin; c++) if (heights[r * header.cols + c] > heights[best]) best = r * header.cols + c;
    }
    const width = (header.cols - 1) * header.cell_m;
    const depth = (header.rows - 1) * header.cell_m;
    const e = (best % header.cols) * header.cell_m;
    const n = Math.floor(best / header.cols) * header.cell_m;
    return { e, n, u: header.height_offset_m + heights[best] * header.height_scale_m, width, depth };
  });
  const stage = (await page.locator('.stage').boundingBox())!;
  const bar = page.getByTestId('scale-bar');
  const mpp = async () => Number(await bar.getAttribute('data-mpp'));
  // North up with the tile centred: where the peak stands on the stage.
  const scale = await mpp();
  const x = stage.x + stage.width / 2 + (peak.e - peak.width / 2) / scale;
  const y = stage.y + stage.height / 2 - (peak.n - peak.depth / 2) / scale;
  await page.mouse.move(x, y);
  for (let i = 0; i < 60 && (await mpp()) > 1; i++) {
    await page.mouse.wheel(0, -300);
    await page.waitForTimeout(50);
  }
  // Zooming about the cursor kept the peak under it; drag it to the centre.
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  console.log(`high ground: e ${peak.e} m, n ${peak.n} m, ${peak.u.toFixed(0)} m, shown at ${await mpp()} m per px`);
}
