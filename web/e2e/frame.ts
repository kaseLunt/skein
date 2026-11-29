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

/**
 * What the page held when a wait for a label failed, for the failure's own message: the frame shown and the last one that
 * landed, the length of its track buffer (a stride of numbers a track), the canvas's frame count, the scale and the tier the labels were placed for, whether the
 * camera had framed the stage (with none the layer places nothing), the visible stage, and the labels shown, by kind
 * (`KEY`). A paused canvas draws nothing more, so a frame that left no label stays so: the state is what says why.
 */
export async function labelScene(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(
    ({ kinds, span }) => {
      const w = window as unknown as FrameWin & {
        __skeinStore: { getState(): { curr: { tick: number; tracks: { length: number } } | null; landed: number | null; lens: string } };
        __skeinRender: { frames: number };
        __skeinView: { mpp: number; mode: string; moving: boolean };
      };
      const s = w.__skeinStore.getState();
      const host = document.querySelector<HTMLElement>('[data-tier]');
      const shown: Record<string, number> = {};
      for (const el of document.querySelectorAll<HTMLElement>('.label:not([hidden])')) {
        const kind = kinds[Math.floor(Number(el.dataset.key) / span) - 1] ?? 'other';
        shown[kind] = (shown[kind] ?? 0) + 1;
      }
      const v = w.__skeinStage;
      return {
        tick: s.curr?.tick ?? null,
        landed: s.landed,
        lens: s.lens,
        trackBuffer: s.curr?.tracks.length ?? null,
        frames: w.__skeinRender.frames,
        mpp: w.__skeinView.mpp,
        mode: w.__skeinView.mode,
        moving: w.__skeinView.moving,
        tier: host?.dataset.tier ?? null,
        hiddenHigh: host?.dataset.hiddenHigh ?? null,
        stage: [v.left, v.top, v.right, v.bottom],
        marks: w.__skeinMarks.count,
        fonts: document.fonts.status,
        shown,
      };
    },
    { kinds: Object.keys(KEY), span: KEY_SPAN },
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

/**
 * Muted text against 1472H's 6:1 (ruling 7; Task 5 review m-6), within `within` or the whole page: each visible element
 * with words of its own in the muted ink, its ground composited down from its first opaque ancestor. `--line` (5.19:1)
 * fails it, whichever rule or nesting puts muted words there; the stylesheet's own check (`readability.test.ts`) reads the
 * cascade where this reads the states visited. Over the canvas the ground stops at the page, so the stage chrome is
 * judged on the tokens there instead.
 */
export async function mutedText(page: Page, within?: string): Promise<{ checked: number; below: string[] }> {
  return page.evaluate((within) => {
    const root = within ? document.querySelector(within) : document.body;
    if (!root) return { checked: 0, below: [] };
    const channels = (css: string) => (css.match(/[\d.]+/g) ?? []).map(Number);
    const token = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim();
    const muted = [1, 3, 5].map((i) => parseInt(token.slice(i, i + 2), 16));
    const luminance = (c: number[]) => {
      const lin = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
      return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    };
    let checked = 0;
    const below: string[] = [];
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (!(el instanceof HTMLElement) || ![...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== '')) continue;
      if (channels(getComputedStyle(el).color).slice(0, 3).join() !== muted.join()) continue;
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      // The grounds under the words, innermost first, down to the first opaque one; then laid over one another.
      const layers: number[][] = [];
      for (let e: Element | null = el; e; e = e.parentElement) {
        const [r, g, b, a = 1] = channels(getComputedStyle(e).backgroundColor);
        if (a > 0) layers.push([r, g, b, a]);
        if (a >= 1) break;
      }
      const ground = layers.reverse().reduce((under, [r, g, b, a]) => [r, g, b].map((v, i) => v * a + under[i] * (1 - a)), [0, 0, 0]);
      const [hi, lo] = [luminance(muted), luminance(ground)].sort((x, y) => y - x);
      const ratio = (hi + 0.05) / (lo + 0.05);
      checked++;
      if (ratio < 6) below.push(`${el.tagName.toLowerCase()}.${el.className}: ${ratio.toFixed(2)}:1 on rgb(${ground.map(Math.round).join(', ')})`);
    }
    return { checked, below };
  }, within);
}
