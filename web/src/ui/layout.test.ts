import { readFileSync } from 'node:fs';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { render } from '../scene/demand';
import { FRAME, type FrameLayout, cardInSlot, clearOfFurniture, compactNow, frameLayout, frameVars, publishStage, stageBounds } from './layout';

const width = (l: FrameLayout) => l.visible.right - l.visible.left;

/** The stylesheet's declarations for `selector`, from every rule whose selector list names it, later rules winning. */
function declarations(selector: string): Record<string, string> {
  const css = readFileSync(new URL('./app.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Record<string, string> = {};
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.split(',').some((s) => s.trim() === selector)) continue;
    for (const d of body.split(';')) {
      const colon = d.indexOf(':');
      if (colon > 0) out[d.slice(0, colon).trim()] = d.slice(colon + 1).trim();
    }
  }
  return out;
}

/**
 * A grid template's track sizes, px, over `total` px: each `var(--…)` track (bare or as a `minmax(0, …)` maximum) at the
 * size `frameVars` gives it, and the one `1fr` track taking the rest, as the browser sizes them when the rest is positive.
 */
function tracks(template: string, vars: Record<string, string>, total: number): number[] {
  // Split at the spaces outside parentheses: `minmax(0, var(--slot-w))` is one track.
  const list: string[] = [];
  let depth = 0;
  let token = '';
  for (const c of `${template} `) {
    depth += c === '(' ? 1 : c === ')' ? -1 : 0;
    if (c !== ' ' || depth > 0) {
      token += c;
    } else if (token) {
      list.push(token);
      token = '';
    }
  }
  const sizes = list.map((t) => (t.includes('1fr') ? NaN : parseFloat(vars[/var\((--[\w-]+)\)/.exec(t)![1]])));
  const fixed = sizes.filter(Number.isFinite).reduce((a, b) => a + b, 0);
  return sizes.map((s) => (Number.isFinite(s) ? s : total - fixed));
}

/** Where a grid item placed `a / b` (or `a`, one track) stands along `sizes`, px: [start, end). */
function span(placement: string, sizes: number[]): [number, number] {
  const [a, b] = placement.split('/').map((s) => parseInt(s, 10));
  const line = (n: number) => (n < 0 ? sizes.length + 2 + n : n);
  const at = (n: number) => sizes.slice(0, n - 1).reduce((x, y) => x + y, 0);
  return [at(line(a)), at(b === undefined ? line(a) + 1 : line(b))];
}

describe('the frame layout (design §3)', () => {
  test('at 1600 × 900 the visible stage is 960 × 744 with the list and the card, 1,280 with the list, 1,552 with neither', () => {
    const both = frameLayout(1600, 900, { list: true, card: true });
    expect(both).toMatchObject({ compact: false, short: false, timelinePx: 72, canvasW: 1552, canvasH: 744, card: 'right' });
    expect(both.visible).toEqual({ left: 272, top: 0, right: 1232, bottom: 744 });
    expect(width(both) / 1600).toBeGreaterThanOrEqual(0.6);
    expect([true, false].flatMap((list) => [true, false].map((card) => width(frameLayout(1600, 900, { list, card }))))).toEqual([960, 1280, 1232, 1552]);
  });

  test('below 1500 px the card takes the list slot at 320 px: 1,046 px with the list, 998 with the card, at 1366 × 768', () => {
    const list = frameLayout(1366, 768, { list: true, card: false });
    expect([list.compact, list.card, width(list), list.canvasH]).toEqual([true, null, 1046, 612]);
    const card = frameLayout(1366, 768, { list: true, card: true });
    expect([card.card, card.slotPx, card.visible.left, width(card)]).toEqual(['slot', 320, 320, 998]);
    expect([frameLayout(1500, 900, { list: false, card: true }).card, frameLayout(1499, 900, { list: false, card: true }).card]).toEqual(['right', 'slot']);
  });

  test('a card stands in the list slot below 1500 px while something is selected, and nowhere without a window (F3; one rule)', () => {
    expect([compactNow(), cardInSlot({ kind: 'drone', id: 1 })]).toEqual([false, false]);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    vi.stubGlobal('window', { innerWidth: 1366 });
    expect([compactNow(), cardInSlot({ kind: 'drone', id: 1 }), cardInSlot(null)]).toEqual([true, true, false]);
    vi.stubGlobal('window', { innerWidth: 1600 });
    expect(cardInSlot({ kind: 'drone', id: 1 })).toBe(false);
    // The edge as `frameLayout` draws it: at 1500 px the card docks at the right, at 1499 it takes the slot (Task 7 review m-7).
    vi.stubGlobal('window', { innerWidth: 1500 });
    expect(cardInSlot({ kind: 'drone', id: 1 })).toBe(false);
    vi.stubGlobal('window', { innerWidth: 1499 });
    expect(cardInSlot({ kind: 'drone', id: 1 })).toBe(true);
  });

  test('below 720 px tall the timeline shrinks to 56 px: 1366 × 630 keeps a 490 px stage', () => {
    expect(frameLayout(1366, 630, { list: false, card: true })).toMatchObject({ short: true, timelinePx: 56, canvasH: 490 });
    expect([frameLayout(1366, 720, { list: false, card: false }).timelinePx, frameLayout(1366, 719, { list: false, card: false }).timelinePx]).toEqual([72, 56]);
  });

  // On `.app`, so a card or a resize moves the furniture through the stylesheet: the scene takes no layout, and renders
  // only when its session changes (the smoke test `opening or closing the card … renders the scene no more`).
  test('the visible stage reaches the stylesheet as --vs-left and --vs-right, the canvas the panels cover at each side', () => {
    const at = (w: number, h: number, list: boolean, card: boolean) => {
      const vars = frameVars(frameLayout(w, h, { list, card }));
      return [vars['--vs-left'], vars['--vs-right']];
    };
    expect(at(1600, 900, false, false)).toEqual(['0px', '0px']);
    expect(at(1600, 900, false, true)).toEqual(['0px', '320px']);
    expect(at(1600, 900, true, true)).toEqual(['272px', '320px']);
    expect(at(1366, 768, false, true)).toEqual(['320px', '0px']);
    expect(declarations('.visible-stage')).toMatchObject({ left: 'var(--vs-left)', right: 'var(--vs-right)' });
  });

  // At 1366 with the card, the visible stage is 998 px: a 476 px notice centred in it spans 261 to 737, and the lens bar
  // under View as reaches 433 (measured). The notice steps down under the bar, then under View as's legend.
  test('a notice that would meet a piece of the furniture steps down below it, 12 px clear, until it meets none (design §3.1)', () => {
    const notice = { left: 261, top: 16, right: 737, bottom: 50 };
    const bar = { left: 16, top: 16, right: 433, bottom: 40 };
    const legend = { left: 16, top: 52, right: 576, bottom: 76 };
    const modeSwitch = { left: 902, top: 16, right: 982, bottom: 40 };
    expect(clearOfFurniture(notice, [modeSwitch], 12)).toBe(16);
    expect(clearOfFurniture(notice, [bar, modeSwitch], 12)).toBe(52);
    expect(clearOfFurniture(notice, [legend, bar, modeSwitch], 12)).toBe(88);
    // A piece that only touches it is clear, as is one wholly above or beside it.
    expect(clearOfFurniture(notice, [{ ...bar, right: 261 }, { ...modeSwitch, left: 737 }, { left: 300, top: 0, right: 400, bottom: 16 }], 12)).toBe(16);
  });

  // The camera's first fit and the labels read the visible stage outside React, so a change asks the canvas, which renders
  // on demand, for a frame (Task 8b): a card that opens moves the labels into what the stage leaves them.
  test('publishing a new visible stage asks the canvas for a frame and counts an epoch; the same stage again asks nothing', () => {
    const before = render.request;
    let asked = 0;
    render.request = () => asked++;
    try {
      // A stage no other test publishes, so this is a change.
      const stage = { left: 0, top: 0, right: 1231, bottom: 743 };
      const epoch = stageBounds.epoch;
      publishStage(stage);
      expect([stageBounds.epoch, asked]).toEqual([epoch + 1, 1]);
      publishStage({ ...stage });
      expect([stageBounds.epoch, asked]).toEqual([epoch + 1, 1]);
      publishStage({ ...stage, right: 1552 });
      expect([stageBounds.epoch, asked]).toEqual([epoch + 2, 2]);
    } finally {
      render.request = before;
    }
  });

  // Checked against the stylesheet, not the model alone: the canvas's size on screen is the grid's, so a stage placed
  // beside the panels rather than under them (M1's layout) fails here, as does a row or a column the model does not know.
  // The smoke test `a resize across 1500 px and 720 px …` checks the same in the browser.
  test('a panel never resizes the canvas (F2): the grid puts the stage under the list slot and the inspector, at the size the model gives, and the card over what the visible stage gives up', () => {
    const [app, stage, inspector] = [declarations('.app'), declarations('.stage'), declarations('.inspector')];
    for (const [w, h] of [[1600, 900], [1366, 768], [1366, 630], [1920, 1080]]) {
      const sizes = new Set<string>();
      for (const [list, card] of [[false, false], [true, false], [false, true], [true, true]]) {
        const l = frameLayout(w, h, { list, card });
        const vars = frameVars(l);
        const cols = tracks(app['grid-template-columns'], vars, w);
        const rows = tracks(app['grid-template-rows'], vars, h);
        const [x0, x1] = span(stage['grid-column'], cols);
        const [y0, y1] = span(stage['grid-row'], rows);
        const at = `${w}×${h}, list ${list}, card ${card}`;
        expect([x0, y0, x1 - x0, y1 - y0], at).toEqual([FRAME.railPx, FRAME.bannerPx + FRAME.stripPx, l.canvasW, l.canvasH]);
        sizes.add(`${x1 - x0}×${y1 - y0}`);
        if (l.card === null) continue;
        // The card stands in the stage's row, over the part of the canvas the visible stage leaves out on its side.
        const [c0, c1] = span(declarations(`.inspector[data-slot='${l.card}']`)['grid-column'], cols).map((x) => x - x0);
        expect([span(inspector['grid-row'], rows), c0, c1], at).toEqual([[y0, y1], ...(l.card === 'right' ? [l.visible.right, l.canvasW] : [0, l.visible.left])]);
      }
      expect(sizes.size, `${w}×${h}`).toBe(1);
    }
  });
});
