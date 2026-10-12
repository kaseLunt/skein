import { type Locator, type Page, expect } from '@playwright/test';
import { EXTENTS } from '../src/scene/symbolGeometry';
import { KEY, KEY_SPAN } from '../src/ui/labelKeys';
import { FIGURE_MS } from '../src/ui/rates';

/*
 * The C2 frame's browser checks (design §3), one copy for every suite that needs them (pre-flight L9): labels inside the
 * visible stage and clear of its furniture, the furniture inside it and never over itself, the classification banner
 * never covered, and where to click on the map, a drone's mark or open ground. They read the page through the app's
 * test hooks: `__skeinStage`, the visible stage in the canvas's pixels, and `__skeinMarks`, where each symbol is drawn.
 */

type FrameWin = {
  __skeinStage: { left: number; top: number; right: number; bottom: number; epoch: number };
  __skeinMarks: { count: number; kind: Uint8Array; a: Float64Array; x: Float32Array; y: Float32Array };
};

/**
 * The keys of the shown labels of one kind (`KEY`), in the layer's order, each read as a number inside its kind's span
 * (`KEY[kind] ≤ key < KEY[kind] + KEY_SPAN`, as `isKey` reads it), and, given `priority`, only those placed at it. Never by
 * an attribute prefix selector on the key: a track's `1` also starts the MGRS grid's keys (`11…`) and M2a's (`10…`; Task 4
 * review m-4; `readability.test.ts` forbids one). Select one by its exact key, `[data-key="${key}"]`.
 */
export async function labelKeys(page: Page, kind: keyof typeof KEY, priority?: number): Promise<number[]> {
  return page.evaluate(
    ({ start, span, priority }) =>
      [...document.querySelectorAll<HTMLElement>('.label:not([hidden])')]
        .filter((el) => priority === null || el.dataset.priority === String(priority))
        .map((el) => Number(el.dataset.key))
        .filter((k) => k >= start && k < start + span),
    { start: KEY[kind], span: KEY_SPAN, priority: priority ?? null },
  );
}

/** Every shown label outside the visible stage or over the stage furniture (design §3.1): none should be. */
export async function labelsOutside(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const stage = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
    const v = (window as unknown as FrameWin).__skeinStage;
    const chrome = [...document.querySelectorAll('[data-chrome]')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    return [...document.querySelectorAll<HTMLElement>('.label:not([hidden])')].flatMap((el) => {
      const r = el.getBoundingClientRect();
      const inside = r.left >= stage.left + v.left && r.right <= stage.left + v.right && r.top >= stage.top + v.top && r.bottom <= stage.top + v.bottom;
      const under = chrome.some((c) => r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top);
      return inside && !under ? [] : [`${el.dataset.key} "${el.textContent}"${inside ? ' under the furniture' : ' outside'}`];
    });
  });
}

/**
 * Stage furniture outside the visible stage, or two pieces over each other (design §3.1): none should be. Each shown
 * `[data-chrome]` piece in the visible stage, named by its test id or else its class.
 */
export async function furnitureProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const stage = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
    const v = (window as unknown as FrameWin).__skeinStage;
    const pieces = [...document.querySelectorAll<HTMLElement>('.visible-stage [data-chrome]')]
      .map((el) => ({ name: el.dataset.testid ?? el.className, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && r.height > 0);
    const out = pieces
      .filter(({ r }) => r.left < stage.left + v.left || r.right > stage.left + v.right || r.top < stage.top + v.top || r.bottom > stage.top + v.bottom)
      .map(({ name }) => `${name} outside`);
    for (let i = 0; i < pieces.length; i++) {
      for (let j = i + 1; j < pieces.length; j++) {
        const [a, b] = [pieces[i].r, pieces[j].r];
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) out.push(`${pieces[i].name} over ${pieces[j].name}`);
      }
    }
    return out;
  });
}

/**
 * Where the classification banner at either edge is covered (OD10): every 40 px along each, the element on top there, when
 * it is not the banner. None should be.
 */
export async function bannerCovered(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    ['top', 'bottom'].flatMap((edge) => {
      const r = document.querySelector(`[data-testid="banner-${edge}"]`)!.getBoundingClientRect();
      const out: string[] = [];
      for (let x = r.left + 2; x < r.right; x += 40) {
        const hit = document.elementFromPoint(x, r.top + r.height / 2);
        if (!hit?.closest(`[data-testid="banner-${edge}"]`)) out.push(`${edge} at x ${Math.round(x)}: ${hit?.tagName}`);
      }
      return out;
    }),
  );
}

/** A drone's mark on the stage, px from its top left (NaN when it is not drawn). */
export async function droneAt(page: Page, id: number): Promise<{ x: number; y: number }> {
  return page.evaluate((d) => {
    const m = (window as unknown as FrameWin).__skeinMarks;
    for (let i = 0; i < m.count; i++) if (m.kind[i] === 1 && m.a[i] === d) return { x: m.x[i], y: m.y[i] };
    return { x: NaN, y: NaN };
  }, id);
}

/**
 * Open ground in the visible stage, px from the stage's top left: 120 px inside its edges (clear of the furniture), no
 * mark within 40 px and no shown label within 8 px, so a click there lands on the map and names nothing. Null if none.
 */
export async function openGround(page: Page): Promise<{ x: number; y: number } | null> {
  return page.evaluate(() => {
    const w = window as unknown as FrameWin;
    const [m, v] = [w.__skeinMarks, w.__skeinStage];
    const stage = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
    const labels = [...document.querySelectorAll('.label:not([hidden])')].map((e) => e.getBoundingClientRect());
    for (let y = v.top + 120; y <= v.bottom - 120; y += 20) {
      for (let x = v.left + 120; x <= v.right - 120; x += 20) {
        let clear = true;
        for (let i = 0; i < m.count && clear; i++) clear = Math.hypot(m.x[i] - x, m.y[i] - y) > 40;
        const [px, py] = [stage.left + x, stage.top + y];
        clear &&= labels.every((r) => px < r.left - 8 || px > r.right + 8 || py < r.top - 8 || py > r.bottom + 8);
        if (clear) return { x, y };
      }
    }
    return null;
  });
}

/**
 * A new smoke test's timeout (the M1.5a ledger's H1): CI draws frames in software, up to 5.5× slower than this desktop,
 * with a 1.6× margin, and never under 60 s. `localMs` is the slowest of three local runs.
 */
export function ciTimeout(localMs: number): number {
  return Math.max(60_000, Math.ceil(localMs * 5.5 * 1.6));
}

/**
 * Wait until the canvas stops drawing (render on demand, Task 8b): two readings of its frame count, a window apart, agree.
 * The window outlasts the labels' text read (`FIGURE_MS`, as the capture spec's `still`) and the frames they owe within it
 * (a furniture read, then a figure refresh), and two of this runner's frames, so a frame still being drawn (about a second on CI) is never taken for none: the frame-gap
 * guard. Marks and labels are then those of the scene shown (H8).
 */
export async function framesSettled(page: Page): Promise<void> {
  type Render = { __skeinRender: { frames: number; request(): void } };
  const frame = await page.evaluate(async () => {
    const r = (window as unknown as Render).__skeinRender;
    const [f0, t0] = [r.frames, performance.now()];
    r.request();
    while (r.frames === f0) await new Promise((resolve) => setTimeout(resolve, 2));
    return performance.now() - t0;
  });
  const windowMs = Math.max(FIGURE_MS + 100, 2 * frame);
  await expect
    .poll(
      () =>
        page.evaluate(async (ms) => {
          const r = (window as unknown as Render).__skeinRender;
          const before = r.frames;
          await new Promise((resolve) => setTimeout(resolve, ms));
          return r.frames === before;
        }, windowMs),
      { timeout: 60_000 },
    )
    .toBe(true);
}

/** How many drawn symbols' ink boxes (`EXTENTS`) meet `el`'s box: a yielding instrument's `data-over` is 1 when any do (L12, L19). */
export async function symbolsUnder(page: Page, el: Locator): Promise<number> {
  const [stage, box] = [(await page.getByTestId('stage').boundingBox())!, (await el.boundingBox())!];
  return page.evaluate(([b, ext]) => {
    const m = (window as unknown as { __skeinMarks: { count: number; visible: Uint8Array; cell: Uint8Array; x: Float32Array; y: Float32Array } }).__skeinMarks;
    let n = 0;
    for (let i = 0; i < m.count; i++) {
      const e = m.cell[i] * 4;
      if (m.visible[i] && m.x[i] + ext[e] < b.r && m.x[i] + ext[e + 2] > b.l && m.y[i] + ext[e + 1] < b.b && m.y[i] + ext[e + 3] > b.t) n++;
    }
    return n;
  }, [{ l: box.x - stage.x, t: box.y - stage.y, r: box.x - stage.x + box.width, b: box.y - stage.y + box.height }, Array.from(EXTENTS)] as const);
}
