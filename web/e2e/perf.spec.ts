import { type Page, chromium, expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MARK } from '../src/scene/marks';
import { LINK } from '../src/transport/frame';

/*
 * The browser performance probe (opt-in, headed: headless Chromium renders in software):
 *   PERF=1 npx playwright test --grep @perf --headed
 * Valley Watch, seed 1, at 1600 × 900, with the full operator view: the tactical map with its
 * labels and a custodian selected (panel and footprint). Results go to web/captures/perf/, which
 * git ignores; Playwright clears test-results on every run.
 */

/** web/captures/perf/, resolved from this file whatever the working directory. */
const OUT = fileURLToPath(new URL('../captures/perf/', import.meta.url));
/** How long an interaction may take to show before the probe gives up on it, ms. */
const GIVE_UP_MS = 10_000;

interface PerfStore {
  getState(): {
    curr: { tick: number; links: Float32Array; stats: { stepMs: number; ticksStepped: number } } | null;
    session: { durationTicks: number } | null;
    setRate(r: number): void;
    play(): void;
    pause(): void;
    seek(t: number): Promise<void>;
    select(s: { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number } | null): void;
  };
  subscribe(cb: (s: { curr: { tick: number } | null }) => void): () => void;
}
interface Marks {
  count: number;
  kind: Uint8Array;
  x: Float32Array;
  y: Float32Array;
  visible: Uint8Array;
}
type Win = { __skeinStore: PerfStore; __skeinMarks: Marks };

/** Open Valley Watch and set up the full view at tick 3000; returns the time to the first frame, ms. */
async function openFullView(page: Page): Promise<number> {
  await page.setViewportSize({ width: 1600, height: 900 });
  const t0 = Date.now();
  await page.goto('/?scenario=/valley-watch.json&seed=1');
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().curr !== null);
  const timeToFirstFrameMs = Date.now() - t0;
  await page.evaluate(async (drone) => {
    const store = (window as unknown as Win).__skeinStore;
    store.getState().pause();
    await store.getState().seek(3000);
    store.getState().select({ kind: 'drone', id: store.getState().curr!.links[drone] });
  }, LINK.drone);
  return timeToFirstFrameMs;
}

/** What renders the page: WebGL's renderer string, so a run on the software rasterizer shows. */
async function renderer(page: Page): Promise<{ renderer: string; devicePixelRatio: number; userAgent: string }> {
  return page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      renderer: gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown',
      devicePixelRatio: window.devicePixelRatio,
      userAgent: navigator.userAgent,
    };
  });
}

/**
 * 10 s of 16× playback, the page in front: the intervals between animation frames and the worker's
 * step times, and whether the page kept the focus (a window in the background can be throttled).
 */
async function playFrames(page: Page) {
  await page.bringToFront();
  return page.evaluate(async () => {
    const store = (window as unknown as Win).__skeinStore;
    const s = store.getState();
    const focusedAtStart = document.hasFocus();
    s.setRate(160);
    s.play();
    const deltas: number[] = [];
    const stepMs: number[] = [];
    let last = performance.now();
    let lastTick = -1;
    const end = last + 10_000;
    await new Promise<void>((resolve) => {
      const frame = (now: number) => {
        deltas.push(now - last);
        last = now;
        const c = store.getState().curr;
        if (c && c.tick !== lastTick && c.stats.ticksStepped > 0) {
          stepMs.push(c.stats.stepMs);
          lastTick = c.tick;
        }
        if (now < end) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
    s.pause();
    const sorted = [...deltas].sort((a, b) => a - b);
    const steps = [...stepMs].sort((a, b) => a - b);
    return {
      p50FrameMs: sorted[Math.floor(sorted.length * 0.5)],
      p95FrameMs: sorted[Math.floor(sorted.length * 0.95)],
      maxFrameMs: sorted[sorted.length - 1],
      frames: deltas.length,
      meanStepMs: stepMs.reduce((a, b) => a + b, 0) / Math.max(1, stepMs.length),
      p95StepMs: steps[Math.floor(steps.length * 0.95)] ?? null,
      stepSamples: stepMs.length,
      reachedTick: store.getState().curr!.tick,
      focused: focusedAtStart && document.hasFocus(),
      visibility: document.visibilityState,
    };
  });
}

/** Repeat a measured interaction; keep every sample, the median and the worst, ms. */
async function repeat(n: number, once: () => Promise<number>): Promise<{ medianMs: number; maxMs: number; samples: number[] }> {
  const samples: number[] = [];
  for (let i = 0; i < n; i++) samples.push(await once());
  const sorted = [...samples].sort((a, b) => a - b);
  return { medianMs: sorted[Math.floor(n / 2)], maxMs: sorted[n - 1], samples };
}

/**
 * Time from an input event to the first paint showing the change it causes in the element
 * `selector` (its attribute `attr`, else its text), in the page's own clock: from the event's
 * time stamp, read on the window in the capture phase before the app sees it; the change by a
 * mutation observer; the paint as the first task after the next animation frame.
 */
async function responseMs(page: Page, event: string, selector: string, attr: string | null, act: () => Promise<void>): Promise<number> {
  await page.evaluate(
    ({ event, selector, attr, giveUpMs }) => {
      const w = window as unknown as { __t0: number; __t1: Promise<number> };
      const el = document.querySelector(selector)!;
      const read = () => (attr ? el.getAttribute(attr) : el.textContent);
      const before = read();
      w.__t0 = NaN;
      window.addEventListener(event, (e) => (w.__t0 = e.timeStamp), { capture: true, once: true });
      w.__t1 = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          obs.disconnect();
          reject(new Error(`${selector} did not change within ${giveUpMs} ms of the ${event}`));
        }, giveUpMs);
        const obs = new MutationObserver(() => {
          if (read() === before) return;
          obs.disconnect();
          clearTimeout(timer);
          requestAnimationFrame(() => setTimeout(() => resolve(performance.now())));
        });
        obs.observe(el, { subtree: true, childList: true, characterData: true, attributes: true });
      });
    },
    { event, selector, attr, giveUpMs: GIVE_UP_MS },
  );
  await act();
  return page.evaluate(async () => {
    const w = window as unknown as { __t0: number; __t1: Promise<number> };
    return (await w.__t1) - w.__t0;
  });
}

function write(name: string, out: object): void {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, name), JSON.stringify({ ...out, measuredAt: new Date().toISOString() }, null, 2));
  console.log(JSON.stringify(out));
}

test('@perf M1c on Valley Watch', async ({ page }) => {
  test.setTimeout(300_000);
  const timeToFirstFrameMs = await openFullView(page);
  const browser = await renderer(page);
  // At the display's refresh: the frame interval is the display's unless a frame misses it.
  const frames = await playFrames(page);

  // Interaction response (spec §8.2: visible within 100 ms, next paint within 200 ms), five each.
  const panel = page.getByTestId('panel');
  const select = await repeat(5, async () => {
    await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().select(null));
    await expect(panel).toHaveAttribute('data-selected', 'none');
    // The most isolated drone the pointer reaches on the canvas, not under the stage chrome.
    const at = await page.evaluate((drone) => {
      const m = (window as unknown as Win).__skeinMarks;
      const stage = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
      let best: { x: number; y: number; gap: number } | null = null;
      for (let i = 0; i < m.count; i++) {
        if (m.kind[i] !== drone || !m.visible[i]) continue;
        if (!(document.elementFromPoint(stage.left + m.x[i], stage.top + m.y[i]) instanceof HTMLCanvasElement)) continue;
        let gap = Infinity;
        for (let j = 0; j < m.count; j++) if (j !== i && m.visible[j]) gap = Math.min(gap, Math.hypot(m.x[j] - m.x[i], m.y[j] - m.y[i]));
        if (!best || gap > best.gap) best = { x: stage.left + m.x[i], y: stage.top + m.y[i], gap };
      }
      return best;
    }, MARK.drone);
    return responseMs(page, 'pointerdown', '[data-testid="panel"]', 'data-selected', () => page.mouse.click(at!.x, at!.y));
  });
  const lens = await repeat(5, async () => {
    const key = (await page.getByTestId('lens-tag').getAttribute('data-lens')) === 'picture' ? '2' : '1';
    return responseMs(page, 'keydown', '[data-testid="lens-tag"]', null, () => page.keyboard.press(key));
  });
  // Scrubs back into simulated time, 50 to 99 ticks past a snapshot (one every 100 ticks).
  const scrubTargets = [1050, 2199, 1777, 2950, 1399];
  const scrub = await repeat(5, async () => {
    const target = scrubTargets.shift()!;
    return page.evaluate(
      async ({ tick, giveUpMs }) => {
        const store = (window as unknown as Win).__skeinStore;
        const input = document.querySelector<HTMLInputElement>('input[type="range"]')!;
        const shown = new Promise<number>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`the frame at ${tick} did not show within ${giveUpMs} ms`)), giveUpMs);
          const off = store.subscribe((s) => {
            if (s.curr?.tick === tick) {
              off();
              clearTimeout(timer);
              requestAnimationFrame(() => setTimeout(() => resolve(performance.now())));
            }
          });
        });
        const start = performance.now();
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(input, String(tick));
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return (await shown) - start;
      },
      { tick: target, giveUpMs: GIVE_UP_MS },
    );
  });
  await page.keyboard.press('1');
  const button = page.getByTestId('high-priority');
  const command = await repeat(5, async () => {
    await page.evaluate((link) => {
      const s = (window as unknown as Win).__skeinStore.getState();
      const l = s.curr!.links;
      s.select({ kind: 'track', origin: l[link.origin], seq: l[link.seq] });
    }, LINK);
    await expect(button).toBeEnabled();
    const ms = await responseMs(page, 'keydown', '[data-testid="high-priority"]', null, () => page.keyboard.press('h'));
    await expect(button).toHaveText('Pending…');
    // The button waits while the input is pending: play until the station has applied it.
    await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().play());
    await expect(button).toBeEnabled({ timeout: 30_000 });
    await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().pause());
    return ms;
  });

  // Seeks, as in M1b. The commands above changed the timeline after their ticks, so later
  // snapshots are gone and a seek past them re-simulates.
  const seeks = await page.evaluate(async () => {
    const store = (window as unknown as Win).__skeinStore;
    const s = store.getState();
    const duration = s.session!.durationTicks;
    const out: { from: number; target: number; ms: number }[] = [];
    for (const target of [Math.floor(duration * 0.37), Math.floor(duration * 0.91), 55, duration]) {
      const from = store.getState().curr!.tick;
      const a = performance.now();
      await s.seek(target);
      out.push({ from, target, ms: performance.now() - a });
    }
    return out;
  });

  const interactionsFocused = await page.evaluate(() => document.hasFocus());
  write('perf-m1c.json', { timeToFirstFrameMs, ...frames, interaction: { select, lens, scrub, command, focused: interactionsFocused }, seeks, browser });
  expect(frames.frames).toBeGreaterThan(0);
});

test('@perf M1c frame cost on Valley Watch', async ({ headless, baseURL }) => {
  test.setTimeout(120_000);
  // A browser whose frames are not held to the display's refresh: the interval between animation
  // frames is then the frame's own cost rather than the monitor's refresh interval.
  const browser = await chromium.launch({ headless, args: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  try {
    const page = await browser.newPage({ baseURL });
    await openFullView(page);
    const info = await renderer(page);
    const frames = await playFrames(page);
    write('perf-m1c-uncapped.json', { ...frames, browser: info });
    expect(frames.frames).toBeGreaterThan(0);
  } finally {
    await browser.close();
  }
});
