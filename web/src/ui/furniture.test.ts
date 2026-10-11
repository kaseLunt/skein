import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { LIT, linearMix } from '../mapGrounds';
import { type ImageryTone, imageryTone } from '../scene/imagery';
import { COLORS, DIM } from '../scene/palette';
import { contrast, over, parseHex } from './contrast';
import { chevronAt, hoverOutOfSight, overSymbols, sightPoint, zoomAvailable } from './furniture';

describe('the off-screen chevron (design §4.4 F16)', () => {
  const inside = { left: 0, top: 0, right: 400, bottom: 300 };

  test('none while the selection is in sight; else on the edge toward it, pointing at it', () => {
    expect(chevronAt(inside, 200, 150, [], 28)).toBeNull();
    const right = chevronAt(inside, 900, 150, [], 28)!;
    expect([right.x, right.y, right.angle]).toEqual([386, 150, 0]);
    const up = chevronAt(inside, 200, -500, [], 28)!;
    expect(up.x).toBe(200);
    expect(up.y).toBeCloseTo(14, 9);
    expect(up.angle).toBeCloseTo(-Math.PI / 2, 9);
  });

  test('it steps along its edge, toward the centre, clear of a piece of furniture', () => {
    const low = chevronAt(inside, 900, 290, [{ left: 340, top: 200, right: 400, bottom: 300 }], 28)!;
    expect(low.x).toBeCloseTo(386, 9);
    expect(low.y).toBe(200 - 14 - 4);
  });

  test('past a stacked cluster, however its pieces are listed, and never out of its rectangle (M12)', () => {
    const [zoom, compass] = [{ left: 340, top: 140, right: 400, bottom: 196 }, { left: 340, top: 200, right: 400, bottom: 300 }];
    // Stepping above the compass lands on the zoom pair, which the first pass had already passed.
    expect(chevronAt(inside, 900, 440, [zoom, compass], 28)!.y).toBe(140 - 14 - 4);
    expect(chevronAt(inside, 900, 440, [compass, zoom], 28)!.y).toBe(140 - 14 - 4);
    const tall = chevronAt(inside, 900, 290, [{ left: 340, top: 10, right: 400, bottom: 300 }], 28)!;
    expect(tall.y).toBe(14);
  });
});

test('an instrument yields while a symbol stands under it (CD2)', () => {
  const ob = new Float32Array([10, 10, 30, 30, 500, 500, 520, 520]);
  expect(overSymbols({ left: 25, top: 25, right: 60, bottom: 60 }, ob, 2)).toBe(true);
  expect(overSymbols({ left: 40, top: 40, right: 60, bottom: 60 }, ob, 2)).toBe(false);
  // Only the first `count` boxes are symbols; the rest are the chrome's own.
  expect(overSymbols({ left: 505, top: 505, right: 510, bottom: 510 }, ob, 1)).toBe(false);
});

describe('a mark behind a perspective camera (3D; review I-3)', () => {
  const inside = { left: 0, top: 0, right: 400, bottom: 300 };

  test('in front, the mark itself; behind, its offset from the centre turned back and pushed past the edge, so it is out of sight', () => {
    expect(sightPoint(inside, 250, 100, false)).toEqual({ x: 250, y: 100 });
    // Its projection is mirrored through the centre (200, 150): drawn up and right of it, it lies down and left.
    const q = sightPoint(inside, 260, 120, true);
    expect(q.x < inside.left || q.y > inside.bottom).toBe(true);
    expect(chevronAt(inside, q.x, q.y, [], 28)!.angle).toBeCloseTo(Math.atan2(30, -60), 9);
    // Drawn inside the inset, it still reads as out of sight: no chevron hides, and R10 flies.
    expect(q.x >= inside.left && q.x <= inside.right && q.y >= inside.top && q.y <= inside.bottom).toBe(false);
  });

  test('behind and on the view axis: the bottom edge, behind on a view that looks forward and down', () => {
    const c = sightPoint(inside, 200, 150, true);
    expect(c.x).toBe(200);
    expect(c.y).toBeGreaterThan(inside.bottom);
    expect(chevronAt(inside, c.x, c.y, [], 28)).toEqual({ x: 200, y: 286, angle: Math.PI / 2 });
  });
});

describe('a yielding instrument while a symbol stands under it (CD2; main §9 rule 7; OD42 2)', () => {
  const css = readFileSync(new URL('./app.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const tokens = Object.fromEntries([.../:root\s*{([^}]*)}/.exec(css)![1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
  const STATE = "[data-yield][data-over='1']";
  /**
   * Every selector app.css writes for the state, by what it names past the instrument: '' the instrument itself (its pill,
   * ring, line and words together), `::before` its ground (the pill, and the compass's ring), `.bar` the scale bar's line;
   * with the opacity each sets, 1 where it sets none.
   */
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selectors, declarations]) => {
    const opacity = /(?:^|;)\s*opacity:\s*([\d.]+)/.exec(declarations);
    return selectors
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.startsWith(STATE))
      .map((s) => ({ part: s.slice(STATE.length).trim(), opacity: opacity ? Number(opacity[1]) : 1 }));
  });
  const fade = (part: string) => rules.filter((r) => r.part === part).reduce((a, r) => a * r.opacity, 1);

  test("its words, the scale bar's distance and the compass's N, hold 4.5:1 over the faded pill on the lightest ground the stage draws behind the furniture, lit Relief and Imagery's brightest: the words never fade with their ground", () => {
    const [whole, ground] = [fade(''), fade('::before')];
    const m = /rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/.exec(tokens.pill)!;
    const pill = { c: { r: +m[1] / 255, g: +m[2] / 255, b: +m[3] / 255 }, a: +m[4] };
    // The words inherit the page's text ink (`html, body, #root`): neither instrument nor its parents set another.
    const words = parseHex(tokens.text);
    // Imagery's brightest: the drape's top tone, mixed from the shadowed to the lit terrain as the shader mixes it.
    const { tone } = JSON.parse(readFileSync(new URL('../../../scenarios/tiles/valley-of-fire/imagery.json', import.meta.url), 'utf8')) as { tone: ImageryTone };
    let top = 0;
    for (let v = 0; v <= 255; v++) top = Math.max(top, imageryTone(v, tone));
    const grounds = { litRelief: LIT, imageryBrightest: linearMix(parseHex(COLORS.terrainBase), LIT, top) };
    const read = Object.entries(grounds).map(([name, g]) => {
      // The pill at its alpha, faded with its ground and the whole instrument, over the ground; the words, opaque on the pill,
      // faded with the whole instrument alone (a group's opacity composites it over what lies beneath).
      const behind = over(pill.c, pill.a * ground * whole, g);
      return [name, Math.round(contrast(over(words, whole, g), behind) * 100) / 100] as const;
    });
    expect(read.filter(([, c]) => c < 4.5)).toEqual([]);
  });

  test("its line and its pill fade to palette.ts's DIM, the value a dimmed symbol takes, and nothing else does (review m-6's check, kept for the parts that fade)", () => {
    expect([fade(''), fade('::before'), fade('.bar')]).toEqual([1, DIM, DIM]);
    expect(rules.map((r) => r.part).sort()).toEqual(['.bar', '::before']);
  });

  test("its ground stands behind its words: each yielding instrument's ::before at a negative z-index, filling the instrument, which isolates, so the pill never covers the words nor sinks under the stage (Task 12b review M4)", () => {
    // The yielding instruments, by class, as the stage chrome marks them.
    const chrome = readFileSync(new URL('./StageChrome.tsx', import.meta.url), 'utf8');
    const hosts = [...chrome.matchAll(/className="([\w-]+)"[^>]*\bdata-yield\b/g)].map(([, name]) => name);
    expect(hosts).toEqual(['compass', 'scalebar']);
    /** What app.css declares for exactly `selector`, every rule naming it merged: property → value. */
    const declared = (selector: string): Record<string, string> =>
      Object.fromEntries(
        [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
          .filter(([, selectors]) => selectors.split(',').some((s) => s.trim() === selector))
          .flatMap(([, , body]) => [...body.matchAll(/([\w-]+)\s*:\s*([^;]+)/g)].map(([, p, v]) => [p, v.trim()])),
      );
    const read = hosts.map((h) => {
      const [host, ground] = [declared(`.${h}`), declared(`.${h}::before`)];
      return { h, isolation: host.isolation, behind: Number(ground['z-index']) < 0, position: ground.position, inset: ground.inset };
    });
    expect(read).toEqual(hosts.map((h) => ({ h, isolation: 'isolate', behind: true, position: 'absolute', inset: '0' })));
  });
});

test("the zoom pair says when it can go no further: within the camera's float tolerance of a limit, that button is spent (M1.5b carry)", () => {
  expect(zoomAvailable(13.8, 0.5, 24.95)).toEqual({ in: true, out: true });
  expect(zoomAvailable(0.5, 0.5, 24.95)).toEqual({ in: false, out: true });
  expect(zoomAvailable(0.5 + 1e-9, 0.5, 24.95)).toEqual({ in: false, out: true });
  expect(zoomAvailable(24.95, 0.5, 24.95)).toEqual({ in: true, out: false });
  expect(zoomAvailable(0.51, 0.5, 24.95)).toEqual({ in: true, out: true });
  // The farthest side's tolerance as well as the closest's: a 3D fly ends `LIMIT_MARGIN` (1e-9) inside its far limit.
  expect(zoomAvailable(24.95 * (1 - 1e-9), 0.5, 24.95)).toEqual({ in: true, out: false });
  // And no wider than a millionth (Task 8 review m-3): ten millionths short of either limit, the button can still go.
  expect(zoomAvailable(0.5 * (1 + 1e-5), 0.5, 24.95)).toEqual({ in: true, out: true });
  expect(zoomAvailable(24.95 * (1 - 1e-5), 0.5, 24.95)).toEqual({ in: true, out: true });
});

test('an entity hovered out of sight (under the list, off the visible stage) gets the hover chevron; one in sight gets none (E9)', () => {
  const inside = { left: 272, top: 40, right: 1280, bottom: 704 };
  expect([hoverOutOfSight(200, 300, inside), hoverOutOfSight(700, 300, inside), hoverOutOfSight(700, 900, inside)]).toEqual([true, false, true]);
  // Each edge is in sight, a pixel past it is not; above and to the right too.
  expect([272, 1280].map((x) => hoverOutOfSight(x, 40, inside))).toEqual([false, false]);
  expect([hoverOutOfSight(271, 300, inside), hoverOutOfSight(1281, 300, inside), hoverOutOfSight(700, 39, inside), hoverOutOfSight(700, 705, inside)]).toEqual([true, true, true, true]);
});
