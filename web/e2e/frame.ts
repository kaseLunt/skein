import type { Page } from '@playwright/test';

/*
 * The C2 frame's browser checks (design §3), one copy for every suite that needs them (pre-flight L9): labels inside the
 * visible stage and clear of its furniture, the furniture inside it and never over itself, the classification banner
 * never covered, and where to click on the map, a drone's mark or open ground. They read the page through the app's test hooks: `__skeinStage`, the visible stage in the
 * canvas's pixels, and `__skeinMarks`, where each symbol is drawn.
 */

type FrameWin = {
  __skeinStage: { left: number; top: number; right: number; bottom: number; epoch: number };
  __skeinMarks: { count: number; kind: Uint8Array; a: Float64Array; x: Float32Array; y: Float32Array };
};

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
